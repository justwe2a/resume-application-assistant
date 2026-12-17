import { profileFieldKey } from './fill.ts';
import { fields, type Kind } from './profile.ts';

const sections: Record<string,Kind> = {
  education:'education', educationexperience:'education', school:'education',
  internship:'internship', workexperience:'internship', employment:'internship',
  project:'project', projectexperience:'project', language:'language',
  award:'competition', honor:'competition', prize:'competition', competition:'competition', scholarship:'scholarship',
  skill:'skill', publication:'publication', certificate:'certificate',
  patent:'patent', conference:'conference', campus:'campus',
};
const paths: Partial<Record<Kind,Record<string,string>>> = {
  education:{ school:'学校名称',schoolname:'学校名称',degree:'学历',fieldofstudy:'专业',major:'专业',educationtype:'学历类型',studymode:'学习形式' },
  internship:{ company:'公司名称',companyname:'公司名称',title:'职位名称',position:'职位名称' },
  project:{ name:'项目名称',title:'项目名称',role:'项目角色',link:'项目链接',url:'项目链接' },
  language:{ language:'语言名称',proficiency:'熟练程度' },
  competition:{ name:'奖项名称',title:'奖项名称',awardname:'奖项名称',date:'获奖时间',time:'获奖时间',awardtime:'获奖时间',issuedate:'获奖时间',description:'获奖描述',desc:'获奖描述',level:'奖项级别' },
  scholarship:{ name:'奖学金名称',title:'奖学金名称',time:'获奖时间',date:'获奖时间' },
};
const personal: Record<string,string> = {gender:'性别',nationalityid:'国籍（地区）',nationality:'国籍（地区）',
  hometowncitycode:'家乡',hometown:'家乡',preferredlocation:'期望工作地点',expectedworkcity:'期望工作地点'};
const clean = (raw:string) => raw.toLowerCase().replace(/[-_]/g,'');
const pathPattern = /^(?:[\w-]+\.)?([a-z_-]+)(?:\[(\d+)\]|\.(\d+))(?:\.([\w-]+)|\[([\w-]+)\])?$/i;

export function parsePath(raw: string) {
  const match = raw.match(pathPattern);
  if (!match) return;
  const name = clean(match[1]);
  const section = Object.hasOwn(sections,name) ? name : name.replace(/s$/,'');
  const kind = sections[section];
  if (!kind || !Object.hasOwn(sections,section)) return;
  const key = clean(match[4] || match[5] || '');
  const awardYear = (kind==='competition'||kind==='scholarship') && /^(?:award)?year$/.test(key);
  const label = paths[kind]?.[key] || (awardYear ? '获奖年份' : key === 'desc' ? '描述' : fields[kind].find(f => clean(f.key) === key)?.label);
  const group = raw.split(/[.[]\d/)[0] + ':' + (match[2] || match[3]);
  return { kind, group, label: typeof label === 'string' ? label : undefined };
}
const identifiers = (el:Element) => [el.id,el.getAttribute('name'),el.getAttribute('data-field'),el.getAttribute('data-name')].filter((s):s is string=>!!s);
export function structure(node: Element) {
  let label = '';
  for (let el:Element|null=node; el && !el.matches('form,body,html'); el=el.parentElement) {
    for (const raw of identifiers(el)) {
      const path = parsePath(raw);
      if (path) return path;
      if (!label && Object.hasOwn(personal,clean(raw))) label = personal[clean(raw)];
    }
  }
  return {label,kind:undefined,group:undefined};
}

// Date pickers commonly lack a name. Only borrow a record from the smallest
// surrounding block when all its indexed fields belong to the same row.
export function surroundingRow(node:Element) {
  for (let parent=node.parentElement; parent && !parent.matches('body,html'); parent=parent.parentElement) {
    const rows = new Map<string, NonNullable<ReturnType<typeof parsePath>>>();
    for (const el of parent.querySelectorAll('[id],[name],[data-field],[data-name]')) {
      for (const raw of identifiers(el)) {
        const row = parsePath(raw);
        if (row) rows.set(row.group,row);
        if (rows.size > 1) return;
      }
    }
    if (rows.size) return [...rows.values()][0];
  }
}

const controls = 'input:not([type=hidden]),select,textarea,[role=combobox],[role=listbox],[role=radio]';
const cleanLabel = (raw:string) => raw.trim().replace(/^[*＊\s]+|[：:*＊\s]+$/g,'').trim();
export const generic = (value:string) => /^(?:filter select|search|选择|搜索|请输入|请选择|select|search input|select input|请选择或输入)?$/i.test(value.trim());
export function nearbyPrompt(node: Element) {
  const own = node.getAttribute('aria-label') || '';
  const root = node.getRootNode() as Document | ShadowRoot;
  const linked = node.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>root.getElementById(id)?.textContent).join(' ');
  const fallback = cleanLabel(linked || (!generic(own) ? own : ''));
  let required = node.getAttribute('aria-required') === 'true' || node.hasAttribute('required');
  for (let el: Element|null=node; el && !el.matches('form,body,html'); el=el.parentElement) {
    if (el.getAttribute('aria-required') === 'true') required=true;
    for (let prev=el.previousElementSibling;prev;prev=prev.previousElementSibling) {
      if (prev.matches(controls) || prev.querySelector(controls)) break;
      const text = (prev.textContent || '').trim();
      if (!text) continue;
      required ||= /[*＊]/.test(text) || !!prev.querySelector('[class*="required"]');
      const labels = [text, prev.firstElementChild?.textContent || '', prev.firstChild?.textContent || ''].map(cleanLabel);
      const label = labels.find(s=>s && (profileFieldKey('personal',s) || /^(?:个人证件|身份证件|证件信息|起止时间|在校时间|时间范围|日期范围|实习时间|项目时间|dates?|date range)$/i.test(s)));
      if (label) return {label,required};
      if (text.length <= 48 && !generic(cleanLabel(text))) return {label: fallback || cleanLabel(text),required};
    }
    const parent:Element|null=el.parentElement;
    if (!parent || [...parent.children].some(child=>child!==el && (child.matches(controls)||child.querySelector(controls)))) break;
  }
  return {label:fallback,required};
}

export function compositeIdentity(node:Element) {
  for (let el=node.parentElement;el && !el.matches('form,body,html');el=el.parentElement) {
    const choices = el.querySelectorAll('[role=combobox],select');
    if (choices.length > 1) break;
    const inputs = [...el.querySelectorAll('input:not([type]),input[type=text],input[type=tel]')].filter(input=>!input.closest('[role=combobox]'));
    if (inputs.length > 1) break;
    if (inputs.length === 1 && choices.length === 1 &&
        /^(?:个人证件|身份证件|证件信息)\s*[*＊：:]?/.test(el.textContent?.trim() || '')) {
      return choices[0]===node ? '证件类型' : inputs[0]===node ? '证件号码' : '';
    }
  }
  return '';
}

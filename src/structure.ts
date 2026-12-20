import { profileFieldKey } from './fill.ts';
import { entryTitleKeys, fields, type Kind } from './profile.ts';
import type { ScannedField } from './fill.ts';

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
export const personalHeading=/^(?:个人(?:基本)?信息|基本(?:资料|信息)|基础信息|个人资料|personal (?:details|information)|basic information)$/i;
// Many form builders use ordinary divs for section titles, with an optional
// hint next to the title. Do not treat the first input label as a section.
export function plainHeading(box:Element) {
  const head=box.firstElementChild;
  if (!head || head.matches(controls+',label,[class*="label" i]') || head.querySelector(controls) ||
      box.matches('.aui-form-item,.el-form-item,.ant-form-item,.form-item,.form-group,[data-field],label')) return '';
  const title=(head.firstChild?.textContent || head.textContent || '').trim()
    .replace(/\s*[-–—#第]?\s*\d+\s*(?:[（(][^()（）]*[）)])?$/,'').trim();
  if (title==='项目') return '项目经历';
  if (personalHeading.test(title)) return title;
  return /^(?:教育经历|教育背景|工作\/实习经历|工作经历|实习经历|项目经历|项目经验|校园经历|语言水平|语言能力|荣誉|竞赛|论文|证书|奖学金|紧急联系人|家庭成员|推荐人|education|work experience|projects|languages|publications|honors)$/i.test(title) ? title : '';
}

// Walk outwards from a record's title, stopping where a second record
// starts. A shared form, field order or a repeated label alone is not proof.
export function groupCards(fields:ScannedField[], elementOf:(f:ScannedField)=>Element) {
  const owners=new Map<Element,ScannedField|null>();
  for (const f of fields) {
    if (!f.kind || profileFieldKey(f.kind,f.label)!==entryTitleKeys[f.kind]) continue;
    for (let el=elementOf(f).parentElement;el && !el.matches('form,body,html');el=el.parentElement)
      owners.set(el,owners.has(el) ? null : f);
  }
  for (const f of fields) {
    if (f.blocked || f.kind || profileFieldKey('personal',f.label)) continue;
    for (let el=elementOf(f).parentElement;el && !el.matches('form,body,html');el=el.parentElement) {
      if (!owners.has(el)) continue;
      const title=owners.get(el);
      if (!title?.kind || title.formId!==f.formId || f.groupId!==title.groupId || !profileFieldKey(title.kind,f.label)) break;
      f.kind=title.kind;
      break;
    }
  }
}
const cleanLabel = (raw:string) => raw.trim().replace(/^[*＊\s]+|[：:*＊\s]+$/g,'').trim();
// One shared label can hide the start/end placeholders. Require both roles
// in a single pair. Never choose a direction from the order of the inputs.
export function dateRangeLabel(node:Element, label:string) {
  if (node.tagName!=='INPUT' || !/^(?:在校时间|就读时间|教育时间|工作时间|任职时间|实习时间|项目时间|起止(?:日期|时间|年月)|时间范围|日期范围|date range|dates?)$/i.test(label)) return;
  const side=(el:Element)=>{
    const hint=(el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim()
      .replace(/^(?:请选择|请输入|请填写)/,'').replace(/[\s（(]*YYYY.*$/i,'').trim();
    if (/^(?:开始|起始|入学|入职)(?:日期|时间|年月)?$|^(?:start(?: date)?|from)$/i.test(hint)) return '开始时间';
    if (/^(?:结束|截止|毕业|离职)(?:日期|时间|年月)?$|^(?:end(?: date)?|to)$/i.test(hint)) return '结束时间';
  };
  const own=side(node);
  if (!own) return;
  for(let box=node.parentElement;box && !box.matches('form,body,html');box=box.parentElement) {
    const pair=box.querySelectorAll('input:not([type=hidden]),select,textarea');
    if (pair.length<2) continue;
    if (pair.length!==2 || ![...pair].every(el=>el.matches('input:not([type]),input[type=text],input[type=month],input[type=date]'))) return;
    const other=side(pair[0]===node ? pair[1] : pair[0]);
    if (other && other!==own) return own;
    return;
  }
}
export const generic = (value:string) => /^(?:filter select|search|选择|搜索|请输入|请选择|select|search input|select input|请选择或输入)?$/i.test(value.trim());

// Paired calendar widgets expose two otherwise anonymous text editors.
// Only the range component itself gives these editors a defined order.
export function monthRange(node:Element) {
  const wrapper=node.closest('[class*="date-range-picker-wrapper"]');
  if (!wrapper || !node.closest('[class*="date-range-picker-input"]')) return;
  const pair=[...wrapper.querySelectorAll<HTMLInputElement>('input:not([type=hidden])')];
  if (pair.length!==2 || !pair.includes(node as HTMLInputElement) ||
      pair.some(el=>el.type!=='text' || !el.closest('[class*="date-range-picker-input"]') ||
        el.closest('[class*="date-range-picker-wrapper"]')!==wrapper)) return;
  const label=wrapper.closest('.ud-formily-item,.form-item,.form-group')?.querySelector('[class*="item-label"] label,label:not(:has(input))');
  const prompt=nearbyPrompt(wrapper);
  const title=cleanLabel(label?.textContent || prompt.label);
  if (!/^(?:起止时间|起止年月|在校时间|就读时间|实习时间|项目时间|任职时间|时间范围|date range)$/i.test(title)) return;
  const explicit=dateRangeLabel(node,title);
  if (!explicit && pair.some(el=>el.getAttribute('aria-label') || el.placeholder)) return;
  const required=prompt.required || /[*＊]/.test(label?.closest('[class*="item-label"]')?.textContent || '');
  return {label:explicit || (node===pair[0]?'开始时间':'结束时间'),required};
}
// A field's label may sit outside both the search input and its counter.
// Only use a sibling label belonging to this control, never a neighbouring row.
export function fieldPrompt(node:Element) {
  const wrap=node.closest('[class*="field-control-wrap"],[class*="form-item-control"],[class*="field-content"]');
  const prev=wrap?.previousElementSibling;
  if (!prev || prev.matches(controls) || prev.querySelector(controls) ||
      !prev.matches('label,[class*="label" i],[data-label]')) return;
  const text=prev.textContent?.trim() || '';
  const label=cleanLabel(text);
  if (label && label.length<=48) return {label,required:/[*＊]/.test(text) || !!prev.querySelector('[class*="required"]')};
}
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

export const choiceRoot='[role=combobox],[aria-haspopup=listbox],[role=button]:has(input:not([type=hidden])),[class*="select-mode-single"] > [class*="select-selection"],.ud__select__selector:has(input[role=combobox][readonly])';
export function choiceLabel(node:HTMLElement, label:string) {
  // A level selector and a lab-name editor can sit inside separate wrappers
  // under the same label. A disabled editor is still evidence of the pair.
  if (!label || label==='实验室') {
    for (let el=node.parentElement;el && !el.matches('body,html,form');el=el.parentElement) {
      const siblings=[...el.querySelectorAll<HTMLInputElement>('input:not([type=hidden]),textarea,select')].filter(input=>!node.contains(input));
      if (!siblings.length) continue;
      const other=siblings[0];
      if (siblings.length===1 && !other.closest(choiceRoot) &&
          /^(?:请输入|请填写)?实验室(?:名称)?$/.test(other.getAttribute('aria-label') || other.placeholder || '') &&
          (label==='实验室' || /^实验室(?:名称)?$/.test(nearbyPrompt(el).label))) return '实验室级别';
      break;
    }
  }
  if (!/^(?:实验室|手机号码|手机|联系电话|手机号|证件号码?)$/.test(label)) return label;
  const display=(node.innerText || node.textContent || '').replace(/[\s\uE000-\uF8FF]/g,'');
  if (/^证件/.test(label) && /^(?:请选择证件类型|(?:中华人民共和国|中国大陆)?(?:居民)?身份证|护照|港澳居民来往内地通行证)$/.test(display)) return '证件类型';
  if (/手机|电话/.test(label) && /^\+?\d{1,3}$/.test(display)) return '手机国际区号';
  for (let el=node.parentElement;el && !el.matches('body,html');el=el.parentElement) {
    const others=[...el.querySelectorAll<HTMLInputElement>('input[placeholder]:not([type=hidden])')].filter(input=>!node.contains(input) && input.placeholder && input.getClientRects().length);
    if (!others.length) continue;
    if (others.length!==1 || others[0].closest(choiceRoot)) break;
    const hint=others[0].placeholder;
    if (label==='实验室' && /实验室/.test(hint)) return '实验室级别';
    if (/^证件/.test(label) && /证件号|身份证号/.test(hint)) return '证件类型';
    if (/手机|电话/.test(label) && /手机|电话/.test(hint)) return '手机国际区号';
    break;
  }
  return label;
}
export function compositeIdentity(node:Element) {
  for (let el=node.parentElement;el && !el.matches('form,body,html');el=el.parentElement) {
    const choices = el.querySelectorAll(choiceRoot+',select');
    if (choices.length > 1) break;
    const inputs = [...el.querySelectorAll('input:not([type]),input[type=text],input[type=tel]')].filter(input=>!input.closest(choiceRoot));
    if (inputs.length > 1) break;
    if (inputs.length === 1 && choices.length === 1 &&
        /^[*＊\s]*(?:个人证件|身份证件|证件信息|证件号码?)\s*[*＊：:]?/.test(el.textContent?.trim() || '')) {
      return choices[0]===node ? '证件类型' : inputs[0]===node ? '证件号码' : '';
    }
  }
  return '';
}

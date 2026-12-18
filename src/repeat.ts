import type { Kind } from './profile.ts';

// Only whole, explicit row-creation labels. Never match a general "+" next
// to an attachment, a workflow action or a form submitter.
const names: Partial<Record<Kind,string>> = {
  education:'教育经历|教育背景|学历信息|学习经历|education|educationexperience',
  internship:'实习|实习经历|工作经历|工作经验|工作/实习经历|实习/工作经历|工作与实习经历|workexperience|internship|employment',
  project:'项目|项目经历|项目经验|项目履历|project|projectexperience',
  scholarship:'奖学金|奖学金信息|奖学金经历|scholarship',
  competition:'竞赛|竞赛奖项|竞赛经历|获奖经历|获奖信息|获奖情况|获奖|奖项|荣誉奖项|获奖荣誉|荣誉与奖励|荣誉与奖项|奖项荣誉|获奖记录|award|awards|honors|honorsandawards|awardsandhonors|competition',
  language:'语言|语言情况|语言能力|语言水平|外语能力|语种|language|languages',
  certificate:'证书|资格证书|职业资格|certificate|certification',
  patent:'专利|发明专利|patent', conference:'会议|学术会议|conference',
  campus:'校园经历|校园活动|社会实践|社团经历|campusexperience',
  publication:'论文|发表论文|论文成果|科研成果|publication|paper',
  skill:'技能|专业技能|技能特长|skill',
};
const kinds = new Map(Object.entries(names).flatMap(([kind,labels]) => labels.split('|').map(name => [name,kind as Kind] as const)));
kinds.set('荣誉','competition');
const compact = (value: string) => value.normalize('NFKC').replace(/[\s\uE000-\uF8FF]/g,'').toLowerCase().replace(/^[+➕⊕]/,'');
export function generalAward(heading:string) {
  return /^(?:获奖(?:信息|经历|情况|记录|荣誉)?|奖项|荣誉|荣誉奖项|奖项荣誉|荣誉与(?:奖项|奖励)|awards?|honors|honorsandawards|awardsandhonors)$/.test(compact(heading));
}
export function addKind(label: string, section = '') {
  const match = compact(label).match(/^(?:添加|新增|增加|再添加|addanother|addnew|add)(?:一条|一段|一个)?(.*)$/);
  if (!match) return;
  return kinds.get(match[1] || compact(section));
}

function enclosingSection(button:HTMLElement) {
  for (let box=button.parentElement; box && !box.matches('body,html'); box=box.parentElement) {
    const title=box.getAttribute('data-section') || box.querySelector(':scope > legend,:scope > h2,:scope > h3,:scope > .module-header .module-header-title,:scope > [role=heading]')?.textContent ||
      box.firstElementChild?.textContent?.trim();
    if (!title || box.firstElementChild?.contains(button) && !box.hasAttribute('data-section')) continue;
    if (kinds.has(compact(title))) return {box,title};
    if (box.matches('section,fieldset,form,[data-section]') || box.querySelector('h2,h3,legend,[role=heading]')) break;
  }
}
// Some forms put the heading and an unlabelled add control in the same
// header, or use a plain text node instead of h2/legend.
function plainBlocks(root: Document|ShadowRoot, visible:(node:Element)=>boolean) {
  const doc=root.nodeType===9 ? root as Document : root.ownerDocument!;
  const walker=doc.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  const titles:HTMLElement[]=[];
  const actions:HTMLElement[]=[];
  const blocks=new Map<HTMLElement,{kind:Kind;blank:boolean;combined:boolean}>();
  for (let text=walker.nextNode();text;text=walker.nextNode()) {
    const value=text.nodeValue?.trim(), el=text.parentElement;
    if (!value || !el || value.length>40 || el.closest('label,textarea,option,script,style,template,nav,[role=option],[role=treeitem],[aria-hidden=true]')) continue;
    if (kinds.has(compact(value)) && compact(el.innerText)===compact(value) && visible(el)) titles.push(el);
    if (addKind(value,'获奖') && visible(el)) actions.push(el);
  }
  for (const title of titles) {
    const heading=compact(title.innerText);
    const kind=kinds.get(heading)!;
    const combined=generalAward(heading);
    for (let container:HTMLElement|null=title;container && !container.matches('form,body,html');container=container.parentElement) {
      const buttons=actions.filter(el=>container!.contains(el));
      if (!buttons.length) continue;
      if (buttons.length!==1 || titles.filter(el=>container!.contains(el) && compact(el.innerText)===heading).length!==1) break;
      if (container!==title && !(container.firstElementChild?.contains(title))) break;
      const label=buttons[0];
      const button=label.closest<HTMLElement>('button,[role=button],a') || label;
      if (button===container || !container.contains(button) || !visible(button) || button.closest(
        'a[href]:not([href="#"]),button:not([type=button]),[disabled],[aria-disabled=true],[inert],[hidden],dialog,[role=dialog],[formaction],[formmethod],[download],.disabled,.is-disabled')) break;
      if (addKind(button.innerText,heading)!==kind || doc.defaultView?.getComputedStyle(button).pointerEvents==='none') break;
      if (!combined && !addKind(button.innerText)) break;
      const head=compact(container.innerText).split(/添加|新增|增加|add/)[0].replace(/[+➕⊕]$/,'');
      const blank=head===heading && !container.querySelector('input:not([type=hidden]),select,textarea,[role=combobox],[contenteditable=true]') &&
        compact(container.innerText).replace(/[+➕⊕]/g,'')===head+compact(button.innerText);
      const records=[...container.querySelectorAll('input:not([type=hidden]),textarea,select')];
      const hasTitle=records.some(el=>/^(?:award|honor|prize)s?[[.]\d/i.test(el.id || el.getAttribute('name') || '')) ||
        /(?:奖项名称|获奖名称|荣誉名称|award name)/i.test(container.innerText);
      if (!blank && (!records.length || combined && !hasTitle || /添加附件|保存|提交/.test(container.innerText))) break;
      if (!blank && !button.matches('button,[role=button],a') && doc.defaultView?.getComputedStyle(button).cursor!=='pointer' && !addKind(button.innerText)) break;
      blocks.set(button,{kind,blank,combined});
      break;
    }
  }
  return blocks;
}

export function addButtons(roots: (Document | ShadowRoot)[], visible: (node: Element) => boolean, empty=new Set<Kind>(), general=new Set<HTMLElement>()) {
  const found = new Map<Kind,Set<HTMLElement>>();
  const blankButtons=new Set<HTMLElement>();
  const clickable = 'button,input[type="button"],[role="button"],a';
  for (const root of roots) {
    const candidates=root.querySelectorAll<HTMLElement>(clickable + ',.add-btn,.add-button,.btn-add,div[class*="add" i],span[class*="add" i]');
    for (const el of candidates) {
      if (!el.matches(clickable) && (el.childElementCount>3 || !/添加|新增|增加|add/i.test(el.textContent || ''))) continue;
      if (el.closest('[inert],[hidden],[aria-hidden="true"],[aria-disabled="true"],.is-disabled,.disabled,dialog,[role="dialog"]') ||
          el.matches(':disabled,[formaction],[formmethod],[download]') || el.parentElement?.closest(clickable)) continue;
      if (el.tagName === 'BUTTON') {
        const btn = el as HTMLButtonElement;
        if (btn.type !== 'button' && (btn.form || btn.hasAttribute('type'))) continue;
      }
      if (el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'button') continue;
      if (el.tagName === 'A' && !['','#'].includes(el.getAttribute('href') || '')) continue;
      const text = el.tagName === 'INPUT' ? (el as HTMLInputElement).value : el.textContent?.trim();
      const label = text || el.getAttribute('aria-label') || el.title || '';
      if (!/添加|新增|增加|add/i.test(label)) continue;
      if (!el.matches(clickable+',.add-btn,.add-button,.btn-add') &&
          (el.querySelector(clickable) || el.ownerDocument.defaultView?.getComputedStyle(el).cursor!=='pointer')) continue;
      const section = enclosingSection(el);
      const kind = addKind(label,section?.title);
      if (!kind || !visible(el) || el.ownerDocument.defaultView?.getComputedStyle(el).pointerEvents === 'none') continue;
      if (kind==='competition' && (generalAward(section?.title || '') ||
          generalAward(compact(label).replace(/^(?:添加|新增|增加|addanother|addnew|add)/,'')))) general.add(el);
      if (section && kinds.get(compact(section.title))===kind &&
          !section.box.querySelector('input:not([type=button]),textarea,select,[role=combobox],[contenteditable=true]') &&
          compact(section.box.textContent || '').replace(/[+➕⊕]/g,'')===compact(section.title)+compact(label)) blankButtons.add(el);
      if (!found.has(kind)) found.set(kind,new Set());
      for (const outer of found.get(kind)!) if (outer.contains(el)) found.get(kind)!.delete(outer);
      found.get(kind)!.add(el);
    }
    for (const [button,{kind,blank,combined}] of plainBlocks(root,visible)) {
      const candidates=found.get(kind) || new Set<HTMLElement>();
      const existing=[...candidates].find(el=>el.contains(button)||button.contains(el));
      candidates.add(existing || button);
      if (combined) general.add(existing || button);
      if (blank) blankButtons.add(existing || button);
      found.set(kind,candidates);
    }
  }
  const awards=found.get('competition');
  if (awards?.size===2 && !found.has('scholarship')) {
    const honor=[...awards].find(el=>general.has(el) && /^(?:添加|新增)荣誉$/.test(compact(el.innerText)));
    const contest=[...awards].find(el=>/^(?:添加|新增)竞赛(?:经历|奖项)?$/.test(compact(el.innerText)));
    if (honor && contest) {
      awards.delete(honor);
      found.set('scholarship',new Set([honor]));
    }
  }
  const unique = new Map<Kind,HTMLElement>();
  for (const [kind,buttons] of found) if (buttons.size === 1) {
    const [button]=buttons;
    unique.set(kind,button);
    if (blankButtons.has(button)) empty.add(kind);
  }
  return unique;
}

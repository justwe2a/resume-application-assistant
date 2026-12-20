import { matchingOption, type FillAction } from './fill.ts';
import { yearMonthDay } from './formats.ts';
import { locationKey, placeKey, placePath, samePlace } from './locations.ts';

export type Surface = { node: HTMLElement; kind:'choice'|'period' };
const token = (el: Element) => el.textContent?.trim() || '';
export function visible(el:Element) {
  const style = el.ownerDocument.defaultView?.getComputedStyle(el);
  return !!style && style.visibility === 'visible' && style.display !== 'none' && el.getClientRects().length > 0;
}
const monthPattern = /^(\d{4}|YYYY)\s*[-./年]\s*(\d{1,2}|MM)月?$/i;
export function monthControl(input:Element) {
  for(let el=input.parentElement;el && !el.matches('body,form,html');el=el.parentElement) {
    if(el.querySelectorAll('input,select,textarea,[role=combobox]').length!==1) break;
    if(monthPattern.test(token(el)) && visible(el) && safe(el)) return el;
    const parts=[...el.querySelectorAll<HTMLElement>('div,span,[role=group]')].filter(child=>
      monthPattern.test(token(child)) && !monthPattern.test(token(child.parentElement!)) && visible(child) && safe(child));
    if(parts.length) return parts.length===1 ? parts[0] : undefined;
  }
}
export function periodParts(input: Element) {
  for (let el=input.parentElement;el && !el.matches('form,body,html');el=el.parentElement) {
    if (el.querySelectorAll('input:not([type=hidden]),select,textarea,[role=combobox]').length>1) break;
    const raw=token(el);
    if (!raw.match(/(?:YYYY|\d{4})\s*[-./年]\s*(?:MM|\d{1,2})/i)) continue;
    // Take the outermost clickable node for each segment, excluding its text spans.
    const parts = [...el.querySelectorAll<HTMLElement>('div,span,button,[role=group],[tabindex]')]
      .filter(child=>monthPattern.test(token(child)) && !monthPattern.test(token(child.parentElement!)) && visible(child));
    if (parts.length === 2 && parts.every(safe)) return parts;
  }
}

export function readSurface({node,kind}: Surface) {
  if (kind==='period') {
    const value = node.matches('input') ? (node as HTMLInputElement).value : token(node);
    return /^YYYY\s*[-./年]\s*MM月?$/i.test(value) ? '' : value.replace(/\s/g,'');
  }
  const chosen = node.querySelector('[aria-selected=true]:not([role=option]),[class*="selected-value"],[class*="selection-item"],[class$="select-selection-selected"]');
  const display=(node.innerText || '').replace(/[\uE000-\uF8FF\u200B]/g,'').trim();
  const text = node.getAttribute('aria-valuetext') || (chosen && token(chosen)) ||
    (node.matches('[role=button]') && display && !/^请选择/.test(display) ? display : '') ||
    [...node.querySelectorAll('input')].find(el=>el.type!=='hidden' && el.value && visible(el))?.value || display;
  return /^(?:请输入[. …]*$|(?:请选择|请搜索|请选择或输入|select(?: an option)?|please select|搜索)[^，。]*$)/i.test(text) ? '' : text;
}

function safe(node:HTMLElement) {
  return node.isConnected && !node.closest('a[href],button:not([type=button]),[formaction],[type=submit],[type=reset],[disabled],[aria-disabled=true],[inert],[hidden],[aria-hidden=true],.disabled,.is-disabled,[class*="option-disabled"]');
}
export function surfaceValid(node:HTMLElement) {
  return safe(node) && visible(node) && !node.closest('[aria-invalid=true],.is-error,.ant-form-item-has-error') && !node.querySelector('[aria-invalid=true]');
}
function press(node: HTMLElement) {
  if (!safe(node) || !visible(node)) return;
  const view=node.ownerDocument.defaultView!;
  const rect=node.getBoundingClientRect();
  const init = { bubbles:true,composed:true,cancelable:true,view,button:0,
    clientX:rect.x+rect.width/2,clientY:rect.y+rect.height/2 };
  node.dispatchEvent(new view.MouseEvent('mousedown',init));
  node.dispatchEvent(new view.MouseEvent('mouseup',init));
  node.click();
}
function dismiss(node: HTMLElement) {
  const doc=node.ownerDocument;
  const view=doc.defaultView!;
  if (doc.activeElement && node.contains(doc.activeElement)) (doc.activeElement as HTMLElement).blur();
  doc.body.dispatchEvent(new view.MouseEvent('mousedown',{bubbles:true,view}));
  doc.body.dispatchEvent(new view.MouseEvent('mouseup',{bubbles:true,view}));
}
const optionSelector = '[role=option],[role=listbox] li,[role=listbox] [data-value],.select-option,.dropdown-item,[class*="select-option"],[class*="dropdown-menu"] li,[class*="select-menu"] li';
// Dropdowns may expose a list of tabs. Exclude actual navigation tabs.
const listChoice = ':is(ul,ol,[role=list],[role=listbox]) [role=tab],[role=list] [role=listitem]';
type Wait = <T>(node: Node, read:()=>T|undefined)=>Promise<T|undefined>;

const locationMenu = '[role=tree],[role=listbox],.ant-cascader-menus,.el-cascader-panel,[class*="cascader-menus"]';
const locationOption = '[role=treeitem],[role=option],[role=menuitem],.el-cascader-node,.ant-cascader-menu-item,[role=listbox] li';
function itemLabel(el:HTMLElement) {
  const copy=el.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[role=group],[role=treeitem],ul,svg,[role=img],[aria-hidden=true],button').forEach(item=>item.remove());
  return token(copy) || el.getAttribute('aria-label') || '';
}
function searchCity(input:HTMLInputElement, value:string) {
  const view=input.ownerDocument.defaultView!;
  Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype,'value')!.set!.call(input,value);
  input.dispatchEvent(new view.InputEvent('input',{bubbles:true,composed:true,inputType:value?'insertText':'deleteContentBackward',data:value||null}));
}

// Portal trees may have only the countries mounted until the user searches.
// Never treat the text of an expanded subtree as the name of its parent.
async function choosePlace(surface:Surface, value:string, wait:Wait, paint:()=>Promise<void>) {
  const {node}=surface, doc=node.ownerDocument;
  const root=node.getRootNode() as Document|ShadowRoot;
  const roots=root===doc?[doc]:[root,doc];
  const menus=()=>roots.flatMap(scope=>[...scope.querySelectorAll<HTMLElement>(locationMenu)])
    .filter(el=>!el.parentElement?.closest(locationMenu) && visible(el) && !el.closest('[aria-hidden=true]'));
  const old=new Set(menus());
  const path=placePath(value);
  const city=path.at(-1);
  if (!city || !safe(node)) return false;
  const owned=()=>{
    const input=node.querySelector('input');
    const id=node.getAttribute('aria-controls') || node.getAttribute('aria-owns') || input?.getAttribute('aria-controls') || input?.getAttribute('aria-owns');
    const owner=id && (root.getElementById(id)||doc.getElementById(id));
    const linked=menus().filter(el=>node.contains(el) || (owner && (el===owner||owner.contains(el)||el.contains(owner))));
    if (linked.length===1) return linked[0];
    const opened=menus().filter(el=>!old.has(el));
    if (opened.length===1) return opened[0];
    if (!opened.length && (node.matches('[aria-expanded=true]') || node.contains(doc.activeElement))) {
      const box=node.getBoundingClientRect();
      const adjacent=menus().filter(el=>{
        const r=el.getBoundingClientRect();
        return r.left<box.right && r.right>box.left && Math.min(Math.abs(r.top-box.bottom),Math.abs(r.bottom-box.top))<box.height;
      });
      if (adjacent.length===1) return adjacent[0];
    }
  };
  if (!owned()) press(node);
  await paint();
  const input=node.querySelector<HTMLInputElement>('input:not([type=hidden]):not([readonly]):not(:disabled)');
  let searched=false;
  function rows() {
    const menu=owned();
    if (!menu) return [];
    return [...menu.querySelectorAll<HTMLElement>(locationOption)].filter(el=>safe(el)&&visible(el))
      .map(el=>({el,label:itemLabel(el)})).filter(row=>row.label);
  }
  type Row=ReturnType<typeof rows>[number];
  const parents=(el:HTMLElement)=>{
    const names:string[]=[];
    for (let p=el.parentElement?.closest<HTMLElement>('[role=treeitem]');p;p=p.parentElement?.closest<HTMLElement>('[role=treeitem]')) names.push(itemLabel(p));
    return names.map(placeKey).filter(Boolean);
  };
  const matches=()=>rows().filter(({el,label})=>{
    if (!samePlace(value,label)) return false;
    const ancestors=parents(el);
    return path.length===1 || !ancestors.length || ancestors.includes(path.at(-2)!);
  });
  const unique=()=>{const options=matches();return options.length===1 ? options[0] : undefined};
  const close=(reason:string)=>{
    if (input && searched && input.value===city && input.isConnected) searchCity(input,'');
    dismiss(node);
    return reason;
  };
  const select=async({el,label}:Row)=>{
    if (!safe(el) || !node.isConnected || !owned()?.contains(el) || itemLabel(el)!==label) return false;
    el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
    const child=[...el.querySelectorAll<HTMLElement>('span,div')].find(c=>token(c)===label && visible(c) && safe(c) && !c.closest('button,a'));
    press(child || el);
    await paint();
    return true;
  };
  let target=unique();
  if (!target && input && !input.value && visible(input)) {
    input.focus({preventScroll:true});
    searched=true;
    searchCity(input,city);
    await paint();
    await wait(doc,unique);
    target=unique();
  }
  if (!target && !searched) target=await wait(doc,unique);
  if (!target && path.length>1 && matches().length<2) {
    if (input && searched && input.value===city) { searchCity(input,''); await paint(); }
    // Only expand a parent with a clear branch indicator. A province is
    // never an acceptable fallback for a missing city.
    for (const part of ['中国大陆',...path.slice(0,-1)]) {
      const branch=rows().filter(row=>part==='中国大陆'? /^(?:中国大陆|中国|中华人民共和国)$/.test(row.label) : placeKey(row.label)===part);
      if (branch.length!==1) continue;
      const el=branch[0].el;
      if (el.matches('[aria-expanded=true]')) continue;
      const caret=el.querySelector<HTMLElement>('[class*="switcher"]:not([class*="noop"]),[class*="expand-icon"],[aria-label*="展开"],[class*="caret"]');
      if (caret && visible(caret) && safe(caret)) press(caret);
      else if (el.matches('[aria-expanded=false],[aria-haspopup=true],.el-cascader-node,.ant-cascader-menu-item')) await select(branch[0]);
      else continue;
      await paint();
      const next=part==='中国大陆'?path[0]:path[path.indexOf(part)+1];
      await wait(doc,()=>rows().some(row=>placeKey(row.label)===next)||undefined);
      target=unique();
      if (target) break;
    }
  }
  if (!target || !unique()) {
    return close(matches().length>1 ? '有多个同名地区，请补充省市或在网页选择' :
      !owned() ? '地区菜单未展开或存在多个候选菜单，请在网页核对' : '地区列表中没有唯一匹配的城市，请核对省市');
  }
  if (!await select(target)) return close('地区选项已更新，请重新检查');
  // A portal can keep its search input mounted during the close transition.
  // The query alone must never count as a selected city.
  const committed=()=>samePlace(value,readSurface(surface)) && !owned() && node.getAttribute('aria-expanded')!=='true' &&
    !(searched && input?.isConnected && input.value===city && visible(input) && !node.innerText.trim()) || undefined;
  if (await wait(doc,committed)) return true;
  dismiss(node);
  await paint();
  return committed() || close('城市尚未选中，请在网页核对');
}

// When a browser side panel owns focus, focus() can change activeElement
// without firing either focus event. Only supply the events that are missing.
export function focusEditor(input:HTMLElement) {
  const doc=input.ownerDocument, view=doc.defaultView!;
  let focused=false, entered=false;
  const focus=()=>{focused=true};
  const enter=()=>{entered=true};
  input.addEventListener('focus',focus);
  input.addEventListener('focusin',enter);
  input.focus({preventScroll:true});
  input.removeEventListener('focus',focus);
  input.removeEventListener('focusin',enter);
  if (doc.hasFocus() || doc.visibilityState==='hidden' || doc.activeElement!==input) return;
  if (!focused) input.dispatchEvent(new view.FocusEvent('focus',{view,composed:true}));
  if (!entered && doc.activeElement===input) input.dispatchEvent(new view.FocusEvent('focusin',{view,composed:true,bubbles:true}));
}

export function blurEditor(input:HTMLElement) {
  const doc=input.ownerDocument, view=doc.defaultView!;
  if (doc.activeElement!==input) return;
  let blurred=false, left=false;
  const blur=()=>{blurred=true};
  const leave=()=>{left=true};
  input.addEventListener('blur',blur);
  input.addEventListener('focusout',leave);
  input.blur();
  input.removeEventListener('blur',blur);
  input.removeEventListener('focusout',leave);
  if (doc.hasFocus() || doc.visibilityState==='hidden' || doc.activeElement===input) return;
  if (!blurred) input.dispatchEvent(new view.FocusEvent('blur',{view,composed:true}));
  if (!left && input.isConnected) input.dispatchEvent(new view.FocusEvent('focusout',{view,composed:true,bubbles:true}));
}

export type MenuCheck={matched:boolean;detail:string};
export function choose(surface:Surface,action:FillAction,wait:Wait,paint:()=>Promise<void>,inspect:true):Promise<MenuCheck|false>;
export function choose(surface:Surface,action:FillAction & {selectedRank?:string},wait:Wait,paint:()=>Promise<void>):Promise<boolean|string>;
export async function choose(surface:Surface,action:FillAction & {selectedRank?:string},wait:Wait,paint:()=>Promise<void>,inspect=false) {
  const {node}=surface;
  const doc=node.ownerDocument;
  if (locationKey(action.key) && !readSurface(surface)) return inspect ? false : choosePlace(surface,action.value,wait,paint);
  const root=node.getRootNode() as Document|ShadowRoot;
  const roots=root===doc?[doc]:[root,doc];
  const composite=node.matches('[role=button]');
  const virtual=node.matches('.ud__select__selector');
  const selector=virtual
    ? '.ud__select__list__menu .rc-virtual-list-holder-inner > div,.ud__select__list__menu [role=option]'
    : composite ? optionSelector+','+listChoice : optionSelector;
  const options = () => roots.flatMap(scope=>[...scope.querySelectorAll<HTMLElement>(selector)])
    .filter(el=>visible(el) && safe(el) && !el.closest('nav,[role=navigation],[role=tablist]') &&
      (!virtual || !el.querySelector('[aria-disabled=true],[disabled],[class*="-disabled"],a[href],button,[formaction]')) &&
      !el.parentElement?.closest(selector) && !!token(el));
  const before=new Set(options());
  const candidates = () => {
    const owner = node.getAttribute('aria-controls') || node.getAttribute('aria-owns') || node.querySelector('[aria-controls]')?.getAttribute('aria-controls');
    const linked = owner && (root.getElementById(owner) || doc.getElementById(owner));
    const list = options().filter(el=>linked ? linked.contains(el) : !before.has(el));
    const groups=new Set(list.map(el=>el.closest('[role=listbox],[role=list],ul,ol,.dropdown-menu') || el.parentElement));
    return groups.size===1 ? list : [];
  };
  if (!safe(node) || node.matches('[aria-readonly=true]')) return false;
  const query=node.querySelector<HTMLInputElement>('input:not([type=hidden]):not([readonly]):not(:disabled)');
  const popup='[role=listbox],[class*="select-popup"],[class*="select-dropdown"]';
  const popups=()=>roots.flatMap(scope=>[...scope.querySelectorAll(popup)]).filter(visible);
  if (!candidates().length) {
    if (composite && query && visible(query) && !query.value) {
      const previous=new Set(popups());
      focusEditor(query);
      await paint();
      // A click would close a menu already opened by focus, including one
      // that is still waiting for the server to return search results.
      if (!candidates().length && !node.matches('[aria-expanded=true]') &&
          !query.matches('[aria-expanded=true]') && !popups().some(el=>!previous.has(el))) press(query);
    } else press(node);
  }
  await paint();
  let list=candidates();
  const match = () => matchingOption(list.map((el,i)=>({value:'@row:'+i,label:itemLabel(el).replace(/[\uE000-\uF8FF]/g,'').trim()})),action.value,action.key);
  const searchable=query && visible(query) && !query.value && /^(?:school|major|department|targetCity|hometown|nationality|language|secondCity|venue)$/.test(action.key || '');
  let searched=false;
  if (!inspect && !match() && query && searchable) {
    searched=true;
    searchCity(query,action.value);
    await wait(doc,()=>{list=candidates();return match()});
  } else if (!list.length) {
    list=await wait(doc,()=>{const rows=candidates();return rows.length?rows:undefined}) || [];
  }
  const selected=match();
  const reason=!list.length ? '未读到该下拉框的选项，请在网页展开核对'
    : action.key==='studyMode' && list.some(el=>token(el)==='统招'+action.value) ? '网页还要求招生方式，请核实后补录完整学历类型'
    : action.key==='languageProficiency' && list.some(el=>/商务会话|日常会话|商务沟通/.test(token(el))) ?
      '网页按会话能力分级，请根据实际水平选择'
    : inspect && searchable ? '当前 '+list.length+' 个选项中未唯一匹配，填写时将搜索档案原文'
    : '在 '+list.length+' 个选项中没有唯一匹配项，请核对网页选项';
  if (inspect) {
    dismiss(node);
    await paint();
    return {matched:!!selected,detail:selected ? '唯一匹配「'+selected.label+'」，共 '+list.length+' 个选项' : reason};
  }
  const clearSearch=()=>{
    if (searched && query?.isConnected && query.value===action.value) searchCity(query,'');
  };
  if (!selected) {
    clearSearch();
    dismiss(node);
    return reason;
  }
  const target=list[Number(selected.value.slice(5))];
  if (!target || !safe(target) || !node.isConnected || !candidates().includes(target)) {
    clearSearch();
    dismiss(node);
    return false;
  }
  if (action.key==='rank') action.selectedRank=selected.label;
  // Virtual lists can put a non-interactive positioning row around the
  // option. Dispatch at its visible label so the option receives the click.
  let hit=target;
  if (virtual) {
    const text=token(target);
    const labels=[...target.querySelectorAll<HTMLElement>('span,div,[role=option]')]
      .filter(el=>visible(el) && safe(el) && token(el)===text);
    if (labels.some(el=>!el.contains(labels.at(-1)!))) { dismiss(node);return false; }
    hit=labels.at(-1) || target;
  }
  press(hit);
  await paint();
  if (node.getAttribute('aria-expanded')==='true' || query===doc.activeElement) { dismiss(node); await paint(); }
  if (target.isConnected && visible(target) && composite) {
    await wait(doc,()=>!target.isConnected || !visible(target) || undefined);
    if (target.isConnected && visible(target)) { clearSearch();dismiss(node);return '已点击匹配项，但网页未关闭候选列表，请核对'; }
  }
  return node.getAttribute('aria-expanded')!=='true' && !(query && query.value && query===doc.activeElement);
}

// A split month picker opens two columns. Look only in newly shown lists,
// require a full month set and a unique year in the same compact popup.
function dateColumns(root:Document|ShadowRoot) {
  const columns: {el:HTMLElement;values:string[];items:HTMLElement[]}[]=[];
  for (const el of root.querySelectorAll<HTMLElement>('ul,ol,div,section,tr,[role=row],[role=listbox],[role=grid]')) {
    if (el.childElementCount<2) continue;
    // Scroll lists may include leading/trailing spacers and a "present" shortcut.
    const items=[...el.children].filter(child=>!child.childElementCount || child.childElementCount===1 || child.textContent!.length<8)
      .filter(child=>/^(?:\d{4}年?|\d{1,2}月?)$/.test(token(child))) as HTMLElement[];
    if (items.length<2) continue;
    const values=items.map(i=>token(i).replace(/[年月]$/,'').trim());
    if (values.every((n,i)=>/^\d{4}$/.test(n) && (!i || Math.abs(+n-Number(values[i-1]))===1)) ||
        (values.length===12 && values.every((n,i)=>Number(n)===i+1))) {
      if (visible(el)) columns.push({el,items,values});
    }
  }
  return columns;
}
function cellText(el:HTMLElement) {
  return [...el.querySelectorAll<HTMLElement>('span,div')].find(child=>token(child)===token(el)&&visible(child)) || el;
}
function selectCell(el:HTMLElement) {
  el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  press(cellText(el));
}

// A YYYY input can either open a year grid or accept plain text. Do not
// type over a grid if its visible range doesn't include the requested year.
export async function selectYear(node:HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement,value:string,wait:Wait,paint:()=>Promise<void>,retry=false) {
  if (!safe(node) || !/^\d{4}$/.test(value)) return false;
  const doc=node.ownerDocument;
  const root=node.getRootNode() as Document|ShadowRoot;
  const columns=()=>root===doc?dateColumns(doc):[...dateColumns(root),...dateColumns(doc)];
  const old=new Set(columns().map(c=>c.el));
  const before=node.value;
  node.focus({preventScroll:true});
  if (!columns().some(c=>!old.has(c.el))) press(node);
  await paint();
  const shown=await wait(doc,()=>{
    const fresh=columns().filter(c=>!old.has(c.el));
    return fresh.length ? fresh : undefined;
  });
  if (!shown) {
    const plain=!node.matches('[readonly],[aria-haspopup],[role=combobox]') && node.value===before;
    dismiss(node);
    return plain ? undefined : retry ? '年份面板没有展开，请在网页选择 '+value+' 年' : false;
  }
  const targets=shown.flatMap(c=>c.items.filter((el,i)=>c.values[i]===value && safe(el) && visible(el)));
  if (targets.length!==1 || shown.some(c=>c.values[0].length!==4) || !safe(node) || node.value!==before) {
    dismiss(node);
    return targets.length!==1 ? '年份面板中未找到唯一可选的 '+value+' 年，请核对年份范围' : false;
  }
  // Unlike scrollable month lists, floating year grids can close on any
  // page scroll, including horizontal scrolling triggered by the last cell.
  const target=cellText(targets[0]);
  const view=doc.defaultView!;
  const rect=target.getBoundingClientRect();
  const point={bubbles:true,composed:true,view,clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2};
  target.dispatchEvent(new view.MouseEvent('mouseover',point));
  target.dispatchEvent(new view.MouseEvent('mousemove',point));
  await paint();
  if (safe(target) && token(target).replace(/年$/,'')===value && node.value===before) press(retry ? targets[0] : target);
  await paint();
  await wait(doc,()=>node.isConnected && node.value.trim().replace(/年$/,'')===value || undefined);
  dismiss(node);
  await paint();
  if (node.isConnected && node.value.trim().replace(/年$/,'')===value) return true;
  if (!retry) return false;
  if (node.isConnected && !node.value && !node.matches('[readonly],[aria-haspopup],[role=combobox]')) return undefined;
  return '已匹配 '+value+' 年，但网页未确认选择，请在年份面板核对';
}

// A month input may open a year header and 12 buttons or table cells.
// Only act inside a newly opened, complete grid. Never click a form submitter.
async function pickMonth(node:HTMLInputElement, year:number, month:number, wait:Wait, paint:()=>Promise<void>, mode:'inspect'|'select') {
  const doc=node.ownerDocument;
  const root=node.getRootNode() as Document|ShadowRoot;
  const buttons=()=>[...new Set([root,doc])].flatMap(r=>[...r.querySelectorAll<HTMLElement>(
    'button,[role=button],:is(.ant-picker-month-panel,.rc-picker-month-panel) td,[role=gridcell][title],.ud__picker-panel-header,.ud__picker-month-panel-cell')])
    .filter(el=>/^(?:\d{4}年|\d{1,2}月)$/.test(token(el)) && visible(el));
  const old=new Set(buttons());
  const grid=()=>{
    const fresh=buttons().filter(el=>!old.has(el));
    const heads=fresh.filter(el=>token(el).endsWith('年'));
    if (heads.length!==1) return;
    const head=heads[0];
    for (let box=head.parentElement;box && !box.matches('body,html,form') && !box.contains(node);box=box.parentElement) {
      const cells=fresh.filter(el=>box!.contains(el) && token(el).endsWith('月'));
      if (cells.length===12 && cells.every((el,i)=>parseInt(token(el))===i+1))
        return {head,cells,shown:parseInt(token(head))};
    }
  };
  const usable=(el:HTMLElement)=>visible(el) && !el.closest('a,[disabled],[aria-disabled=true],[inert],[hidden],[formaction],.disabled,.is-disabled,[class*="-disabled"]') &&
    !(el.closest('button')?.form && el.closest('button')?.type!=='button');
  node.focus({preventScroll:true});
  press(node);
  await paint();
  try {
    let panel=await wait(doc,grid);
    if (!panel) return '未识别到唯一的月份面板，请手动选择日期';
    const direction=Math.sign(year-panel.shown);
    const distance=Math.abs(year-panel.shown);
    for (let i=0;i<distance;i++) {
      const head=panel.head;
      const shown:number=panel.shown;
      let controls:HTMLElement[]=[];
      for (let bar=head.parentElement;bar && !bar.contains(panel.cells[0]);bar=bar.parentElement) {
        controls=[...bar.querySelectorAll<HTMLElement>('button,[role=button]')].filter(visible);
        if (controls.length>=3) break;
      }
      const separate=head.matches('.ud__picker-panel-header');
      if (separate) controls=[...head.querySelectorAll<HTMLElement>('.ud__picker-panel-header-inner > button:not(.ud__picker-panel-header-collapse)')].filter(visible);
      if (separate ? controls.length!==2 : controls.length!==3 || controls[1]!==head) return false;
      const arrow=controls[direction>0 ? controls.length-1 : 0];
      if (!usable(arrow) || doc.hidden ||
          !/^(?:[\uE000-\uF8FF‹›«»<>←→\s]*|上一年|下一年|上年|下年)$/.test(token(arrow)) || !node.isConnected || (node as HTMLInputElement).value) return false;
      arrow.click();
      await paint();
      panel=await wait(doc,()=>{const next=grid();return next?.shown===shown+direction ? next : undefined});
      if (!panel) return '未能确认日期面板已切换到目标年份';
    }
    const cell=panel.cells[month-1];
    if (!safe(node) || doc.hidden || node.value || panel.shown!==year) return false;
    if (!usable(cell)) return '网页未开放目标月份，请核对毕业或经历时间范围';
    const title=yearMonthDay(cell.title);
    if (title && (title.year!==year || title.month!==month || title.day)) return '月份标记与当前年份不一致，请手动核对';
    const target=cell.querySelector<HTMLElement>('.ant-picker-cell-inner,.rc-picker-cell-inner') || cell;
    if (!usable(target) || target.querySelector('a,button,[formaction]')) return false;
    if (mode==='inspect') return true;
    target.click();
    await paint();
    await wait(doc,()=>readSurface({node,kind:'period'}) && surfaceValid(node) || !node.isConnected || undefined);
    return true;
  } finally { dismiss(node); }
}

export async function inspectMonth(surface:Surface,value:string,wait:Wait,paint:()=>Promise<void>):Promise<MenuCheck|false> {
  const date=yearMonthDay(value);
  const {node}=surface;
  if (!date?.month || !node.matches('input') || !safe(node) || readSurface(surface)) return false;
  const found=await pickMonth(node as HTMLInputElement,date.year,date.month,wait,paint,'inspect');
  await paint();
  if (found===true && !readSurface(surface)) return {matched:true,detail:'已核对月份面板，'+value+' 可选，未填写'};
  return {matched:false,detail:typeof found==='string' ? found : '未能核对目标月份，请手动查看日历'};
}

export async function setPeriod(surface:Surface,value:string,wait:Wait,paint:()=>Promise<void>) {
  const {node}=surface;
  const date=yearMonthDay(value);
  if (!date?.month || !safe(node) || readSurface(surface)) return false;
  if (node.matches('input')) return pickMonth(node as HTMLInputElement,date.year,date.month,wait,paint,'select');
  const doc=node.ownerDocument;
  const root=node.getRootNode() as Document|ShadowRoot;
  const columns=()=>root===doc?dateColumns(doc):[...dateColumns(root),...dateColumns(doc)];
  const old=new Set(columns().map(c=>c.el));
  const read=()=>{
    const shown=columns().filter(c=>!old.has(c.el));
    const years=shown.filter(c=>c.values.includes(String(date.year)));
    const months=shown.filter(c=>c.values.length===12 && +c.values[0]===1);
    if (years.length!==1 || months.length!==1) return;
    const y=years[0],m=months[0];
    let parent=y.el.parentElement;
    while (parent && !parent.contains(m.el)) parent=parent.parentElement;
    if (!parent || parent.matches('body,html,form') || parent.contains(node) && parent.querySelectorAll('input').length>1) return;
    if (y.values.indexOf(String(date.year))!==y.values.lastIndexOf(String(date.year))) return;
    return [y.items[y.values.indexOf(String(date.year))],m.items[date.month!-1]];
  };
  const target = [...node.querySelectorAll<HTMLElement>('span,div')].find(el=>/^YYYY$/i.test(token(el)) && visible(el)) || node;
  press(target);
  await paint();
  const parts=await wait(doc,read);
  if (!parts || parts.some(el=>!safe(el)) || !node.isConnected || readSurface(surface)) {
    const shown=columns().filter(c=>!old.has(c.el));
    const years=shown.filter(c=>c.values[0]?.length===4);
    const months=shown.filter(c=>c.values[0]?.length<=2);
    dismiss(node);
    return !shown.length ? '未识别到展开的年月面板，请点击日期再试' :
      years.length===1 && !years[0].values.includes(String(date.year)) ? '候选列表未提供目标年份' :
      '请核对年月选项，发现 '+years.length+' 组年份和 '+months.length+' 组月份';
  }
  selectCell(parts[0]);
  await paint();
  const month=read()?.[1];
  if (month && safe(month) && node.isConnected && token(node).includes(String(date.year))) {
    selectCell(month);
    await paint();
  }
  dismiss(node);
  await paint();
  return true;
}

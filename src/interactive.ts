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
    const value = token(node);
    return /^YYYY\s*[-./年]\s*MM月?$/i.test(value) ? '' : value.replace(/\s/g,'');
  }
  const chosen = node.querySelector('[aria-selected=true]:not([role=option]),[class*="selected-value"],[class*="selection-item"]');
  const text = node.getAttribute('aria-valuetext') || (chosen && token(chosen)) ||
    [...node.querySelectorAll('input')].find(el=>el.type!=='hidden' && el.value && visible(el))?.value ||
    node.innerText?.trim() || '';
  return /^(?:请选择|请搜索|请选择或输入|select(?: an option)?|please select|搜索)[^，。]*$/i.test(text) ? '' : text;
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
const optionSelector = '[role=option],[role=listbox] li,[role=listbox] [data-value],.select-option,.dropdown-item,[class*="select-option"]';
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

export async function choose(surface:Surface,action:FillAction & {selectedRank?:string},wait:Wait,paint:()=>Promise<void>) {
  const {node}=surface;
  const doc=node.ownerDocument;
  if (locationKey(action.key) && !readSurface(surface)) return choosePlace(surface,action.value,wait,paint);
  const root=node.getRootNode() as Document|ShadowRoot;
  const roots=root===doc?[doc]:[root,doc];
  const options = () => roots.flatMap(scope=>[...scope.querySelectorAll<HTMLElement>(optionSelector)])
    .filter(el=>visible(el) && safe(el) && !el.parentElement?.closest(optionSelector) && !!token(el));
  const before=new Set(options());
  const candidates = () => {
    const owner = node.getAttribute('aria-controls') || node.getAttribute('aria-owns') || node.querySelector('[aria-controls]')?.getAttribute('aria-controls');
    const linked = owner && (root.getElementById(owner) || doc.getElementById(owner));
    const list = options().filter(el=>linked ? linked.contains(el) : !before.has(el));
    const groups=new Set(list.map(el=>el.closest('[role=listbox],ul,.dropdown-menu') || el.parentElement));
    return groups.size===1 ? list : [];
  };
  if (!safe(node) || node.matches('[aria-readonly=true]')) return false;
  if (!candidates().length) press(node);
  await paint();
  let list=candidates();
  const query=node.querySelector<HTMLInputElement>('input:not([type=hidden]):not([readonly]):not(:disabled)');
  const match = () => matchingOption(list.map((el,i)=>({value:'@row:'+i,label:token(el)})),action.value,action.key);
  if (!match() && query && visible(query) && !query.value && /^(?:school|major|targetCity|hometown|nationality|language|secondCity)$/.test(action.key || '')) {
    const view=doc.defaultView!;
    Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype,'value')!.set!.call(query,action.value);
    query.dispatchEvent(new view.InputEvent('input',{bubbles:true,composed:true,inputType:'insertText',data:action.value}));
    await wait(doc,()=>{list=candidates();return match()});
  } else if (!list.length) {
    list=await wait(doc,()=>{const rows=candidates();return rows.length?rows:undefined}) || [];
  }
  const selected=match();
  if (!selected) {
    if (query && query.value===action.value) {
      const view=doc.defaultView!;
      Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype,'value')!.set!.call(query,'');
      query.dispatchEvent(new view.InputEvent('input',{bubbles:true,composed:true,inputType:'deleteContentBackward'}));
    }
    dismiss(node);
    if (action.key==='studyMode' && list.some(el=>token(el)==='统招'+action.value))
      return '网页还要求招生方式，请核实后补录完整学历类型';
    return list.length ? '下拉框没有唯一匹配项，请核对网页选项' : '未找到与该字段关联的选项，请在网页核对';
  }
  const target=list[Number(selected.value.slice(5))];
  if (!target || !safe(target) || !node.isConnected) return false;
  if (action.key==='rank') action.selectedRank=selected.label;
  press(target);
  await paint();
  if (node.getAttribute('aria-expanded')==='true') { dismiss(node); await paint(); }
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

export async function setPeriod(surface:Surface,value:string,wait:Wait,paint:()=>Promise<void>) {
  const {node}=surface;
  const date=yearMonthDay(value);
  if (!date?.month || !safe(node) || readSurface(surface)) return false;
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

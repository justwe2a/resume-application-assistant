import { dateMask, sameDate } from './formats.ts';
import { kindOf, matchingOption, privateField, profileFieldKey, publishedScope, rankNote, type FillAction, type Scan, type ScannedField, type WidgetKind } from './fill.ts';
import type { WriteResults } from './messages.ts';
import { entryTitleKeys, isSupplement, type Kind, type SupplementKind } from './profile.ts';
import { addButtons } from './repeat.ts';
import { choiceLabel, choiceRoot, compositeIdentity, dateRangeLabel, fieldPrompt, generic, groupCards, monthRange, nearbyPrompt, personalHeading, plainHeading, structure, surroundingRow } from './structure.ts';
import { blurEditor, choose, focusEditor, inspectMonth, monthControl, periodParts, readSurface, setPeriod, selectYear, surfaceValid, visible, type Surface } from './interactive.ts';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type AuiWidget = { kind: WidgetKind; root: HTMLElement; radios?: HTMLInputElement[] };
type FieldControl = { node: Control; widget?: AuiWidget };
type LocalAction = FillAction & { selectedRank?: string };
type ScanState = { id: string; nodes: Map<string, FieldControl>; surfaces: Map<string,Surface>; buttons: Map<Kind,HTMLElement>; majors:Map<string,Surface> };
type ContentRequest = { type: 'scan' } | { type: 'apply'; scanId: string; actions: FillAction[] }
  | {type:'inspectMenus';scanId:string;actions:FillAction[]}
  | { type: 'append'; scanId: string; kind: Kind; buttonId: string; fields: ScannedField[] }
  | { type: 'locate' | 'recheck'; scanId: string; id: string }
  | { type: 'replace'; scanId: string; action: FillAction; expected: string };
const state = globalThis as typeof globalThis & { resumeApplicationContent?: true };

function onlyText(node?: Element | null) {
  return node?.textContent?.replace(/\s+/g, ' ').trim() || '';
}

function labelOf(node: Control, widget?: AuiWidget) {
  const root = node.getRootNode() as Document | ShadowRoot;
  const linked = node.getAttribute('aria-labelledby')?.split(/\s+/).map(id => onlyText(root.getElementById(id))).join(' ').trim();
  const labelled = Array.from(node.labels || []).map(label => {
    const copy = label.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('input,textarea,select,button,[aria-hidden="true"]').forEach(child => child.remove());
    return onlyText(copy);
  }).find(Boolean);
  const wrapper = node.closest('.ant-form-item,.el-form-item,.aui-form-item,.ivu-form-item,.form-group,.form-item,[data-field]');
  // A radio's own label is an answer. Read the shared question at the
  // group boundary, including form builders with a separate label column.
  const groupPrompt = widget?.radios && widget.root !== node.form
    ? fieldPrompt(node) || nearbyPrompt(widget.root) : undefined;
  const question = widget?.radios && (onlyText(wrapper?.querySelector('.aui-form-item__label,.el-form-item__label,.ant-form-item-label,.form-label,.ivu-form-item-label'))
    || onlyText(widget.root.querySelector(':scope > legend,:scope > [data-label],:scope > .form-label')) || widget.root.getAttribute('aria-label')
    || groupPrompt?.label);
  const auiLabel = onlyText(wrapper?.querySelector(':scope > .aui-form-item__label'));
  const nearby = onlyText(wrapper?.querySelector('label,.ant-form-item-label,.el-form-item__label'));
  const before = node.previousElementSibling?.matches('label,[data-label],.form-label') ? onlyText(node.previousElementSibling) : '';
  const label = question || auiLabel || node.getAttribute('aria-label') || linked || labelled || nearby || before || (node.getAttribute('placeholder') || '').replace(/^(?:请输入|请选择|请填写|enter\s+|select\s+)/i, '');
  const stripped = label.replace(/[*＊\s]+$/g, '').replace(/[（(]?\s*(?:格式[：:]?)?\s*(?:yyyy[-./年]?mm?(?:[-./月]?dd?日?|月)?|mm[-./]yyyy|(?:mm|dd)[-./](?:mm|dd)[-./]yyyy)\s*[）)]?$/i, '').replace(/^[*＊\s]+|[：:*＊\s]+$/g, '').trim();
  const scoped = widget?.kind === 'aui-select' && /^(?:联系电话|手机号码|手机|手机号)$/.test(stripped) ? '手机国际区号'
    : stripped === '证件' ? widget?.kind === 'aui-select' ? '证件类型' : '证件号码' : stripped;
  return { label: scoped, labelMask: dateMask(label), marked: !!groupPrompt?.required || /[*＊]/.test(label) || !!wrapper?.querySelector('.ant-form-item-required') || wrapper?.classList.contains('is-required') || false };
}

function scopes(node: HTMLElement, label: string) {
  let parent: Element | null = node.parentElement;
  let context = '';
  let personalBlock:Element|undefined;
  let group: Element | undefined;
  const kind = kindOf(label);
  let supplement: { kind: SupplementKind; group: Element; context: string; blocked: boolean } | undefined;
  while (parent && !parent.matches('body,html')) {
    if (!group && parent.matches('fieldset,[data-record],[data-record-id],[role="group"],.education-item,.experience-item,.project-item,.publication-item,.paper-item,.skill-item,.language-item,.award-item,.scholarship-item,.module-container') && !parent.matches('.aui-radio-group,[role="radiogroup"]') && !(node.matches('input[type=radio]') && parent.matches('fieldset') && !kindOf(onlyText(parent.querySelector('legend'))))) group = parent;
    const title = parent.getAttribute('data-section') || parent.getAttribute('aria-label')
      || onlyText(parent.querySelector(':scope > legend,:scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > header > h2,:scope > header > h3,:scope > [data-section-title],:scope > .section-title,:scope > .module-header .module-header-title,:scope > .module-title,:scope > .section-header .title,:scope > .step-header .step-header-title'))
      || plainHeading(parent);
    if (title && /(?:推荐人|紧急联系人|亲属|家庭成员|紧急联系|reference|emergency|登录|注册|sign in|sign up|正式工作经历)/i.test(title)) return { kind, group: group || parent, context: title, blocked: true };
    const section = kindOf(title);
    if (isSupplement(section) && !supplement) supplement = { kind: section, group: group || parent, context: title, blocked: false };
    if (supplement?.kind === 'publication' && publishedScope.test(title)) supplement.context = title;
    if (section && !isSupplement(section) && !supplement) return { kind: section, group: group || parent, context: title, blocked: false };
    if (!context && personalHeading.test(title)) personalBlock=parent;
    if (!context && title) context = title;
    parent = parent.parentElement;
  }
  return supplement || { kind, group: group || node.closest('form') || node.ownerDocument.body, context, blocked: false, personalBlock };
}

function isSelect(node: Control): node is HTMLSelectElement { return node.tagName === 'SELECT'; }

function auiWidget(node: Control): AuiWidget | 'skip' | undefined {
  if (node.type === 'radio') {
    const parent = node.closest<HTMLElement>('[role="radiogroup"],.radio-group,[class$="-radio-group"],[class*="-radio-group "],fieldset,.form-group,.form-item,[data-field],[class*="field-control-wrap"],[class*="field-content"]')
      || (node.name ? node.form : null);
    if (!parent) return 'skip';
    const radios = Array.from(parent.querySelectorAll<HTMLInputElement>('input[type="radio"]')).filter(radio => radio.name === node.name && radio.form === node.form);
    return radios[0] === node && radios.length>1 ? { kind: 'aui-radio', root: parent, radios } : 'skip';
  }
  const picker = node.closest<HTMLElement>('.el-select,.ant-select');
  if (picker && !isSelect(node) && !picker.closest('.aui-form-item')) {
    if (picker.matches('.is-disabled,.ant-select-disabled,.ant-select-multiple,[aria-disabled="true"]')
      || picker.querySelector('.el-select__tags,.el-tag,[aria-multiselectable="true"]')) return 'skip';
    return picker.querySelector('input:not([type=hidden])') === node ? { root: picker, kind: 'menu-select' } : 'skip';
  }
  const item = node.closest<HTMLElement>('.aui-form-item');
  if (!item) return;
  const select = node.closest<HTMLElement>('.aui-select');
  if (select) {
    if (select.querySelector('input.aui-input__inner') !== node) return 'skip';
    const widgets = Array.from(item.querySelectorAll<HTMLElement>('.aui-select')).filter(visible);
    if (widgets.length > 1) return widgets[0] === select ? { kind: 'aui-linked-select', root: item } : 'skip';
    return { kind: 'aui-select', root: select };
  }
  const date = node.closest<HTMLElement>('.picker');
  if (date && date.querySelector('.aui-popover-wrapper input') === node) return { kind: 'aui-date', root: date };
}

function linkedInputs(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>('.aui-select')).filter(visible)
    .map(select => select.querySelector<HTMLInputElement>('input.aui-input__inner')).filter((input): input is HTMLInputElement => !!input);
}

function radioOptions(widget: AuiWidget) {
  return widget.radios!.map((radio, index) => ({
    label: onlyText(radio.labels?.[0] || radio.closest('label')) || radio.getAttribute('aria-label') || radio.value,
    value: '@row:' + index,
  })).filter((_, index) => {
    const radio = widget.radios![index];
    return !radio.matches(':disabled') && !radio.closest('[aria-disabled="true"],[hidden],[inert],[aria-hidden="true"],.is-disabled') && visible(radio.closest('label') || radio);
  });
}

function currentValue(node: Control, widget?: AuiWidget): string {
  if (widget?.kind === 'menu-select') {
    const selected = widget.root.querySelector('.ant-select-selection-item,.el-select__selected-item.el-select__placeholder:not(.is-transparent)');
    return onlyText(selected) || node.value;
  }
  if (widget?.kind === 'aui-linked-select') {
    const values = linkedInputs(widget.root).map(input => input.value.trim());
    return values.length && values.every(Boolean) ? values.join(' / ') : '';
  }
  if (widget?.radios) {
    const index = widget.radios.findIndex(radio => radio.checked);
    return index < 0 ? '' : '@row:' + index;
  }
  if (isSelect(node)) {
    const option = node.selectedOptions[0];
    return option && !option.disabled && !/^(请选择|请选择一项|选择一项|select|please select|select an option)[.… ]*$/i.test(option.text.trim()) ? option.value : '';
  }
  if (node.type === 'checkbox' || node.type === 'radio') return (node as HTMLInputElement).checked ? node.value : '';
  return node.value;
}

// Inserting a dependent field must not change the identity of later controls.
const ids = new WeakMap<Element, string>();
let nextId = 0;
function idFor(element: Element) {
  if (!ids.has(element)) ids.set(element, String(++nextId));
  return ids.get(element)!;
}

export function scanPage(): { scan: Scan; cache: ScanState } {
  const roots: (Document | ShadowRoot)[] = [];
  const nodes = new Map<string, FieldControl>();
  const surfaces = new Map<string,Surface>();
  const lockedLabNames = new Set<string>();
  const elementOf = (field:ScannedField) => (surfaces.get(field.id) || nodes.get(field.id)!)!.node;
  const fields: ScannedField[] = [];
  let skippedFrames = 0;
  function visit(root: Document | ShadowRoot) {
    roots.push(root);
    const covered = new Set<Element>();
    const ignored = '[inert],[aria-hidden=true],[role=listbox],[role=option],.aui-select-dropdown,.el-select-dropdown,.ant-select-dropdown';
    function addSurface(surface:Surface, label:string, required:boolean, row?:ReturnType<typeof structure>) {
      const {node,kind:widget}=surface;
      const scope=scopes(node,label);
      const kind=row?.kind || scope.kind;
      const form=node.closest('form');
      const id=idFor(node);
      const current=readSurface(surface);
      const blocked=scope.blocked || !!form?.querySelector('input[type=password],input[autocomplete=one-time-code]') ||
        !!node.closest('[aria-disabled=true],[inert],:disabled,[aria-readonly=true]') || privateField.test(label);
      if (widget==='choice' && !label && !required && !current) return;
      fields.push({id,label,kind,required,blocked,widget,current,context:scope.context,
        type:widget==='period'?'month':'combobox', name:'', autocomplete:'', maxLength:-1,
        formId:idFor(form || node.ownerDocument.body),groupId:row?.group || idFor(scope.group)});
      surfaces.set(id,surface);
    }
    for (const node of root.querySelectorAll<HTMLElement>(':is('+choiceRoot+'):not(input,select,textarea)')) {
      if (!visible(node) || node.closest(ignored+',.el-select,.ant-select,.aui-select') ||
          node.parentElement?.closest(choiceRoot) || node.querySelector('select')) continue;
      if (node.matches('.ud__select__selector') && (node.matches('[class*="-multiple"],[class*="-disabled"]') ||
        node.querySelector(':disabled,[aria-disabled=true],[aria-readonly=true],[aria-multiselectable=true]'))) continue;
      if (node.matches('[role=button]') && (node.querySelectorAll('input:not([type=hidden])').length!==1 ||
          node.querySelector('textarea,input:not([type=text],[type=search],[type=hidden],[type=tel],[type=combobox],:not([type]))') ||
          node.closest('a,button,[formaction]'))) continue;
      const path=structure(node);
      const prompt=fieldPrompt(node) || nearbyPrompt(node);
      const label=path.label || compositeIdentity(node) || choiceLabel(node,prompt.label);
      if (!label && !prompt.required) continue;
      addSurface({node,kind:'choice'},label,prompt.required,path);
      node.querySelectorAll('input,textarea').forEach(input=>covered.add(input));
    }
    for (const node of root.querySelectorAll<Control>('input,textarea,select')) {
      if (covered.has(node) || node.closest(ignored)) continue;
      if (node.tagName==='INPUT' && !node.closest('.aui-form-item,.ant-form-item,.el-form-item') &&
          ['text','hidden','search'].includes(node.type) && node.parentElement && /(?:YYYY|\d{4})\s*[-./年]\s*(?:MM|\d{1,2})/i.test(onlyText(node.parentElement.parentElement || node.parentElement))) {
        const indexed=structure(node);
        const nearby=indexed.kind ? indexed : surroundingRow(node);
        if (nearby && (nearby.kind==='competition'||nearby.kind==='scholarship')) {
          const month=monthControl(node);
          if (month) {
            const prompt=nearbyPrompt(month);
            if (indexed.label==='获奖时间' || /获奖|获得|颁发|日期|时间|date/i.test(prompt.label)) {
              addSurface({node:month,kind:'period'},'获奖时间',prompt.required,nearby);
              continue;
            }
          }
        }
        const parts=periodParts(node);
        if (parts) {
          const prompt=nearbyPrompt(parts[0]);
          const row=nearby;
          const kind=row?.kind || scopes(node,prompt.label).kind;
          if (kind && ['education','internship','project','campus','conference'].includes(kind)) {
            parts.forEach((part,i)=>addSurface({node:part,kind:'period'},kind==='education' ? (i?'毕业时间':'入学时间') : (i?'结束时间':'开始时间'),prompt.required,row));
            continue;
          }
        }
      }
      const visibleNode = node.type === 'radio' ? node.closest('label') || node : node;
      if (!visible(visibleNode) || visibleNode.closest('[inert],[aria-hidden="true"],.aui-select-dropdown,.el-select-dropdown,.ant-select-dropdown') || ['button', 'hidden', 'submit', 'reset', 'image'].includes(node.type)) continue;
      const disabled = node.type !== 'radio' && node.matches(':disabled');
      let widget = auiWidget(node);
      if (widget === 'skip') continue;
      const indexed=structure(node);
      const range=!widget && !disabled && node.tagName==='INPUT' && monthRange(node);
      if (range) {
        addSurface({node,kind:'period'},range.label,range.required || node.required || node.getAttribute('aria-required')==='true',indexed);
        continue;
      }
      const yearInput=!widget && node.tagName==='INPUT' && ['text','number','search'].includes(node.type) &&
        (/^YYYY$/i.test(node.getAttribute('placeholder')?.trim() || '') || indexed.label==='获奖年份');
      const path=yearInput && !indexed.kind ? surroundingRow(node) || indexed : indexed;
      const { label: sharedLabel, marked, labelMask } = labelOf(node, widget);
      const rawLabel=(!widget && dateRangeLabel(node,sharedLabel)) || sharedLabel;
      const hint=/^(?:如无|若无|没有.{0,8}请|例如|例[：:]|建议填写|你的真实姓名)/.test(rawLabel);
      const outer=fieldPrompt(node);
      const prompt=outer || ((!widget || widget.kind==='menu-select') && (yearInput || generic(rawLabel) || hint || node.hasAttribute('readonly'))
        ? nearbyPrompt(widget?.root || node) : undefined);
      const yearLabel=yearInput && [rawLabel,indexed.label,prompt?.label].find(label=>
        label && profileFieldKey(path.kind || 'personal',label)?.endsWith('Date'));
      if (yearLabel) widget={kind:'year',root:node};
      const readOnly = node.hasAttribute('readonly') && (!widget || widget.kind === 'aui-date');
      // Single calendar inputs can switch readonly on first focus. Writing
      // their text buffer does not select a date in the underlying form.
      const calendar=!widget && !disabled && node.tagName==='INPUT' && node.type==='text' &&
        node.closest('.ant-picker,.rc-picker');
      if (calendar && !calendar.matches('.ant-picker-range,.rc-picker-range,[class*="picker-disabled"]') &&
          calendar.querySelectorAll('input:not([type=hidden])').length===1) {
        const label=generic(rawLabel) ? indexed.label || prompt?.label : rawLabel;
        const format=labelMask || dateMask([node.getAttribute('data-date-format'),node.getAttribute('data-format'),
          node.getAttribute('placeholder'),node.getAttribute('aria-label')].join(' '));
        if (label && !format?.includes('D') && /^(?:入学|毕业|预计毕业|毕业或预计毕业|开始|结束|获奖|获得|入职|离职|实习开始|实习结束|项目开始|项目结束)(?:时间|日期|年月)$/.test(label)) {
          addSurface({node,kind:'period'},label,marked || !!prompt?.required || node.required || node.getAttribute('aria-required')==='true',indexed);
          continue;
        }
      }
      if (readOnly && !widget && node.tagName==='INPUT' && !disabled && !node.closest('[role=combobox],.el-date-editor,.ant-picker,.aui-form-item')) {
        const label=indexed.label || (generic(rawLabel) ? prompt?.label : rawLabel);
        if (label && /^(?:入学|毕业|预计毕业|开始|结束|获奖|获得|发表|入职|离职|实习开始|实习结束|项目开始|项目结束|颁发|考试)(?:时间|日期|年月)$/.test(label)) {
          addSurface({node,kind:'period'},label,marked || !!prompt?.required || node.required,indexed);
          continue;
        }
      }
      if (readOnly && !node.value && !widget && !node.closest('.el-select,.ant-select,.el-date-editor,[role="combobox"]')) continue;
      const id = idFor(node);
      const composite=!widget && !path.kind && (generic(rawLabel) || /^(个人证件|证件信息|身份证件)$/.test(rawLabel)) ? compositeIdentity(node) : '';
      const rangeEnd=/^(开始|结束)(时间|日期|年月)$/.test(rawLabel);
      const external=outer && !rangeEnd && !node.labels?.length && !node.hasAttribute('aria-label') &&
        !node.hasAttribute('aria-labelledby') && !indexed.label && !node.closest('.ant-form-item,.aui-form-item,.el-form-item') ? outer.label : '';
      const original=yearLabel || composite || external || (generic(rawLabel) || hint ? indexed.label || prompt?.label || rawLabel : rawLabel);
      if (!widget && !readOnly && node.tagName==='INPUT' && node.type==='text' &&
          /(?:日期|时间|年月)$/.test(original) && node.closest('[class$="-date-picker"],[class*="-date-picker "]'))
        widget={kind:'aui-date',root:node};
      const scope=scopes(node,original);
      const { kind:inferred, group, context, blocked } = scope;
      const kind=path.kind || inferred;
      // Read locked language names as row identifiers, never as writable fields.
      const lockedLanguage = (disabled || readOnly) && kind === 'language'
        && (!original || profileFieldKey('language', original) === 'language' || /^(?:英语|日语|English|Japanese)$/i.test(original));
      const label = lockedLanguage ? '语言名称' : original;
      // Some forms lock a previously entered birthday when the issuer is selected.
      const lockedBirth = disabled && !kind && profileFieldKey('personal', label) === 'birthDate';
      // Choosing “none” can disable the adjacent name editor. Keep it only
      // for identifying the paired level selector while grouping fields.
      const lockedLab = disabled && !widget && (!kind || kind==='education') && label==='实验室';
      if (lockedLab) lockedLabNames.add(id);
      if (disabled && !lockedLab && !lockedLanguage && !lockedBirth && profileFieldKey('personal', label) !== 'idType') continue;
      const form = node.form || node.ownerDocument.body;
      const personalBlock=node.form && !kind && 'personalBlock' in scope && scope.personalBlock && !blocked
        && ['name','phone','email'].includes(profileFieldKey('personal',label) || '') ? scope.personalBlock : undefined;
      const passwordForm = !!node.form?.querySelector('input[type="password"],input[autocomplete="one-time-code"]');
      const options = widget?.radios ? radioOptions(widget) : isSelect(node) ? Array.from(node.options).filter(item => !item.disabled && !item.closest('optgroup[disabled]') && !item.hidden).map(option => ({ label: option.text, value: option.value })) : undefined;
      const type = node.getAttribute('role') === 'combobox' && node.tagName === 'INPUT' ? 'combobox' : node.type;
      const autocomplete = node.getAttribute('autocomplete') || '';
      const idNumber = !kind && profileFieldKey('personal', label) === 'idNumber';
      const sensitive = passwordForm || type === 'file' || type === 'password'
        || (!idNumber && privateField.test([label, node.name, autocomplete].join(' ')));
      const current = currentValue(node, widget) || (lockedLanguage ? [original, node.closest('[title]')?.getAttribute('title'),
        node.closest('[aria-label]')?.getAttribute('aria-label'), onlyText(widget?.root)].find(value => /^(?:英语|日语|English|Japanese)$/i.test(value || '')) || '' : '');
      if (disabled && !current && !lockedLab) continue;
      const mask = yearLabel ? 'YYYY' : dateMask([node.getAttribute('data-date-format'), node.getAttribute('data-format'), node.getAttribute('placeholder'),
        node.getAttribute('aria-label'), onlyText(node.closest('.aui-form-item,.ant-form-item,.el-form-item')?.querySelector('label'))].join(' ')) || labelMask;
      fields.push({ id, label, mask, name: node.name, autocomplete, type, context, kind, widget: widget?.kind,
        validation: current && (widget?.kind === 'aui-select' || widget?.kind === 'aui-date') && errorState(node) ? (disabled ? 'locked' : 'invalid') : undefined,
        linked: widget?.kind === 'aui-linked-select' ? linkedInputs(widget.root).map(input => input.value.trim()) : undefined,
        formId: idFor(form), contactSection: personalBlock ? idFor(personalBlock) : undefined,
        groupId: path.group || idFor(group), current: (sensitive || idNumber || lockedBirth) && current ? '•••' : current,
        required: node.required || node.getAttribute('aria-required') === 'true' || marked || !!prompt?.required || !!composite,
        blocked: blocked || sensitive || (readOnly && !lockedLanguage && !lockedBirth) || (isSelect(node) && node.multiple) || (type === 'radio' && !widget?.radios), options,
        maxLength: isSelect(node) || widget?.radios ? -1 : node.maxLength });
      nodes.set(id, { node, widget });
    }
    for (const frame of root.querySelectorAll('iframe')) {
      if (!visible(frame)) continue;
      if (frame.contentDocument?.body) visit(frame.contentDocument);
      else skippedFrames++;
    }
    for (const element of root.querySelectorAll('*')) if (element.shadowRoot) visit(element.shadowRoot);
  }
  visit(document);
  groupCards(fields,elementOf);
  // Some portals render a separate, untitled form for each record.
  const grouped = new Map<string, ScannedField[]>();
  for (const field of fields) {
    const key = field.formId + ':' + field.groupId;
    field.groupId = key;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(field);
  }
  for (const group of grouped.values()) {
    const kinds = new Set(group.map(field => field.kind).filter(Boolean));
    if (kinds.size !== 1) continue;
    const [kind] = kinds;
    if (kind && group.some(field => field.kind && profileFieldKey(kind, field.label))) {
      for (const field of group) {
        if (!field.kind && !profileFieldKey('personal', field.label) && profileFieldKey(kind, field.label)) field.kind = kind;
      }
    }
  }
  // Repeated blocks may share a heading or even the same form. Separate
  // sibling rows using their individual containers, never label order alone.
  for (const fieldsInForm of grouped.values()) {
    for (const kind of new Set(fieldsInForm.map(f => f.kind))) {
      if (!kind) continue;
      const same = fieldsInForm.filter(f => f.kind === kind);
      const titles = same.filter(f => profileFieldKey(kind,f.label) === entryTitleKeys[kind]);
      if (titles.length < 2) continue;
      const elements = titles.map(elementOf);
      const containers = elements.map(node => {
        let root: Element = node;
        while (root.parentElement && !root.parentElement.matches('body,html') &&
          !elements.some(other => other !== node && root.parentElement!.contains(other))) root = root.parentElement;
        return root;
      });
      if (!same.every(field => containers.some(el => el.contains(elementOf(field))))) continue;
      for (const field of same) {
        const container = containers.find(el => el.contains(elementOf(field)));
        if (container && container.querySelector('input,textarea,select')) field.groupId = idFor(container);
      }
    }
  }
  // A picker can remount its input on commit. Only a unique date label within
  // the same live form and record can serve as its identity across renders.
  for (const group of grouped.values()) {
    for (const field of group) {
      // Auxiliary inputs and icons can separate the visible pair in the DOM.
      // Resolve the two labels only inside one already isolated education row.
      if (field.kind==='education' && field.label==='实验室' && field.widget==='choice') {
        const paired=group.filter(f=>f.kind===field.kind && f.groupId===field.groupId && f.label==='实验室' && !f.widget);
        if (paired.length===1) field.label='实验室级别';
      }
      if (field.widget !== 'aui-date' || !field.label || group.filter(f => f.groupId === field.groupId && f.label === field.label).length !== 1) continue;
      const control = nodes.get(field.id)!;
      nodes.delete(field.id);
      field.id = JSON.stringify(['date',field.formId,field.groupId,field.kind,field.label]);
      nodes.set(field.id, control);
    }
  }
  const id = crypto.randomUUID();
  for (const fieldId of lockedLabNames) nodes.delete(fieldId);
  const scannedFields=fields.filter(f=>!lockedLabNames.has(f.id));
  const hint = `${document.title} ${location.hostname} ${location.pathname} ${location.hash.slice(0, 200)} ${onlyText(document.querySelector('h1'))}`;
  const pageHint = /(?:简历|招聘|校招|社招|应聘|候选人|网申|求职|投递|resume|career|recruit|job|candidate|application|apply)/i.test(hint);
  const empty = new Set<Kind>();
  const general = new Set<HTMLElement>();
  const buttons = addButtons(roots, visible,empty,general);
  if (buttons.has('scholarship') && general.has(buttons.get('scholarship')!)) {
    for (const field of fields) if (field.kind==='competition' && (field.context==='荣誉' || field.label==='荣誉名称')) field.kind='scholarship';
  }
  const awardButton = buttons.get('competition');
  const combinedAwards = !!awardButton && general.has(awardButton);
  const adders = Object.fromEntries(Array.from(buttons, ([kind,btn]) => [kind,idFor(btn)]));
  // A department may reset the major in its own education card.
  const majors=new Map<string,Surface>();
  const education=fields.filter(f=>f.kind==='education' && !f.blocked && f.widget==='choice');
  for (const dept of education.filter(f=>profileFieldKey('education',f.label)==='department')) {
    const related=education.filter(f=>f.formId===dept.formId && f.groupId===dept.groupId && profileFieldKey('education',f.label)==='major');
    if (related.length===1) majors.set(dept.id,surfaces.get(related[0].id)!);
  }
  // Observe edit affordances without opening, saving or switching sections.
  const hasEdit = pageHint && roots.some(root=>[...root.querySelectorAll<HTMLElement>('button,[role=button],a,[title],[aria-label],[class*="edit" i]')]
    .some(el=>!el.closest('nav,header,[role=navigation],[hidden],[inert],[aria-hidden=true],:disabled,[aria-disabled=true]') &&
      [el.getAttribute('aria-label'),el.getAttribute('title'),el.textContent].some(text=>
        text && /^(?:编辑|修改)(?:简历|基本信息|个人信息|教育经历|项目经历|工作经历|实习经历)?$|^edit(?: resume| profile)?$/i.test(text.trim())) && visible(el)));
  return { scan: { scanId: id, origin: location.origin, host: location.hostname, fields:scannedFields, pageHint, skippedFrames, hasEdit, adders, emptySections:[...empty], combinedAwards }, cache: { id, nodes, surfaces, buttons, majors } };
}

function setValue(node: Control, value: string, mode: 'commit' | 'search' = 'commit') {
  const view = node.ownerDocument.defaultView!;
  const prototype = node.tagName === 'INPUT' ? view.HTMLInputElement.prototype : isSelect(node) ? view.HTMLSelectElement.prototype : view.HTMLTextAreaElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  setter?.call(node, value);
  if (mode === 'search') {
    // A query is not a committed selection. Some controls close the popup on change.
    node.dispatchEvent(new view.InputEvent('input', { bubbles: true, composed: true,
      inputType: value ? 'insertText' : 'deleteContentBackward', data: value || null }));
    return;
  }
  node.dispatchEvent(new view.Event('input', { bubbles: true, composed: true }));
  node.dispatchEvent(new view.Event('change', { bubbles: true, composed: true }));
}

function nextPaint() {
  return new Promise<void>(resolve => {
    let timer = window.setTimeout(resolve, 100);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      window.clearTimeout(timer);
      resolve();
    }));
  });
}

async function revealControl(node: HTMLElement) {
  const rect = node.getBoundingClientRect();
  const viewport = node.ownerDocument.documentElement;
  if (rect.top < 0 || rect.bottom > viewport.clientHeight || rect.left < 0 || rect.right > viewport.clientWidth) {
    node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    await nextPaint();
  }
}

function comboOption(node: Control, value: string, key?: string): HTMLElement | undefined {
  const root = node.getRootNode() as Document | ShadowRoot;
  const owner = node.getAttribute('aria-controls') || node.getAttribute('aria-owns') || '';
  const list = root.getElementById(owner);
  if (!list || !visible(list)) return undefined;
  const entries = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]')).filter(item => visible(item) && item.getAttribute('aria-disabled') !== 'true');
  const options = entries.map((entry, index) => ({ label: onlyText(entry), value: '@row:' + index }));
  const selected = matchingOption(options, value, key);
  return selected ? entries[Number(selected.value.slice(5))] : undefined;
}

async function writeCombo(node: Control, action: LocalAction) {
  const { value, key } = action;
  const old = node.value;
  node.focus({ preventScroll: true });
  if (!node.isConnected || node.value !== old || node.hasAttribute('readonly')) return false;
  setValue(node, value, 'search');
  const option = await waitForChange(node.getRootNode(), () => comboOption(node, value, key));
  if (!option?.isConnected || !node.isConnected || node.value !== value) {
    if (node.isConnected && node.value === value) setValue(node, old, 'search');
    return false;
  }
  if (key === 'rank') action.selectedRank = onlyText(option);
  option.click();
  await nextPaint();
  if (key === 'major' && node.ownerDocument.activeElement === node) {
    node.blur();
    await nextPaint();
  }
  return node.isConnected && !!matchingOption([{ label: node.value, value: '@row:0' }], action.selectedRank || value, key) && node.validity.valid;
}

function waitForChange<T>(root: Node, read: () => T | undefined): Promise<T | undefined> {
  const first = read();
  if (first) return Promise.resolve(first);
  return new Promise(resolve => {
    // A transition can finish without another DOM mutation.
    const timeout = window.setTimeout(() => { observer.disconnect(); resolve(read()); }, 700);
    const observer = new MutationObserver(() => {
      const result = read();
      if (result) { clearTimeout(timeout); observer.disconnect(); resolve(result); }
    });
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}

function unchanged({ node, widget }: FieldControl, expected?: string) {
  const actual = currentValue(node, widget);
  return node.isConnected && (expected === undefined ? !actual.trim() : !!expected.trim() && actual === expected);
}

async function writeMenuSelect(control: FieldControl, action: LocalAction, expected?: string) {
  const { node, widget } = control;
  const root = widget!.root;
  const doc = node.ownerDocument;
  const ant = root.matches('.ant-select');
  const menus = () => Array.from(doc.querySelectorAll<HTMLElement>(ant ? '.ant-select-dropdown' : '.el-select-dropdown'))
    .filter(menu => visible(menu) && !menu.matches('.ant-select-dropdown-hidden,[aria-hidden="true"]'));
  const previous = new Set(menus());
  const opener = root.querySelector<HTMLElement>('.ant-select-selector,.el-select__wrapper,.el-input') || node;
  if (node.getAttribute('aria-expanded') !== 'true' || !previous.size) {
    if (ant) opener.dispatchEvent(new doc.defaultView!.MouseEvent('mousedown', { bubbles: true, button: 0 }));
    else opener.click();
  }
  const close = () => {
    node.dispatchEvent(new doc.defaultView!.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    node.blur();
  };
  const findChoice = () => {
    const displayed = menus();
    const parentId = node.getAttribute('aria-controls') || node.getAttribute('aria-owns');
    const linked = parentId && doc.getElementById(parentId);
    const opened = displayed.filter(menu => linked ? menu.contains(linked) :
      !previous.has(menu) || (displayed.length === 1 && node.getAttribute('aria-expanded') === 'true'));
    if (opened.length !== 1) return;
    const choices = Array.from(opened[0].querySelectorAll<HTMLElement>('.el-select-dropdown__item,.ant-select-item-option'))
      .filter(el => visible(el) && !el.matches('.is-disabled,.ant-select-item-option-disabled,[aria-disabled="true"]'));
    const options = choices.map((el, i) => ({ label: onlyText(el.querySelector('.ant-select-item-option-content') || el), value: '@row:' + i }));
    const choice = matchingOption(options, action.value, action.key);
    return choice && { label: choice.label, el: choices[Number(choice.value.slice(5))] };
  };
  let match = findChoice();
  const search = !match && expected === undefined && action.key === 'major' &&
    node.tagName === 'INPUT' && !node.hasAttribute('readonly') && unchanged(control);
  if (search) {
    node.focus({ preventScroll: true });
    if (!unchanged(control)) return false;
    setValue(node, action.value, 'search');
  }
  if (!match) match = await waitForChange(doc, findChoice);
  if (search && node.value !== action.value) return false;
  if (!match?.el.isConnected || !node.isConnected || (!search && !unchanged(control, expected))) {
    if (search && node.isConnected) setValue(node, '', 'search');
    close();
    return false;
  }
  if (action.key === 'rank') action.selectedRank = match.label;
  match.el.click();
  await nextPaint();
  if (search && doc.activeElement === node) { node.blur(); await nextPaint(); }
  return node.isConnected && currentValue(node, widget).trim() === match.label && !node.closest('.is-error,.ant-form-item-has-error');
}

async function writeAuiSelect(control: FieldControl, action: LocalAction, expected?: string) {
  const { value, key } = action;
  const node = control.node;
  const widget = control.widget!.root;
  const doc = node.ownerDocument;
  const visibleMenus = () => Array.from(doc.querySelectorAll<HTMLElement>('.aui-select-dropdown:not([aria-hidden="true"])')).filter(visible);
  const before = new Set(visibleMenus());
  const opener = widget.querySelector<HTMLElement>('.aui-input__suffix') || node;
  // AUI can leave several popups mounted under body. The arrow's direction
  // is theme dependent and is not proof of which popup belongs to this input.
  const anchored = (menu: HTMLElement) => {
    const field = node.getBoundingClientRect();
    const list = menu.getBoundingClientRect();
    const gap = Math.min(Math.abs(list.top - field.bottom), Math.abs(field.top - list.bottom));
    return list.height > 0 && list.left < field.right && list.right > field.left && gap < field.height;
  };
  const relatedMenu = () => {
    const menus = visibleMenus();
    const ids = [node, widget].flatMap(el => ['aria-controls','aria-owns','aria-describedby'].map(attr => el.getAttribute(attr))).join(' ').split(/\s+/);
    const related = menus.filter(menu => ids.some(id => id && menu.contains(doc.getElementById(id))));
    if (related.length) return related.length === 1 ? related[0] : undefined;
    const opened = menus.filter(candidate => !before.has(candidate));
    if (opened.length === 1) return opened[0];
    if (node.hasAttribute('readonly') && node.getAttribute('aria-expanded') !== 'true') return;
    const attached = menus.filter(anchored);
    if (attached.length === 1) return attached[0];
    if (menus.length === 1 && doc.activeElement === node && widget.querySelector('.aui-select__caret.is-reverse')) return menus[0];
  };
  let trigger: HTMLElement = node;
  if (!relatedMenu()) {
    // AUI may suppress the popup when its anchor is outside a scroll container.
    await revealControl(node);
    if (!unchanged(control, expected) || !visible(node) || node.matches(':disabled')) return '滚动后网页内容已变化，请重新检查';
    node.focus({ preventScroll: true });
    await nextPaint();
    if (!unchanged(control, expected)) return '展开时网页内容已变化，请重新检查';
    if (!relatedMenu()) node.click();
  }
  let menu = await waitForChange(doc, relatedMenu);
  if (!menu && opener !== node && !visibleMenus().length && unchanged(control, expected)) {
    trigger = opener;
    opener.click();
    menu = await waitForChange(doc, relatedMenu);
  }
  if (!menu) {
    return visibleMenus().length ? '无法确定当前下拉框对应的列表，请收起其他菜单后重试' : '网页未展开选项，请点开下拉框后重试';
  }

  let duplicate = false;
  let visibleCount = 0;
  let languageChoices = '';
  function findOption() {
    const live = relatedMenu();
    if (!live || live.matches('[aria-busy="true"],.is-loading')) return;
    const selector = '.aui-select-dropdown__item,[role="option"],li';
    const options = Array.from(live.querySelectorAll<HTMLElement>(selector))
      .filter(item => visible(item) && !item.querySelector(selector) && !item.closest('.disabled,.is-disabled,[aria-disabled="true"],[aria-hidden="true"]'));
    visibleCount = options.length;
    const list = options.map((option, index) => ({ label: onlyText(option.querySelector('.aui-select-dropdown__item-label') || option), value: '@row:' + index }));
    const matched = matchingOption(list, value, key);
    if (key === 'language') languageChoices = !matched && list.length && list.every(row => /^(简体中文|繁体中文)$/.test(row.label))
      ? list.map(row => row.label).join('、') : '';
    if (key === 'major') duplicate = !matched && list.filter(row => matchingOption([row], value, key)).length > 1;
    return matched ? { node: options[Number(matched.value.slice(5))], label: matched.label } : undefined;
  }
  let option = findOption();
  let query: HTMLInputElement | undefined;
  if (expected === undefined && !option && (['school', 'major', 'targetCity', 'secondCity', 'company'].includes(key || '') || !menu.querySelector('.aui-select-dropdown__item,[role="option"]'))) {
    // The menu can swap its read-only display for a separate search input.
    const editable = () => {
      if (!relatedMenu() || !unchanged(control)) return;
      const inputs = Array.from(widget.querySelectorAll<HTMLInputElement>('input:not([readonly]):not(:disabled)'))
        .filter(el => visible(el) && ['text', 'search'].includes(el.type) && !el.value.trim());
      return inputs.length === 1 ? inputs[0] : undefined;
    };
    if (key === 'major' || node.hasAttribute('readonly')) await nextPaint();
    const input = key === 'major' ? await waitForChange(doc, editable) : editable();
    if (input) {
      query = input;
      if (doc.activeElement !== input) input.focus({ preventScroll: true });
      if (!unchanged(control) || input.value.trim()) return '搜索期间输入已变化，请重新检查';
      setValue(input, value, 'search');
      if (key === 'major' && input.value === value) {
        // Some pickers run their filter on keyup. Never send Enter to a job application.
        input.dispatchEvent(new doc.defaultView!.KeyboardEvent('keyup', { key: value.at(-1), bubbles: true, composed: true }));
      }
    }
  }
  // Filtering can replace the entire popup. Always read its current rows, even on a reused DOM node.
  if (!option) option = await waitForChange(doc, findOption);
  if (option && query) {
    await nextPaint();
    option = findOption();
  }
  if (query && (query.value && query.value !== value || (query !== node && !unchanged(control)))) return '搜索期间输入已变化，请重新检查';
  if (!option?.node.isConnected || !relatedMenu()?.contains(option.node) || !node.isConnected ||
      (query ? query.value !== value : !unchanged(control, expected))) {
    const lostQuery = query && !query.value;
    if (query?.isConnected && query.value === value) setValue(query, '', 'search');
    if (relatedMenu()) {
      trigger.click();
      await waitForChange(doc, () => relatedMenu() ? undefined : true);
    }
    if (key === 'major') {
      if (lostQuery) return '专业搜索词已被网页清空，请重新检查';
      if (duplicate) return '专业列表有多个「' + value + '」，请手动选择';
      if (!query && node.hasAttribute('readonly')) return '专业框仍为只读，无法搜索「' + value + '」';
      return (query ? '搜索后' : '未找到可用的搜索框，') + '在 ' + visibleCount + ' 个可选项中未找到唯一匹配的专业「' + value + '」';
    }
    if (key === 'rank') return '没有匹配档案「' + value + '」的排名选项，请核对网页档位';
    if (languageChoices) return '当前列表只有「' + languageChoices + '」，没有「' + value + '」。请核对语言栏';
    return visibleCount ? '已展开 ' + visibleCount + ' 个选项，未找到唯一匹配项' : '下拉框未返回可用选项，请核对上一级选择';
  }
  if (key === 'rank') action.selectedRank = option.label;
  option.node.click();
  await nextPaint();
  if (query && doc.activeElement === query) {
    query.blur();
    await nextPaint();
  }
  // The portal validates some selections on blur, after it has closed the popup.
  if ((key === 'idCountry' || key === 'scope' || errorState(node)) && doc.activeElement === node) {
    const committed = await waitForChange(doc, () => node.isConnected && !relatedMenu() &&
      matchingOption([{label: node.value, value:'@row:0'}], value, key) || undefined);
    if (committed && doc.activeElement === node) { node.blur(); await nextPaint(); }
  }
  // A linked address can stay invalid until the last child has been selected.
  const linked = widget.closest('.aui-form-item')?.querySelectorAll('.aui-select').length;
  return !!await waitForChange(doc, () => {
    if (!node.isConnected || relatedMenu() || !node.validity.valid || (!(linked && linked > 1) && errorState(node))) return;
    return matchingOption([{ label: node.value, value: '@row:0' }], action.selectedRank || value, key);
  });
}

async function writeAuiDate(node: Control, value: string, expected?: string) {
  if (node.hasAttribute('readonly')) return false;
  await revealControl(node);
  if (!unchanged({node}, expected) || !visible(node) || node.matches(':disabled,[readonly]')) return false;
  const old = node.value;
  const doc = node.ownerDocument;
  const matches = () => node.isConnected && (node.value.trim() === value || sameDate(value, node.value));
  focusEditor(node);
  // Give the picker time to hydrate its editing buffer before input and blur.
  await nextPaint();
  if (!unchanged({node}, expected) || node.matches(':disabled,[readonly]') || doc.activeElement !== node) return false;
  setValue(node, value, 'search');
  await nextPaint();
  if (!matches() || doc.activeElement !== node) return false;
  node.dispatchEvent(new doc.defaultView!.Event('change', { bubbles: true, composed: true }));
  blurEditor(node);
  await nextPaint();
  // A previous "required" error can outlive the value change by several frames.
  if (matches() && errorState(node)) await waitForChange(doc, () => !matches() || !errorState(node) || undefined);
  const valid = matches() && !errorState(node);
  if (!valid && expected !== undefined && node.isConnected && (!node.value || node.value === value)) setValue(node, old);
  return valid;
}

async function writeLinked(control: FieldControl, action: FillAction) {
  const root = control.widget!.root;
  const path = action.path;
  if (!path || path.length !== linkedInputs(root).length) return false;
  const keys = ['schoolCountry', 'schoolProvince', 'schoolCity'];
  const matches = (i: number, value: string) => !!matchingOption([{ label: value, value: '@row:0' }], path[i], keys[i]);
  // Do not change a parent when the site has already set one of its children.
  const before = linkedInputs(root);
  if (before.some((node, i) => node.value && (!matches(i, node.value) || before.slice(0, i).some(other => !other.value)))) return false;
  for (const [i, value] of path.entries()) {
    const input = await waitForChange(root, () => {
      const node = linkedInputs(root)[i];
      return node && (node.value || !node.matches(':disabled')) ? node : undefined;
    });
    const select = input?.closest<HTMLElement>('.aui-select');
    if (!input || !select?.isConnected) return false;
    if (input.value) { if (!matches(i, input.value)) return false; continue; }
    const ok = await writeAuiSelect({ node: input, widget: { kind: 'aui-select', root: select } }, { id: action.id, key: keys[i], value });
    if (ok !== true) return typeof ok === 'string' ? '院校' + ['国家或地区','省份','城市'][i] + '未填入，' + ok : false;
  }
  return path.every((_, i) => matches(i, linkedInputs(root)[i]?.value || ''));
}

function errorState(node: Control) {
  return !node.validity.valid || node.getAttribute('aria-invalid') === 'true'
    || !!node.closest('.aui-form-item.is-error,.el-form-item.is-error,.ant-form-item-has-error,.ivu-form-item-error');
}

function failedWrite(control: FieldControl, action: FillAction) {
  const { widget, node } = control;
  if (!node.isConnected) return '网页已重建这个控件，请重新检查';
  if (action.key === 'major') return '网站未确认专业「' + action.value + '」，请核对网页中的选中结果';
  if (widget?.kind === 'aui-date' || action.key?.endsWith('Date')) return '网站未保留 ' + action.value + '，请核对日期精度和范围';
  if (widget?.kind === 'aui-linked-select') {
    const parts = linkedInputs(widget.root);
    const index = parts.findIndex(input => !input.value.trim());
    return '网站未确认院校' + (['国家或地区','省份','城市'][index] || '所在地') + '，请检查上一级选项';
  }
  if (widget?.kind === 'aui-select' || widget?.kind === 'menu-select') return '下拉框未确认匹配，请核对网页选项';
  return '网页未保留输入，请检查格式与校验提示';
}

async function apply(cache: ScanState, actions: LocalAction[], expected?: string) {
  const results: Record<string, boolean | string> = {};
  const protectedMajors=new Map<string,string>();
  const refreshDate = (action: LocalAction, control: FieldControl) => {
    if (control.node.isConnected || control.widget?.kind !== 'aui-date') return false;
    const fresh = scanPage();
    const next = fresh.cache.nodes.get(action.id);
    const field = fresh.scan.fields.find(f => f.id === action.id);
    if (!next || !field || field.widget !== 'aui-date' || field.blocked) return false;
    Object.assign(control,next);
    return true;
  };
  const verifyRemount = async (action: LocalAction, control: FieldControl) => {
    if (!refreshDate(action,control)) return;
    const current = control.node;
    if (current.value && errorState(current)) await waitForChange(current.ownerDocument, () => !errorState(current) || undefined);
    results[action.id] = sameDate(action.value,current.value) && !errorState(current);
  };
  const regular: { node: Control; action: FillAction; old: string }[] = [];
  const special: { control: FieldControl; action: FillAction }[] = [];
  for (const action of actions) {
    const control = cache.nodes.get(action.id);
    if (!control) continue;
    const { node, widget } = control;
    if (!unchanged(control, expected)) continue;
    if (widget?.radios) {
      const radio = widget.radios[Number(action.value.slice(5))];
      if (radio?.isConnected && radioOptions(widget).some(option => option.value === action.value)) {
        radio.click();
        results[action.id] = radio.checked;
      }
      continue;
    }
    if (!visible(node) || node.matches(':disabled')) continue;
    if (widget || (node.tagName === 'INPUT' && node.getAttribute('role') === 'combobox')) special.push({ control, action });
    else if (node.hasAttribute('readonly')) continue;
    else {
      regular.push({ node, action, old: node.value });
      setValue(node, action.value);
    }
  }
  if (regular.length) await nextPaint();
  for (const { node, action, old } of regular) {
    if (node.isConnected && node.value === action.value && errorState(node) && node.closest('.aui-form-item')) {
      node.focus({preventScroll:true});
      node.blur();
      await waitForChange(node.ownerDocument, () => !node.isConnected || node.value !== action.value || !errorState(node) || undefined);
    }
    results[action.id] = node.isConnected && currentValue(node) === action.value && !errorState(node);
    if (!results[action.id] && node.isConnected && (node.value === action.value || (expected !== undefined && !node.value))) setValue(node, old);
  }
  // A school, employer or start date can reset the dependent end date.
  const dependent = ({ action }: typeof special[number]) => Number(action.key === 'endDate' || action.key === 'awardDate');
  special.sort((a, b) => dependent(a) - dependent(b));
  for (const { control, action } of special) {
    if (expected === undefined) refreshDate(action,control);
    const { node, widget } = control;
    if (!unchanged(control, expected) || !visible(node) || node.matches(':disabled')) continue;
    if (widget?.kind==='year') {
      await revealControl(node);
      if (!unchanged(control,expected)) continue;
      let picked=await selectYear(node,action.value,waitForChange,nextPaint);
      // New rows can still be scrolling or rendering when their grid opens.
      // Never re-add a row or retry a replacement, ambiguous year or changed input.
      if (picked===false && expected===undefined && unchanged(control)) {
        await nextPaint();
        if (unchanged(control) && visible(node)) picked=await selectYear(node,action.value,waitForChange,nextPaint,true);
      }
      results[action.id]=picked===undefined ? await writeAuiDate(node,action.value,expected) : picked;
      continue;
    }
    results[action.id] = widget?.kind === 'aui-linked-select' ? expected === undefined && await writeLinked(control, action)
      : widget?.kind === 'menu-select' ? await writeMenuSelect(control, action, expected)
      : widget?.kind === 'aui-select' ? await writeAuiSelect(control, action, expected)
      : widget?.kind === 'aui-date' ? await writeAuiDate(node, action.value, expected) : expected === undefined && await writeCombo(node, action);
    await verifyRemount(action,control);
  }
  for (const action of actions) {
    const surface=cache.surfaces.get(action.id);
    if (!surface) continue;
    const {node,kind}=surface;
    const unchangedSurface=()=>node.isConnected && visible(node) && readSurface(surface)===(expected ?? '');
    if (!unchangedSurface()) continue;
    await revealControl(node);
    if (!unchangedSurface()) continue;
    const major=action.key==='department' && expected===undefined && cache.majors.get(action.id);
    if (major && major.node.isConnected && visible(major.node)) {
      const original=readSurface(major);
      if (original) protectedMajors.set(action.id,original);
    }
    results[action.id]=kind==='choice' ? await choose(surface,action,waitForChange,nextPaint)
      : expected===undefined && await setPeriod(surface,action.value,waitForChange,nextPaint);
  }
  // A delayed start-date watcher can clear the end date after the first read.
  // Retry only an empty, unchanged control, never a different value or replacement.
  await nextPaint();
  if (expected === undefined) {
    for (const {control, action} of special) {
      if (control.widget?.kind !== 'aui-date' || action.key !== 'endDate') continue;
      refreshDate(action,control);
      if (!unchanged(control)) continue;
      results[action.id] = await writeAuiDate(control.node, action.value);
    }
  }
  // Restore only the original page label, never a different archive value.
  // Stay in the same card, require an empty control and a unique menu option.
  for (const [id,original] of protectedMajors) {
    let major=cache.majors.get(id);
    if (!major?.node.isConnected) major=scanPage().cache.majors.get(id);
    if (major && readSurface(major)===original) continue;
    if (major && !readSurface(major) && !document.hidden && cache.surfaces.get(id)?.node.isConnected) {
      await revealControl(major.node);
      if (major.node.isConnected && !readSurface(major) && visible(major.node)) {
        const restored=await choose(major,{id:idFor(major.node),key:'major',value:original},waitForChange,nextPaint);
        if (restored===true && readSurface(major)===original && surfaceValid(major.node)) continue;
      }
    }
    results[id]='选择学院后专业发生变化，请在网页核对原专业「'+original+'」';
  }
  // A dependent selection or a controlled component may reset an earlier field on rerender.
  const verified: WriteResults = {};
  for (const action of actions) {
    const surface=cache.surfaces.get(action.id);
    if (surface) {
      const shown=readSurface(surface);
      const result=results[action.id];
      const retained=surface.kind==='period' ? sameDate(action.value,shown)
        : !!matchingOption([{label:shown,value:'@row:0'}],action.selectedRank || action.value,action.key);
      const note=action.selectedRank && rankNote(action.value,shown);
      verified[action.id]=typeof result==='string' ? result : result && retained && surfaceValid(surface.node) &&
        !(surface.kind==='period' && surface.node.tagName==='INPUT' && errorState(surface.node as HTMLInputElement))
        ? (note?{rankNote:note}:true) : surface.kind==='period'?'日期未确认，请检查 '+action.value:'未确认选中结果，请核对网页';
      continue;
    }
    const control = cache.nodes.get(action.id);
    if (!control) continue;
    await verifyRemount(action,control);
    const { node, widget } = control;
    const shown = currentValue(node, widget);
    let retained = shown === action.value;
    if (widget?.kind === 'aui-date' || widget?.kind==='year') retained ||= sameDate(action.value, shown);
    if (widget?.kind === 'aui-select' || widget?.kind === 'menu-select' || (!widget && node.getAttribute('role') === 'combobox')) {
      retained = !!matchingOption([{ label: shown, value: '@row:0' }], action.selectedRank || action.value, action.key);
    }
    if (widget?.kind === 'aui-linked-select') {
      const parts = linkedInputs(widget.root);
      retained = !!action.path && action.path.length === parts.length && action.path.every((part, i) =>
        matchingOption([{ label: parts[i].value, value: '@row:0' }], part, ['schoolCountry','schoolProvince','schoolCity'][i]));
    }
    const result = results[action.id];
    const note = action.selectedRank && rankNote(action.value, shown);
    verified[action.id] = typeof result === 'string' ? result :
      result && node.isConnected && retained && !errorState(node) ? (note ? { rankNote: note } : true) : failedWrite(control, action);
  }
  return verified;
}

// A delayed response must never cause a second click on the same empty slot.
const waitingForRow = new Map<Kind,number>();
async function appendRow(cache: ScanState, request: Extract<ContentRequest,{type:'append'}>) {
  const {kind,fields,buttonId} = request;
  const button = cache.buttons.get(kind);
  if (!button?.isConnected || button.ownerDocument.defaultView?.location.origin !== location.origin) return;
  const count = (list: ScannedField[]) => list.filter(f => f.kind === kind && profileFieldKey(kind,f.label) === entryTitleKeys[kind]).length;
  const before = count(fields);
  if (waitingForRow.get(kind) === before) return;
  const page = scanPage();
  if (!before && !page.scan.emptySections?.includes(kind)) return;
  const signature = (rows:ScannedField[]) => JSON.stringify(rows.map(f => [f.id,f.label,f.current,f.groupId,f.blocked,f.linked]));
  if (page.cache.buttons.get(kind) !== button || page.scan.adders?.[kind] !== buttonId ||
      signature(page.scan.fields.filter(f => f.kind === kind)) !== signature(fields)) return;
  const doc = button.ownerDocument;
  waitingForRow.set(kind,before);
  // The trigger was checked against an exact add label and is not a submitter.
  const original = new Set(doc.querySelectorAll('input,textarea,select'));
  button.click();
  const root = doc;
  await waitForChange(root, () => Array.from(root.querySelectorAll('input,textarea,select'))
    .some(el => !original.has(el) && visible(el) && !el.matches('[type=hidden],:disabled')) || undefined);
  await nextPaint();
  let next = scanPage();
  if (count(next.scan.fields) === before) {
    const changed = await waitForChange(doc, () => {
      const current = scanPage();
      return count(current.scan.fields) !== before ? current : undefined;
    });
    if (changed) { await nextPaint(); next = scanPage(); }
  }
  if (count(next.scan.fields) > before) waitingForRow.delete(kind);
  return next;
}

if (!state.resumeApplicationContent && typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  state.resumeApplicationContent = true;
  let cache: ScanState | undefined;
  chrome.runtime.onMessage.addListener((message: ContentRequest, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === 'scan') {
      const page = scanPage();
      cache = page.cache;
      sendResponse(page.scan);
    } else if (cache && cache.id === message.scanId && message.type === 'append') {
      void appendRow(cache,message).then(page => {
        if (!page || cache?.id !== message.scanId) { sendResponse(null); return; }
        cache = page.cache;
        sendResponse(page.scan);
      }, () => sendResponse(null));
      return true;
    } else if (cache && cache.id === message.scanId && message.type === 'inspectMenus') {
      const snapshot=cache;
      void (async()=>{
        const checks:Record<string,import('./interactive.ts').MenuCheck>={};
        for (const action of message.actions) {
          if (cache!==snapshot || document.hidden) break;
          const surface=snapshot.surfaces.get(action.id);
          if (!surface || !surface.node.isConnected || readSurface(surface)) continue;
          await revealControl(surface.node);
          if (!surface.node.isConnected || readSurface(surface)) continue;
          const result=surface.kind==='period' ? await inspectMonth(surface,action.value,waitForChange,nextPaint)
            : await choose(surface,action,waitForChange,nextPaint,true);
          checks[action.id]=result || {matched:false,detail:'控件不可用'};
        }
        return checks;
      })().then(sendResponse,()=>sendResponse({}));
      return true;
    } else if (cache && cache.id === message.scanId && message.type === 'apply') {
      void apply(cache, message.actions).then(sendResponse, () => sendResponse({}));
      return true;
    } else if (cache && cache.id === message.scanId && message.type === 'recheck') {
      const original = cache.nodes.get(message.id);
      const page = scanPage();
      const fresh = page.cache.nodes.get(message.id);
      const surface=cache.surfaces.get(message.id);
      const current=page.cache.surfaces.get(message.id);
      if (surface && current && surface.node===current.node && surface.kind===current.kind) {
        sendResponse(page.scan);
      } else if (!original || !fresh || original.node !== fresh.node || original.widget?.root !== fresh.widget?.root) {
        sendResponse(null);
      } else {
        cache.nodes.set(message.id, fresh);
        sendResponse(page.scan);
      }
    } else if (cache && cache.id === message.scanId && message.type === 'replace') {
      const control = cache.nodes.get(message.action.id);
      const surface=cache.surfaces.get(message.action.id);
      if (!message.expected?.trim() || !(surface ? readSurface(surface)===message.expected : control && unchanged(control, message.expected))) { sendResponse({}); return; }
      void apply(cache, [message.action], message.expected).then(sendResponse, () => sendResponse({}));
      return true;
    } else if (cache && cache.id === message.scanId && message.type === 'locate') {
      const target = (cache.nodes.get(message.id) || cache.surfaces.get(message.id))?.node;
      if (target?.isConnected) {
        target.scrollIntoView({ block: 'center' });
        target.focus({ preventScroll: true });
      }
      sendResponse(!!target?.isConnected);
    }
  });
}

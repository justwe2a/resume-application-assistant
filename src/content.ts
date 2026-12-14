import { kindOf, matchingOption, publishedScope, type FillAction, type Scan, type ScannedField, type WidgetKind } from './fill.ts';
import { isSupplement, type SupplementKind } from './profile.ts';

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type AuiWidget = { kind: WidgetKind; root: HTMLElement };
type FieldControl = { node: Control; widget?: AuiWidget };
type ScanState = { id: string; nodes: Map<string, FieldControl> };
type ContentRequest = { type: 'scan' } | { type: 'apply'; scanId: string; actions: FillAction[] } | { type: 'locate'; scanId: string; id: string };
const state = globalThis as typeof globalThis & { resumeApplicationContent?: true };

function visible(node: Element) {
  const view = node.ownerDocument.defaultView;
  const style = view?.getComputedStyle(node);
  return !!style && style.visibility === 'visible' && style.display !== 'none' && node.getClientRects().length > 0;
}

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
  const wrapper = node.closest('.ant-form-item,.el-form-item,.aui-form-item,[data-field]');
  const auiLabel = onlyText(wrapper?.querySelector(':scope > .aui-form-item__label'));
  const nearby = onlyText(wrapper?.querySelector('label,.ant-form-item-label,.el-form-item__label'));
  const before = node.previousElementSibling?.matches('label,[data-label],.form-label') ? onlyText(node.previousElementSibling) : '';
  const label = (widget && auiLabel) || node.getAttribute('aria-label') || linked || labelled || auiLabel || nearby || before || (node.getAttribute('placeholder') || '').replace(/^(?:请输入|请选择|请填写|enter\s+|select\s+)/i, '');
  const stripped = label.replace(/^[*＊\s]+|[：:*＊\s]+$/g, '').trim();
  return { label: stripped, marked: /[*＊]/.test(label) || wrapper?.classList.contains('is-required') || false };
}

function scopes(node: Control, label: string) {
  let parent: Element | null = node.parentElement;
  let context = '';
  let group: Element | undefined;
  const kind = kindOf(label);
  let supplement: { kind: SupplementKind; group: Element; context: string; blocked: boolean } | undefined;
  while (parent && !parent.matches('body,html')) {
    if (!group && parent.matches('fieldset,[data-record],[data-record-id],[role="group"],.education-item,.experience-item,.project-item,.publication-item,.paper-item,.skill-item,.module-container')) group = parent;
    const title = parent.getAttribute('data-section') || parent.getAttribute('aria-label')
      || onlyText(parent.querySelector(':scope > legend,:scope > h1,:scope > h2,:scope > h3,:scope > h4,:scope > header > h2,:scope > header > h3,:scope > [data-section-title],:scope > .section-title,:scope > .module-header .module-header-title,:scope > .step-header .step-header-title'));
    if (title && /(?:推荐人|紧急联系人|亲属|家庭成员|紧急联系|reference|emergency|登录|注册|sign in|sign up|正式工作经历)/i.test(title)) return { kind, group: group || parent, context: title, blocked: true };
    const section = kindOf(title);
    if (isSupplement(section) && !supplement) supplement = { kind: section, group: group || parent, context: title, blocked: false };
    if (supplement?.kind === 'publication' && publishedScope.test(title)) supplement.context = title;
    if (section && !isSupplement(section) && !supplement) return { kind: section, group: group || parent, context: title, blocked: false };
    if (!context && title) context = title;
    parent = parent.parentElement;
  }
  return supplement || { kind, group: group || node.form || node.ownerDocument.body, context, blocked: false };
}

function isSelect(node: Control): node is HTMLSelectElement { return node.tagName === 'SELECT'; }

function auiWidget(node: Control): AuiWidget | 'skip' | undefined {
  const item = node.closest<HTMLElement>('.aui-form-item');
  if (!item) return;
  const select = node.closest<HTMLElement>('.aui-select');
  if (select) {
    if (select.querySelector('input.aui-input__inner') !== node) return 'skip';
    const widgets = Array.from(item.querySelectorAll<HTMLElement>('.aui-select')).filter(visible);
    if (widgets.length > 1) return widgets[0] === select ? { kind: 'aui-linked-select', root: item } : 'skip';
    return { kind: 'aui-select', root: select };
  }
  const radio = node.closest<HTMLElement>('.aui-radio-group');
  if (radio) return radio.querySelector('input[type="radio"]') === node ? { kind: 'aui-radio', root: radio } : 'skip';
  const date = node.closest<HTMLElement>('.picker');
  if (date && date.querySelector('.aui-popover-wrapper input') === node) return { kind: 'aui-date', root: date };
}

function currentValue(node: Control, widget?: AuiWidget): string {
  if (widget?.kind === 'aui-linked-select') {
    const values = Array.from(widget.root.querySelectorAll<HTMLInputElement>('.aui-select input.aui-input__inner')).filter(visible).map(input => input.value.trim());
    return values.length && values.every(Boolean) ? values.join(' / ') : '';
  }
  if (widget?.kind === 'aui-radio') return widget.root.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value || '';
  if (isSelect(node)) {
    const option = node.selectedOptions[0];
    return option && !option.disabled && !/^(请选择|请选择一项|选择一项|select|please select|select an option)[.… ]*$/i.test(option.text.trim()) ? option.value : '';
  }
  if (node.type === 'checkbox' || node.type === 'radio') return (node as HTMLInputElement).checked ? node.value : '';
  return node.value;
}

export function scanPage(): { scan: Scan; cache: ScanState } {
  const ids = new Map<Element, string>();
  const nodes = new Map<string, FieldControl>();
  const fields: ScannedField[] = [];
  let skippedFrames = 0;
  const idFor = (element: Element) => {
    if (!ids.has(element)) ids.set(element, String(ids.size + 1));
    return ids.get(element)!;
  };
  function visit(root: Document | ShadowRoot) {
    for (const node of root.querySelectorAll<Control>('input,textarea,select')) {
      if (!visible(node) || node.matches(':disabled') || node.closest('[inert],[aria-hidden="true"],.aui-select-dropdown') || ['button', 'hidden', 'submit', 'reset', 'image'].includes(node.type)) continue;
      const widget = auiWidget(node);
      if (widget === 'skip' || (node.hasAttribute('readonly') && widget?.kind !== 'aui-select' && widget?.kind !== 'aui-linked-select')) continue;
      const id = idFor(node);
      const { label, marked } = labelOf(node, widget);
      const { kind, group, context, blocked } = scopes(node, label);
      const form = node.form || node.ownerDocument.body;
      const passwordForm = !!node.form?.querySelector('input[type="password"],input[autocomplete="one-time-code"]');
      const options = isSelect(node) ? Array.from(node.options).filter(item => !item.disabled && !item.closest('optgroup[disabled]') && !item.hidden).map(option => ({ label: option.text, value: option.value })) : undefined;
      const type = node.getAttribute('role') === 'combobox' && node.tagName === 'INPUT' ? 'combobox' : node.type;
      fields.push({ id, label, name: node.name, autocomplete: node.getAttribute('autocomplete') || '', type, context, kind, widget: widget?.kind,
        formId: idFor(form), groupId: idFor(group), current: currentValue(node, widget),
        required: node.required || node.getAttribute('aria-required') === 'true' || marked,
        blocked: blocked || passwordForm || (isSelect(node) && node.multiple) || widget?.kind === 'aui-linked-select' || widget?.kind === 'aui-radio', options,
        maxLength: isSelect(node) ? -1 : node.maxLength });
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
  const id = crypto.randomUUID();
  const hint = `${document.title} ${location.hostname} ${location.pathname} ${location.hash.slice(0, 200)} ${onlyText(document.querySelector('h1'))}`;
  const pageHint = /(?:简历|招聘|应聘|候选人|网申|求职|投递|resume|career|recruit|job|candidate|application|apply)/i.test(hint);
  return { scan: { scanId: id, fields, pageHint, skippedFrames }, cache: { id, nodes } };
}

function setValue(node: Control, value: string) {
  const view = node.ownerDocument.defaultView!;
  const prototype = node.tagName === 'INPUT' ? view.HTMLInputElement.prototype : isSelect(node) ? view.HTMLSelectElement.prototype : view.HTMLTextAreaElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  setter?.call(node, value);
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

function comboOption(node: Control, value: string): HTMLElement | undefined {
  const root = node.getRootNode() as Document | ShadowRoot;
  const owner = node.getAttribute('aria-controls') || node.getAttribute('aria-owns') || '';
  const list = root.getElementById(owner);
  if (!list || !visible(list)) return undefined;
  const entries = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]')).filter(item => visible(item) && item.getAttribute('aria-disabled') !== 'true');
  const options = entries.map((entry, index) => ({ label: onlyText(entry), value: String(index) }));
  const selected = matchingOption(options, value);
  return selected ? entries[Number(selected.value)] : undefined;
}

async function writeCombo(node: Control, value: string) {
  const old = node.value;
  node.focus({ preventScroll: true });
  setValue(node, value);
  const option = comboOption(node, value) || await new Promise<HTMLElement | undefined>(resolve => {
    const timeout = window.setTimeout(() => { observer.disconnect(); resolve(undefined); }, 700);
    const observer = new MutationObserver(() => {
      const match = comboOption(node, value);
      if (match) { clearTimeout(timeout); observer.disconnect(); resolve(match); }
    });
    observer.observe(node.getRootNode(), { subtree: true, childList: true, attributes: true, characterData: true });
  });
  if (!option || !node.isConnected) {
    if (node.isConnected && node.value === value) setValue(node, old);
    return false;
  }
  option.click();
  await nextPaint();
  return node.isConnected && node.value.trim() === value.trim() && node.validity.valid;
}

function waitForChange<T>(root: Node, read: () => T | undefined): Promise<T | undefined> {
  const first = read();
  if (first) return Promise.resolve(first);
  return new Promise(resolve => {
    const timeout = window.setTimeout(() => { observer.disconnect(); resolve(undefined); }, 700);
    const observer = new MutationObserver(() => {
      const result = read();
      if (result) { clearTimeout(timeout); observer.disconnect(); resolve(result); }
    });
    observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}

async function writeAuiSelect(control: FieldControl, { value, key }: FillAction) {
  const node = control.node;
  const widget = control.widget!.root;
  const doc = node.ownerDocument;
  const visibleMenus = () => Array.from(doc.querySelectorAll<HTMLElement>('.aui-select-dropdown')).filter(visible);
  const before = new Set(visibleMenus());
  // Prefer the dropdown button so the control runs its normal focus and open handlers.
  const opener = widget.querySelector<HTMLElement>('.aui-input__suffix') || node;
  opener.click();
  const menu = await waitForChange(doc, () => {
    const menus = visibleMenus();
    const related = (widget.getAttribute('aria-controls') || widget.getAttribute('aria-describedby') || '').split(/\s+/)
      .map(id => doc.getElementById(id)).find(el => menus.some(candidate => candidate === el));
    const opened = menus.filter(candidate => !before.has(candidate));
    return (related as HTMLElement | undefined) || (opened.length === 1 ? opened[0] : undefined);
  });
  if (!menu) { if (widget.querySelector('.aui-select__caret.is-reverse')) opener.click(); return false; }

  function findOption() {
    const rows = menu!.querySelectorAll<HTMLElement>('.aui-select-dropdown__item');
    const options = Array.from(rows.length ? rows : menu!.querySelectorAll<HTMLElement>('[role="option"]'))
      .filter(item => visible(item) && !item.matches('.disabled,.is-disabled,[aria-disabled="true"]'));
    const list = options.map((option, index) => ({ label: onlyText(option.querySelector('.aui-select-dropdown__item-label') || option), value: String(index) }));
    const matched = matchingOption(list, value, key);
    return matched ? { node: options[Number(matched.value)], label: matched.label } : undefined;
  }
  const input = widget.querySelector<HTMLInputElement>('input.aui-input__inner:not([readonly])');
  let option = findOption();
  if (!option && input) {
    setValue(input, value);
    option = await waitForChange(menu, findOption);
  } else if (!option) option = await waitForChange(menu, findOption);
  if (!option || !option.node.isConnected || !visible(menu)) {
    if (input?.isConnected && input.value === value) setValue(input, '');
    if (visible(menu)) opener.click();
    return false;
  }
  option.node.click();
  await nextPaint();
  const display = widget.querySelector<HTMLInputElement>('input.aui-input__inner');
  return !!display && display.value.trim() === option.label.trim() && display.validity.valid && !widget.querySelector('.aui-select__caret.is-reverse');
}

async function writeAuiDate(node: Control, value: string) {
  const old = node.value;
  node.focus({ preventScroll: true });
  setValue(node, value);
  node.blur();
  await nextPaint();
  const actual = node.value.trim().replace(/[./]/g, '-');
  const valid = node.isConnected && actual === value && node.validity.valid
    && !node.closest('.aui-form-item')?.classList.contains('is-error');
  if (!valid && node.isConnected && node.value === value) setValue(node, old);
  return valid;
}

async function apply(cache: ScanState, actions: FillAction[]) {
  const results: Record<string, boolean> = {};
  const regular: { node: Control; action: FillAction; old: string }[] = [];
  const special: { control: FieldControl; action: FillAction }[] = [];
  for (const action of actions) {
    const control = cache.nodes.get(action.id);
    if (!control) continue;
    const { node, widget } = control;
    if (!node.isConnected || currentValue(node, widget).trim() || !visible(node) || node.matches(':disabled')) continue;
    if (widget?.kind === 'aui-select' || widget?.kind === 'aui-date' || (node.tagName === 'INPUT' && node.getAttribute('role') === 'combobox')) special.push({ control, action });
    else if (node.hasAttribute('readonly') || widget) continue;
    else {
      regular.push({ node, action, old: node.value });
      setValue(node, action.value);
    }
  }
  if (regular.length) await nextPaint();
  for (const { node, action, old } of regular) {
    results[action.id] = node.isConnected && currentValue(node) === action.value && node.validity.valid;
    if (!results[action.id] && node.isConnected && node.value === action.value) setValue(node, old);
  }
  for (const { control, action } of special) {
    const { node, widget } = control;
    if (!node.isConnected || currentValue(node, widget).trim() || !visible(node) || node.matches(':disabled')) continue;
    results[action.id] = widget?.kind === 'aui-select' ? await writeAuiSelect(control, action)
      : widget?.kind === 'aui-date' ? await writeAuiDate(node, action.value) : await writeCombo(node, action.value);
  }
  return results;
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
    } else if (cache && cache.id === message.scanId && message.type === 'apply') {
      void apply(cache, message.actions).then(sendResponse, () => sendResponse({}));
      return true;
    } else if (cache && cache.id === message.scanId && message.type === 'locate') {
      const target = cache.nodes.get(message.id)?.node;
      if (target?.isConnected) {
        target.scrollIntoView({ block: 'center' });
        target.focus({ preventScroll: true });
      }
      sendResponse(!!target?.isConnected);
    }
  });
}

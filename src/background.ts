import { asObject, cleanProfile, emptyArchive, entryTitleKeys, kindLabels, titleOf, type Archive, type Kind } from './profile.ts';
import { makeFillPlan, matchingOption, profileFieldKey, type Scan } from './fill.ts';
import type { AddTarget, FillReport, FieldRequest, Request, WriteResults } from './messages.ts';
import { repairProjectSections } from './repair.ts';
import type { SupplementSelection } from './supplements.ts';

const archiveKey = 'resumeArchive';
const repairKey = 'resumeArchiveBeforeRepair';
const storageReady = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
let saveQueue: Promise<unknown> = Promise.resolve();
const fillingTabs = new Set<number>();

chrome.action.onClicked.addListener(tab => {
  if (tab.id !== undefined) void chrome.sidePanel.open({ tabId: tab.id }).catch(() => chrome.runtime.openOptionsPage());
});

async function loadArchive() {
  await storageReady;
  const data = await chrome.storage.local.get([archiveKey, repairKey]);
  const archive = asObject(data[archiveKey]);
  const current = archive.profile ? { revision: Number(archive.revision) || 0, profile: cleanProfile(archive.profile) } : emptyArchive;
  const backup = asObject(data[repairKey]);
  const undo = backup.repairRevision === current.revision && backup.profile ? cleanProfile(backup.profile) : undefined;
  return { current, undo };
}

async function readArchive(): Promise<Archive> {
  const { current, undo } = await loadArchive();
  return undo ? { ...current, canUndoRepair: true } : current;
}

type ArchiveMutation = Extract<Request, { revision: number }>;

function saveArchive(message: ArchiveMutation): Promise<Archive> {
  const save = saveQueue.then(async () => {
    const { current, undo } = await loadArchive();
    if (current.revision !== message.revision) throw new Error('档案已在其他页面更新。请重新载入后查看最新内容。');
    const revision = current.revision + 1;
    if (message.type === 'repair') {
      const repair = repairProjectSections(current.profile);
      if (!repair.repairs.length) return current;
      const next = { revision, profile: repair.profile };
      await chrome.storage.local.set({ [archiveKey]: next, [repairKey]: { repairRevision: revision, profile: current.profile } });
      return { ...next, canUndoRepair: true };
    }
    if (message.type === 'undoRepair' && !undo) throw new Error('这次拆分之后档案已有其他变更，请从当前档案继续编辑。');
    const next = { revision, profile: message.type === 'save' ? cleanProfile(message.profile) : undo! };
    await chrome.storage.local.set({ [archiveKey]: next, [repairKey]: null });
    return next;
  });
  saveQueue = save.catch(() => {});
  return save;
}

async function fill(tabId: number, selection?: SupplementSelection, mode:boolean|'menus' = false, firstDay = false, addOnly?: AddTarget, existingRowsOnly=false): Promise<FillReport> {
  const preview=!!mode;
  if (fillingTabs.has(tabId)) throw new Error('这张表单正在填写。');
  fillingTabs.add(tabId);
  const time = performance.now();
  try {
    const [tab, archive] = await Promise.all([chrome.tabs.get(tabId), readArchive()]);
    if (!tab.active) throw new Error('请先切换到要填写的标签页。');
    if (!preview && !archive.profile.entries.length && !Object.keys(archive.profile.personal).length) throw new Error('请先在求职档案里保存个人资料。');
    if (tab.url && !/^https?:\/\//i.test(tab.url)) throw new Error('请打开企业的网申页面后再填写。');
    let documentId: string;
    try {
      const [injection] = await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
      documentId = injection.documentId;
    } catch {
      throw new Error('助手未能读取当前标签页。切换网站后，请在网申页点一次浏览器工具栏的「网申简历助手」图标，再点「检查本页」。');
    }
    const scanForm = () => chrome.tabs.sendMessage<unknown, Scan>(tabId, { type: 'scan' }, { documentId });
    let scan = await scanForm();
    if (!scan?.scanId) throw new Error('表单已变化，请重新填写本页。');
    if (scan.origin && tab.url && new URL(tab.url).origin !== scan.origin) throw new Error('网页地址已变化，请重新检查。');
    const skipped = new Set<Kind>();
    const unverified = new Set<string>();
    const buildPlan = (page: Scan) => {
      const fields = skipped.size ? page.fields.map(f=>unverified.has(f.id) || f.kind && skipped.has(f.kind) ? {...f,blocked:true} : f) : page.fields;
      const result=makeFillPlan({...page,fields}, archive.profile, new Date(), selection, firstDay);
      if (skipped.size) result.additions=result.additions.filter(a=>!skipped.has(a.kind));
      return result;
    };
    let plan = buildPlan(scan);
    if (mode==='menus') {
      const targets=new Map(scan.fields.filter(f=>!f.blocked && (
        (f.widget==='period' && f.kind && ['education','internship','project'].includes(f.kind) &&
          ['startDate','endDate'].includes(profileFieldKey(f.kind,f.label) || '')) ||
        (f.widget==='choice' && (!f.kind || ['education','language'].includes(f.kind)) &&
        ['idType','level','department','studyMode','labLevel','language','proficiency'].includes(profileFieldKey(f.kind || 'personal',f.label) || ''))))
        .map(f=>[f.id,f]));
      const actions=plan.actions.filter(a=>targets.has(a.id) && !targets.get(a.id)?.current);
      const checks=await chrome.tabs.sendMessage<unknown,Record<string,import('./interactive.ts').MenuCheck>>(tabId,
        {type:'inspectMenus',scanId:scan.scanId,actions},{documentId});
      const items=plan.items.filter(item=>targets.has(item.id)).map(item=>{
        if (!actions.some(a=>a.id===item.id)) return item;
        const check=checks?.[item.id];
        return {...item,detail:check?.detail || '控件已变化，未检查',status:check?.matched?'ready' as const:'pending' as const};
      });
      return {preview:true,items,documentId,scanId:scan.scanId,archiveRevision:archive.revision,tabId,skippedFrames:scan.skippedFrames,
        elapsed:Math.round(performance.now()-time),remainingSupplements:[],remainingAwards:[],additions:[],
        notice:items.length?'已检查下拉框和起止月份。只展开空白项，未选择或填写。':'未发现可检查的下拉框或起止月份。'};
    }
    const origin = scan.origin;
    const added: string[] = [];
    let targetIds: Set<string> | undefined;
    const stillCurrent = async () => {
      if (scan.origin !== origin || !(await chrome.tabs.get(tabId)).active || (await readArchive()).revision !== archive.revision)
        throw new Error('页面或档案已经变化，已停止添加。请重新检查。');
    };
    if (addOnly && (preview || addOnly.documentId !== documentId || addOnly.archiveRevision !== archive.revision ||
        !plan.additions.some(a => a.kind === addOnly.kind && a.entryId === addOnly.entryId)))
      throw new Error('待添加的记录或页面已经变化，请重新检查。');
    // Bound the work by the initial number of missing records. Re-plan after
    // each new row; a reused slot or a changed button must not cause more clicks.
    const requests = preview || existingRowsOnly ? [] : plan.additions.filter(a => !addOnly || a.kind === addOnly.kind);
    for (const request of requests) {
      const {kind} = request;
      for (let i=0; i < (addOnly ? 1 : request.count); i++) {
        const next = plan.additions.find(a => a.kind === kind);
        const buttonId = scan.adders?.[kind];
        if (!buttonId || !next) break;
        const previous = plan.rowSets.get(kind)!;
        const fields = scan.fields.filter(f => f.kind === kind);
        await stillCurrent();
        const fresh = await chrome.tabs.sendMessage<unknown,Scan>(tabId,
          {type:'append',kind,buttonId,fields,scanId:scan.scanId},{documentId});
        if (!fresh?.scanId || fresh.origin !== origin) throw new Error(kindLabels[kind] + '的添加入口或页面已变化，请重新检查。');
        const before = scan;
        scan = fresh;
        plan = buildPlan(scan);
        const rows = plan.rowSets.get(kind)!;
        const row = rows.find(r => r.entryId === next.entryId);
        const preserved = previous.every(old => {
          const current = rows.find(r => r.entryId === old.entryId);
          return current && old.fields.every(f => !f.current || current.fields.some(g => g.label === f.label && g.current === f.current));
        });
        const ids = new Set(row?.fields.map(f => f.id));
        const identified = rows.length===previous.length+1 && row && !row.fields.some(f=>f.current.trim()) &&
          plan.actions.some(a=>ids.has(a.id) && plan.items.some(item=>item.id===a.id &&
            item.edit?.entryId===next.entryId && item.edit?.key===entryTitleKeys[kind]));
        const originals = new Map(before.fields.map(f=>[f.id,f]));
        const currentFields = new Map(scan.fields.map(f=>[f.id,f]));
        const changed = before.fields.some(f=>f.kind!==kind && f.current && currentFields.get(f.id)?.current!==f.current);
        if (!preserved || changed || !identified && (addOnly || previous.length))
          throw new Error('已点击添加' + kindLabels[kind] + '，未确认唯一新增空行或原记录有变化，已停止。请检查网页。');
        if (!identified) {
          // One unsupported empty section must not cancel unrelated matches.
          // Quarantine all new fields, including any without a known kind.
          for (const f of scan.fields) if (!originals.has(f.id)) unverified.add(f.id);
          skipped.add(kind);
          plan = buildPlan(scan);
          break;
        }
        if (addOnly) targetIds = ids;
        added.push(next.title);
      }
    }
    if (requests.length) await stillCurrent();
    if (addOnly && !targetIds) throw new Error('未找到可安全添加的记录，请重新检查。');
    const results: WriteResults = {};
    // Selecting an issuer may lock the language, clear a certificate or insert
    // controls. Never apply actions from the old scan after that selection.
    const issuer = plan.actions.find(action => action.key === 'idCountry');
    if (!preview && !addOnly && issuer) {
      const initial = scan;
      const first: WriteResults = await chrome.tabs.sendMessage(tabId, { type: 'apply', scanId: scan.scanId, actions: [issuer] }, { documentId });
      scan = await scanForm();
      if (!scan?.scanId || scan.origin !== initial.origin || !(await chrome.tabs.get(tabId)).active ||
          (await readArchive()).revision !== archive.revision) throw new Error('签发地区选择后页面或档案已变化，请重新检查。');
      plan = buildPlan(scan);
      const regions = scan.fields.filter(field => !field.kind && (field.id === issuer.id || profileFieldKey('personal', field.label) === 'idCountry'));
      if (regions.length !== 1) throw new Error('签发地区选择后页面结构已变化，请重新检查。');
      const region = regions[0];
      const retained = matchingOption([{label: region.current, value:'@row:0'}], issuer.value, 'idCountry');
      results[region.id] = first[issuer.id] === true && retained ? true :
        typeof first[issuer.id] === 'string' ? first[issuer.id] : '请核对网页的签发地区及联动字段';
      plan.actions = plan.actions.filter(action => action.id !== region.id);
      // A cleared manual answer must not be replaced with a different archive value.
      const originalFields = new Map(initial.fields.map(field => [field.id,field]));
      for (const action of plan.actions) {
        const field = scan.fields.find(f => f.id === action.id)!;
        const previous = originalFields.get(field.id);
        if (!previous) {
          if (initial.fields.some(f => f.kind === field.kind && f.label === field.label && f.current))
            results[action.id] = '网页重建了已有字段，请核对后填写';
          continue;
        }
        if (!previous.current) continue;
        const oldLabel = previous.options?.find(o => o.value === previous.current)?.label || previous.current;
        const newLabel = field.options?.find(o => o.value === action.value)?.label || action.value;
        if (previous.label !== field.label || previous.kind !== field.kind || !matchingOption([{label:oldLabel, value:'@row:0'}], newLabel, action.key)) {
          results[action.id] = '签发地区联动清空了原有内容，请核对后填写';
        }
      }
      if (plan.afterIdType && originalFields.get(plan.afterIdType.numberId)?.current) plan.afterIdType = undefined;
    }
    const remaining = plan.actions.filter(action => !results[action.id] && (!targetIds || targetIds.has(action.id)));
    if (!preview && remaining.length) Object.assign(results, await chrome.tabs.sendMessage(tabId, { type: 'apply', scanId: scan.scanId, actions: remaining }, { documentId }));
    const tried = new Set(plan.actions.map(action => action.id));
    for (const id of Object.keys(results)) tried.add(id);
    // Only a full fill can continue to a dependent identity field. Never send a
    // number based on an intended selection or when the original input changed.
    if (!preview && !addOnly && plan.afterIdType) {
      const { typeId, numberId } = plan.afterIdType;
      tried.add(numberId);
      results[numberId] = '网页未确认居民身份证类型，号码未填写';
      if (results[typeId] === true) {
        const fresh = await chrome.tabs.sendMessage<unknown, Scan>(tabId,
          { type: 'recheck', scanId: scan.scanId, id: numberId }, { documentId }).catch(() => undefined);
        if (fresh?.scanId && fresh.origin === scan.origin && (await chrome.tabs.get(tabId)).active &&
            (await readArchive()).revision === archive.revision) {
          const next = buildPlan(fresh);
          const action = next.actions.find(candidate => candidate.id === numberId);
          const type = fresh.fields.find(field => field.id === typeId);
          const number = fresh.fields.find(field => field.id === numberId);
          const label = type?.options?.find(option => option.value === type.current)?.label || type?.current;
          if (action && type && number && type.formId === number.formId && label
              && matchingOption([{label, value:'@row:0'}], '居民身份证', 'idType')
              && next.items.some(row => row.id === numberId && row.edit?.key === 'idNumber')
              && next.items.some(row => row.id === typeId && row.status === 'existing')) {
            const verified = await chrome.tabs.sendMessage(tabId, { type: 'apply', scanId: scan.scanId, actions: [action] }, { documentId });
            results[numberId] = verified?.[numberId] === true ? true : '网页未保留证件号码，请检查';
          }
        }
      }
    }
    // Some forms only mount graduation after the school/level is selected.
    // Re-plan once for those rows only. Never replay unrelated actions.
    if (!preview && !addOnly) {
      const anchors = plan.items.filter(({id, edit}) => results[id] === true && edit?.kind === 'education'
        && edit.entryId && (edit.key === 'school' || edit.key === 'level')).map(item => ({
          id: item.id, entry: item.edit!.entryId, field: scan.fields.find(f => f.id === item.id)!
        })).filter(({field}) => !scan.fields.some(f => f.formId === field.formId && f.groupId === field.groupId
          && profileFieldKey('education', f.label) === 'endDate'));
      if (anchors.length) {
        const before = scan;
        scan = await scanForm();
        if (!scan?.scanId || scan.origin !== before.origin) throw new Error('教育信息页面已变化，请重新检查。');
        await stillCurrent();
        const next = buildPlan(scan);
        const dates = next.items.filter(item => {
          if (item.edit?.kind !== 'education' || item.edit.key !== 'endDate' || before.fields.some(f => f.id === item.id)) return false;
          const field = scan.fields.find(f => f.id === item.id);
          return field && !field.current && anchors.some(anchor => anchor.entry === item.edit!.entryId
            && anchor.field.formId === field.formId && anchor.field.groupId === field.groupId
            && scan.fields.some(f => f.id === anchor.id && f.current && f.groupId === field.groupId && f.formId === field.formId)
            && next.items.some(row => row.id === anchor.id && row.status === 'existing'));
        });
        plan.items.push(...dates);
        const actions = next.actions.filter(action => dates.some(item => item.id === action.id));
        if (actions.length) {
          for (const action of actions) tried.add(action.id);
          Object.assign(results, await chrome.tabs.sendMessage(tabId, { type: 'apply', scanId: scan.scanId, actions }, {documentId}));
        }
      }
    }
    const items = plan.items.map(item => {
      if (!tried.has(item.id)) return item;
      if (targetIds && !targetIds.has(item.id)) return { ...item, detail: '本次仅填写新增记录，此项未改动' };
      if (preview) return { ...item, status: 'ready' as const, detail: item.preview || '已匹配档案，尚未写入' };
      const result = results?.[item.id];
      if (!result) return { ...item, detail: '网页已变化，请重新检查' };
      if (typeof result === 'string') return { ...item, status: 'pending' as const, detail: result };
      const rankNote = result === true ? item.rankNote : result.rankNote;
      return { ...item, status: 'filled' as const, rankNote, detail: rankNote || (item.reviewDate ? '已回读，按当月 1 日补齐，请核对' : '已回读确认') };
    });
    const covered = new Set(items.flatMap(item => item.status === 'pending' ? [] : plan.coverage.get(item.id) || []));
    const remainingSupplements = plan.supplements.filter(entry => !covered.has(entry.id)).map(titleOf);
    const notice = skipped.size ? '未能确认新增的' + [...skipped].map(k=>kindLabels[k]).join('、') + '栏，请手动核对。其他已匹配项继续填写。'
      : targetIds ? '已添加「' + added[0] + '」，已回读 ' +
      items.filter(row => targetIds.has(row.id) && row.status === 'filled').length + ' / ' + targetIds.size + ' 项。'
      : added.length ? '已添加 ' + added.length + ' 条记录，请核对填写结果。'
      : plan.actions.length || plan.additions.length ? undefined
      : scan.hasEdit ? '页面上有「编辑」或「修改」入口。若要填写的部分仍在展示简历，请先展开该部分的编辑框，再点「检查本页」。'
      : items.length || scan.skippedFrames ? undefined
      : scan.fields.length ? '检测到表单控件，但未能确认可填的网申字段。请检查是否已进入简历编辑区。'
      : '未检测到可编辑的输入框。请确认页面已加载，并打开要填写的简历区块。';
    return { preview, items, documentId, scanId: scan.scanId, archiveRevision: archive.revision, tabId, skippedFrames: scan.skippedFrames, elapsed: Math.round(performance.now() - time), remainingSupplements, remainingAwards: plan.remainingAwards, additions:plan.additions, notice };
  } finally {
    fillingTabs.delete(tabId);
  }
}

async function writeField(request: FieldRequest) {
  const { tabId, documentId, scanId, id } = request;
  if (fillingTabs.has(tabId)) throw new Error('这张表单正在填写。');
  fillingTabs.add(tabId);
  const stale = '网页或档案已变化，请重新检查本页后再操作。';
  try {
    const [tab, archive] = await Promise.all([chrome.tabs.get(tabId), readArchive()]);
    if (!tab.active || archive.revision !== request.archiveRevision) throw new Error(stale);
    const scan = await chrome.tabs.sendMessage<unknown, Scan>(tabId, { type: 'recheck', scanId, id }, { documentId }).catch(() => undefined);
    if (!scan?.scanId || (tab.url && new URL(tab.url).origin !== scan.origin)) throw new Error(stale);
    // Recompute the record and formatted value locally. The panel cannot supply a write action.
    const plan = makeFillPlan(scan, archive.profile, new Date(), request.selection, request.firstDay);
    const item = plan.items.find(row => row.id === id);
    if (!item || item.label !== request.label) throw new Error(stale);
    const expected = scan.fields.find(field => field.id === id)?.current;
    let command;
    if (request.type === 'fillOne') {
      const action = plan.actions.find(candidate => candidate.id === id);
      if (!action || expected?.trim() || item.preview !== request.preview || item.edit?.key !== request.edit?.key ||
        item.edit?.kind !== request.edit?.kind || item.edit?.entryId !== request.edit?.entryId) throw new Error(stale);
      command = { type: 'apply', scanId, actions: [action] };
    } else {
      const { comparison } = request;
      const current = item.comparison;
      const action = plan.replacements.get(id);
      if (!expected?.trim() || !action || !current?.target ||
        current.web !== comparison.web || current.archive !== comparison.archive ||
        current.source !== comparison.source || current.target !== comparison.target) throw new Error(stale);
      command = { type: 'replace', scanId, action, expected };
    }
    const result = await chrome.tabs.sendMessage(tabId, command, { documentId }).catch(() => undefined);
    if (result?.[id] !== true && !result?.[id]?.rankNote) throw new Error(result?.[id] || stale);
    return true;
  } finally {
    fillingTabs.delete(tabId);
  }
}

chrome.runtime.onMessage.addListener((message: Request, sender, reply) => {
  if (sender.id !== chrome.runtime.id || ![chrome.runtime.getURL('archive.html'), chrome.runtime.getURL('panel.html')].some(url => sender.url?.split(/[?#]/)[0] === url)) return;
  if (!message || !['archive', 'save', 'repair', 'undoRepair', 'fill', 'fillOne', 'replace', 'locate'].includes(message.type)) return;
  const tasks = async () => {
    switch (message.type) {
      case 'archive': return readArchive();
      case 'repair':
      case 'undoRepair':
      case 'save': return saveArchive(message);
      case 'fill': return fill(message.tabId, message.selection, message.preview, message.firstDay, message.addOnly, message.existingRowsOnly);
      case 'fillOne':
      case 'replace': return writeField(message);
      case 'locate': return chrome.tabs.sendMessage(message.tabId, { type: 'locate', scanId: message.scanId, id: message.id }, { documentId: message.documentId });
    }
  };
  void tasks().then(value => reply({ ok: true, value }), error => reply({ ok: false, error: error.message || '操作失败。' }));
  return true;
});

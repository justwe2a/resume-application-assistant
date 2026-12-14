import { asObject, cleanProfile, emptyArchive, titleOf, type Archive } from './profile.ts';
import { makeFillPlan, type Scan } from './fill.ts';
import type { FillReport, Request } from './messages.ts';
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

async function fill(tabId: number, selection?: SupplementSelection): Promise<FillReport> {
  if (fillingTabs.has(tabId)) throw new Error('这张表单正在填写。');
  fillingTabs.add(tabId);
  const time = performance.now();
  try {
    const [tab, archive] = await Promise.all([chrome.tabs.get(tabId), readArchive()]);
    if (!tab.active) throw new Error('请先切换到要填写的标签页。');
    if (!archive.profile.entries.length && !Object.keys(archive.profile.personal).length) throw new Error('请先在求职档案里保存个人资料。');
    if (tab.url && !/^https?:\/\//i.test(tab.url)) throw new Error('请打开企业的网申页面后再填写。');
    let documentId: string;
    try {
      const [injection] = await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
      documentId = injection.documentId;
    } catch {
      throw new Error('无法访问该页面。请在网申标签页点击浏览器工具栏里的扩展图标，再试一次。');
    }
    const scan = await chrome.tabs.sendMessage<unknown, Scan>(tabId, { type: 'scan' }, { documentId });
    if (!scan?.scanId) throw new Error('表单已变化，请重新填写本页。');
    const plan = makeFillPlan(scan, archive.profile, new Date(), selection);
    const results: Record<string, boolean> = plan.actions.length ? await chrome.tabs.sendMessage(tabId, { type: 'apply', scanId: scan.scanId, actions: plan.actions }, { documentId }) : {};
    const tried = new Set(plan.actions.map(action => action.id));
    const items = plan.items.map(item => tried.has(item.id)
      ? results?.[item.id] ? { ...item, status: 'filled' as const, detail: '已验证' } : { ...item, detail: '网页没有保留写入值，请手动填写' }
      : item);
    const covered = new Set(items.flatMap(item => item.status === 'pending' ? [] : plan.coverage.get(item.id) || []));
    const remainingSupplements = plan.supplements.filter(entry => !covered.has(entry.id)).map(titleOf);
    return { items, documentId, scanId: scan.scanId, tabId, skippedFrames: scan.skippedFrames, elapsed: Math.round(performance.now() - time), remainingSupplements };
  } finally {
    fillingTabs.delete(tabId);
  }
}

chrome.runtime.onMessage.addListener((message: Request, sender, reply) => {
  if (sender.id !== chrome.runtime.id || ![chrome.runtime.getURL('archive.html'), chrome.runtime.getURL('panel.html')].some(url => sender.url?.split(/[?#]/)[0] === url)) return;
  if (!message || !['archive', 'save', 'repair', 'undoRepair', 'fill', 'locate'].includes(message.type)) return;
  const tasks = async () => {
    switch (message.type) {
      case 'archive': return readArchive();
      case 'repair':
      case 'undoRepair':
      case 'save': return saveArchive(message);
      case 'fill': return fill(message.tabId, message.selection);
      case 'locate': return chrome.tabs.sendMessage(message.tabId, { type: 'locate', scanId: message.scanId, id: message.id }, { documentId: message.documentId });
    }
  };
  void tasks().then(value => reply({ ok: true, value }), error => reply({ ok: false, error: error.message || '操作失败。' }));
  return true;
});

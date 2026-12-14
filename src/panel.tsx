import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { send, type FillReport, type ItemStatus } from './messages.ts';
import { isSupplement, kindLabels, titleOf, type Archive, type Entry } from './profile.ts';
import { formatSupplement } from './supplements.ts';
import { Brand, errorMessage, Icon } from './ui.tsx';

const statusNames: Record<ItemStatus, string> = { filled: '已填写', pending: '待处理', existing: '已有值' };
const statuses: ItemStatus[] = ['pending', 'filled', 'existing'];

function Panel() {
  const [report, setReport] = useState<FillReport>();
  const [tabId, setTabId] = useState<number>();
  const [target, setTarget] = useState('');
  const [filter, setFilter] = useState<ItemStatus>('pending');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [supplements, setSupplements] = useState<Entry[]>();
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [allowGeneric, setAllowGeneric] = useState(false);
  const selected = supplements?.filter(entry => !excluded.has(entry.id)) || [];

  useEffect(() => {
    async function currentTab() {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      setTabId(tab?.id); setTarget(tab?.title || '当前标签页');
    }
    const activated = () => { setReport(undefined); setFailure(''); setAllowGeneric(false); void currentTab(); };
    const updated = (id: number, change: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => {
      if (tab.active && change.status === 'loading') activated();
      if (tab.active && change.title) void currentTab();
    };
    void currentTab(); chrome.tabs.onActivated.addListener(activated); chrome.tabs.onUpdated.addListener(updated);
    return () => { chrome.tabs.onActivated.removeListener(activated); chrome.tabs.onUpdated.removeListener(updated); };
  }, []);

  useEffect(() => {
    const load = () => void send<Archive>({ type: 'archive' }).then(archive => setSupplements(archive.profile.entries.filter(entry => isSupplement(entry.kind))), error => setFailure(errorMessage(error)));
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && changes.resumeArchive) load();
    };
    load();
    chrome.storage.onChanged.addListener(changed);
    return () => chrome.storage.onChanged.removeListener(changed);
  }, []);

  async function fill() {
    if (tabId === undefined) return;
    setBusy(true); setFailure(''); setReport(undefined);
    try {
      const selection = supplements ? { ids: selected.map(entry => entry.id), allowGeneric } : undefined;
      const result = await send<FillReport>({ type: 'fill', tabId, selection });
      setReport(result); setFilter(result.items.some(item => item.status === 'pending') ? 'pending' : 'filled');
    } catch (error) { setFailure(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function locate(id: string) {
    if (!report) return;
    try {
      if (!await send<boolean>({ type: 'locate', documentId: report.documentId, tabId: report.tabId, scanId: report.scanId, id })) throw new Error('字段已变化，请重新填写本页。');
    } catch (error) { setFailure(errorMessage(error)); }
  }

  const count = (status: ItemStatus) => (report?.items || []).filter(item => item.status === status).length;
  const results = report?.items.filter(item => item.status === filter).sort((a, b) => Number(b.required) - Number(a.required)) || [];

  return <main className="sidepanel">
    <header className="panel-heading"><Brand/></header>
    <section className="panel-hero"><div className="panel-target"><Icon name="file" size={17}/><span>{target}</span></div><h1>填写当前表单</h1><button className="button primary" disabled={busy || tabId === undefined} onClick={() => void fill()}><Icon name="bolt" size={18}/>{busy ? '正在填写…' : '填写本页'}</button><button className="button subtle" onClick={() => void chrome.runtime.openOptionsPage()}>打开求职档案<Icon name="arrow" size={16}/></button></section>
    {!!supplements?.length && <details className="panel-selection">
      <summary>选择论文与技能 · {selected.length} / {supplements.length}</summary>
      {(['publication', 'skill'] as const).map(kind => {
        const entries = supplements.filter(entry => entry.kind === kind);
        return entries.length ? <fieldset key={kind}><legend>{kindLabels[kind]}</legend>{entries.map(entry => <label className="choice-line" key={entry.id}>
          <input type="checkbox" disabled={busy} checked={!excluded.has(entry.id)} onChange={event => {
            const checked = event.target.checked;
            setExcluded(previous => {
              const next = new Set(previous);
              if (checked) next.delete(entry.id);
              else next.add(entry.id);
              return next;
            });
          }}/><span>{titleOf(entry)}{entry.values.category && <small>{entry.values.category}</small>}</span>
        </label>)}</fieldset> : null;
      })}
      <details className="excerpt"><summary>预览合并内容</summary><pre>{formatSupplement(selected) || '尚未勾选条目。'}</pre></details>
      <label className="choice-line generic-choice"><input type="checkbox" checked={allowGeneric} disabled={busy || !selected.length} onChange={event => setAllowGeneric(event.target.checked)}/><span>也可填入「补充说明」</span></label>
    </details>}
    {failure && <p className="feedback warning" role="alert">{failure}</p>}
    {report && <section aria-label="填写结果" className="panel-results">
      <div className="panel-results-head"><h2>填写结果</h2><span>{report.elapsed} ms</span></div>
      <div className="status-tabs" aria-label="筛选结果">{statuses.map(status => <button key={status} className={filter === status ? 'selected' : ''} aria-pressed={filter === status} onClick={() => setFilter(status)}>{statusNames[status]} <strong>{count(status)}</strong></button>)}</div>
      {report.skippedFrames > 0 && <p className="feedback warning">有 {report.skippedFrames} 个嵌入区块无法访问，请在网页中核对。</p>}
      {!report.items.length && <p className="muted">当前页没有找到可填写的网申字段。</p>}
      {!!report.items.length && !results.length && <p className="muted">这个状态下没有字段。</p>}
      {!!report.remainingSupplements.length && <details className="excerpt"><summary>{report.remainingSupplements.length} 条论文或技能待填写</summary><ul>{report.remainingSupplements.map((title, index) => <li key={index}>{title}</li>)}</ul></details>}
      <ul className="results-list">{results.map(item => <li key={item.id}><button className="result-row" onClick={() => void locate(item.id)}><span><strong>{item.label}{item.required && <small>必填</small>}</strong><span>{item.detail}</span></span><Icon name="arrow" size={16}/></button></li>)}</ul>
    </section>}
    {!report && !failure && <p className="panel-note"><Icon name="shield" size={18}/>填写完成后，请在招聘网页复核，再自行提交。</p>}
  </main>;
}

createRoot(document.getElementById('app')!).render(<Panel/>);

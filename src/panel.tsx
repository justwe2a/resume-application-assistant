import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { send, type Addition, type EditTarget, type FillItem, type FillReport, type ItemStatus } from './messages.ts';
import { isSupplement, kindLabels, titleOf, type Archive, type Entry } from './profile.ts';
import { formatSupplement } from './supplements.ts';
import { Brand, errorMessage, Icon } from './ui.tsx';

const statusNames: Record<ItemStatus, string> = { ready: '可填写', filled: '已填写', pending: '待处理', existing: '已有值' };
function openField(target: EditTarget) {
  const url = new URL(chrome.runtime.getURL('archive.html'));
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(target)) if (value) params.set(key, value);
  url.hash = params.toString();
  void chrome.tabs.create({ url: url.href });
}

function Panel() {
  const [report, setReport] = useState<FillReport & { notice?: string }>();
  const [tabId, setTabId] = useState<number>();
  const [target, setTarget] = useState('');
  const [filter, setFilter] = useState<ItemStatus>('pending');
  const [operation, setOperation] = useState<'scan' | 'fill' | 'replace' | 'menus'>();
  const [replacing, setReplacing] = useState<string>();
  const busy = !!operation;
  const statuses: ItemStatus[] = ['pending', report?.preview ? 'ready' : 'filled', 'existing'];
  const [failure, setFailure] = useState('');
  const [supplements, setSupplements] = useState<Entry[]>();
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [skipPapersFor, setSkipPapersFor] = useState<number>();
  const skipPublications = tabId !== undefined && skipPapersFor === tabId;
  const [firstDay, setFirstDay] = useState(false);
  const [allowGeneric, setAllowGeneric] = useState(false);
  const selected = supplements?.filter(entry => !excluded.has(entry.id) && !(skipPublications && entry.kind==='publication')) || [];
  const selection = supplements ? { ids: selected.map(entry => entry.id), allowGeneric, skipPublications } : undefined;

  useEffect(() => {
    async function currentTab() {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      setTabId(tab?.id); setTarget(tab?.title || '当前标签页');
    }
    const activated = () => { setReport(undefined); setFailure(''); setAllowGeneric(false); void currentTab(); };
    const updated = (id: number, change: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab) => {
      if (tab.active && (change.status === 'loading' || change.url)) activated();
      if (tab.active && change.title) void currentTab();
    };
    void currentTab(); chrome.tabs.onActivated.addListener(activated); chrome.tabs.onUpdated.addListener(updated);
    return () => { chrome.tabs.onActivated.removeListener(activated); chrome.tabs.onUpdated.removeListener(updated); };
  }, []);

  useEffect(() => {
    void chrome.storage.local.get('firstDay').then(data => setFirstDay(data.firstDay === true));
    const load = () => void send<Archive>({ type: 'archive' }).then(archive => {
      setSupplements(archive.profile.entries.filter(entry => isSupplement(entry.kind)));
    }, error => setFailure(errorMessage(error)));
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local') return;
      if (changes.resumeArchive) { load(); setReport(undefined); }
      if (changes.firstDay) { setFirstDay(changes.firstDay.newValue === true); setReport(undefined); }
    };
    load();
    chrome.storage.onChanged.addListener(changed);
    return () => chrome.storage.onChanged.removeListener(changed);
  }, []);

  async function fill(preview:boolean|'menus' = false, addition?: Addition, existingRowsOnly=false) {
    if (tabId === undefined || busy || (addition && !report)) return;
    const addOnly = addition && report ? { documentId:report.documentId, archiveRevision:report.archiveRevision, kind:addition.kind, entryId:addition.entryId } : undefined;
    setOperation(preview==='menus' ? 'menus' : preview ? 'scan' : 'fill'); setFailure(''); setReport(undefined);
    try {
      const result = await send<FillReport>({ type: 'fill', tabId, selection, preview, firstDay, addOnly, existingRowsOnly });
      setReport(result); setFilter(addOnly && result.items.some(i => i.status === 'filled') ? 'filled' :
        result.items.some(item => item.status === 'pending') ? 'pending' : result.items.every(item => item.status === 'existing') ? 'existing' : preview ? 'ready' : 'filled');
    } catch (error) { setFailure(errorMessage(error)); }
    finally { setOperation(undefined); }
  }

  function keep(item: FillItem) {
    if (!report) return;
    const items = report.items.map(row => row === item ? { ...row, status: 'existing' as const, detail: '本次保留网页内容' } : row);
    setReport({ ...report, items, notice: '已保留「' + item.label + '」的网页内容。' });
    if (!items.some(row => row.status === 'pending')) setFilter('existing');
  }

  async function writeField(item: FillItem, completeAward = false) {
    if (!report || busy || tabId !== report.tabId) return;
    const verb = item.status === 'ready' ? '填写' : '替换';
    const { documentId, scanId, archiveRevision } = report;
    setOperation('replace'); setReplacing(item.id); setFailure('');
    let written = false;
    try {
      const ref = { tabId, documentId, scanId, archiveRevision, id: item.id, label: item.label, selection, firstDay };
      written = await send<boolean>(item.status === 'ready'
        ? { ...ref, type: 'fillOne', preview: item.preview, edit: item.edit }
        : { ...ref, type: 'replace', comparison: item.comparison! });
      // A dropdown can change other fields. Refresh the report in read-only mode.
      const refresh = async () => {
        const next = await send<FillReport>({ type: 'fill', tabId, selection, firstDay, preview: true });
        if (next.documentId !== documentId || next.archiveRevision !== archiveRevision) throw new Error('页面或档案已更新，请重新检查。');
        return next;
      };
      let fresh = await refresh();
      const attempted = new Set([item.id]);
      const award = completeAward && item.edit?.kind === 'scholarship' && item.edit.entryId;
      if (award && fresh.items.some(row => row.id === item.id && row.status === 'existing')) {
        // Each write can change available options. Recheck both the record and the
        // original empty controls; never expand this operation to another record.
        const candidates = new Set(report.items.filter(row => row.status !== 'existing' && !row.comparison).map(row => row.id));
        for (;;) {
          const row = fresh.items.find(row => candidates.has(row.id) && !attempted.has(row.id) && row.status === 'ready' &&
            row.edit?.kind === 'scholarship' && row.edit.entryId === award);
          if (!row) break;
          attempted.add(row.id);
          try {
            await send<boolean>({ ...ref, type:'fillOne', scanId:fresh.scanId, id:row.id, label:row.label, edit:row.edit, preview:row.preview });
          } catch (error) {
            setFailure(row.label + '未确认。' + errorMessage(error));
          }
          fresh = await refresh();
        }
      }
      const kept = report.items.filter(row => row.status === 'existing' && row.comparison);
      const items = fresh.items.map(row => kept.find(old => old.id === row.id && old.label === row.label &&
        old.comparison?.source === row.comparison?.source && old.comparison?.web === row.comparison?.web &&
        old.comparison?.archive === row.comparison?.archive) || row);
      const confirmed = fresh.items.find(row => row.id === item.id && row.label === item.label && row.status === 'existing');
      const checked = items.filter(row => attempted.has(row.id) && row.status === 'existing');
      const lostExam = item.edit?.key === 'idCountry' && fresh.items.some(row => row.edit?.kind === 'language' && row.edit.key === 'certificate' &&
        row.status === 'ready' && report.items.some(old => old.id === row.id && old.status === 'existing'));
      const notice = !confirmed ? '网页刷新后无法确认「' + item.label + '」，请核对。'
        : award ? '这条奖学金已回读 ' + checked.length + ' / ' + attempted.size + ' 项。' + (checked.some(row => row.reviewDate) ? '获奖日期补为当月 1 日，请核对。' : '')
        : lostExam ? '已填写签发地区。网页同时清空了语言证书，请核对后点证书的「只填此项」。'
        : confirmed.rankNote ? item.label + '已回读，' + confirmed.rankNote
        : '已' + verb + '并回读「' + item.label + '」' + (item.reviewDate ? '，日期补为当月 1 日，请核对。' : '。');
      setReport(previous => previous === report ? { ...fresh, items, notice } : previous);
      setFilter((item.status === 'ready' || item.edit?.kind === 'scholarship') && items.some(row => row.status === 'ready') ? 'ready' : items.some(row => row.status === 'pending') ? 'pending' : 'existing');
    } catch (error) {
      setReport(undefined);
      setFailure((written ? '该项已' + verb + '，刷新检查结果失败。' : '') + errorMessage(error));
    } finally {
      setOperation(undefined); setReplacing(undefined);
    }
  }

  async function locate(id: string) {
    if (!report) return;
    try {
      if (!await send<boolean>({ type: 'locate', documentId: report.documentId, tabId: report.tabId, scanId: report.scanId, id })) throw new Error('字段已变化，请重新填写本页。');
    } catch (error) { setFailure(errorMessage(error)); }
  }

  const datesToReview = report?.items.filter(item => item.reviewDate && (item.status === 'filled' || item.status === 'ready')).length || 0;
  const count = (status: ItemStatus) => (report?.items || []).filter(item => item.status === status).length;
  const results = report?.items.filter(item => item.status === filter).sort((a, b) =>
    Number(!!b.comparison) - Number(!!a.comparison) || Number(b.required) - Number(a.required)) || [];
  const awards = new Map<string, FillItem[]>();
  const unmatched = new Map<string, FillItem[]>();
  for (const row of results) {
    if (row.status==='pending' && row.unmatchedProject) {
      const group=row.unmatchedProject.id;
      if (!unmatched.has(group)) unmatched.set(group,[]);
      unmatched.get(group)!.push(row);
    }
    const id = row.edit?.entryId;
    if (row.status === 'ready' && row.edit?.kind === 'scholarship' && id) {
      if (!awards.has(id)) awards.set(id, []);
      awards.get(id)!.push(row);
    }
  }

  return <main className="sidepanel">
    <header className="panel-heading"><Brand/></header>
    <section className="panel-hero"><div className="panel-target"><Icon name="file" size={17}/><span>{target}</span></div><h1>填写当前表单</h1>
      <div className="panel-actions">
        <button className="button secondary" disabled={busy || tabId === undefined} onClick={() => void fill(true)}>{operation === 'scan' ? '检查中…' : '检查本页'}</button>
        <button className="button primary" disabled={busy || tabId === undefined} onClick={() => void fill()}><Icon name="bolt" size={18}/>{operation === 'fill' ? '正在填写…' : '填写本页'}</button>
      </div>
      <button className="button subtle" disabled={busy || tabId===undefined} onClick={()=>void fill('menus')}>{operation==='menus'?'正在检查下拉选项…':'检查下拉选项（不填写）'}</button>
      <label className="choice-line date-preference">
        <input type="checkbox" checked={firstDay} disabled={busy} onChange={event => {
          const enabled = event.target.checked;
          setFirstDay(enabled); setReport(undefined);
          void chrome.storage.local.set({ firstDay: enabled }).catch(error => setFailure(errorMessage(error)));
        }}/>
        <span>经历日期必须填到日时，缺日补为 1 日</span>
      </label>
      {supplements?.some(entry=>entry.kind==='publication') && <label className="choice-line date-preference">
        <input type="checkbox" disabled={busy || tabId===undefined} checked={skipPublications} onChange={event=>{
          setSkipPapersFor(event.target.checked ? tabId : undefined);
          setReport(undefined);
        }}/>
        <span>本次跳过论文</span>
      </label>}
      <button className="button subtle" onClick={() => void chrome.runtime.openOptionsPage()}>打开求职档案<Icon name="arrow" size={16}/></button>
    </section>
    {!!supplements?.length && <details className="panel-selection">
      <summary>选择论文与技能 · {selected.length} / {supplements.length}</summary>
      {(['publication', 'skill'] as const).map(kind => {
        const entries = supplements.filter(entry => entry.kind === kind);
        return entries.length ? <fieldset key={kind}><legend>{kindLabels[kind]}</legend>{entries.map(entry => <label className="choice-line" key={entry.id}>
          <input type="checkbox" disabled={busy || (kind==='publication' && skipPublications)} checked={!excluded.has(entry.id) && !(kind==='publication' && skipPublications)} onChange={event => {
            const checked = event.target.checked;
            setReport(undefined);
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
      <label className="choice-line generic-choice"><input type="checkbox" checked={allowGeneric} disabled={busy || !selected.length} onChange={event => { setAllowGeneric(event.target.checked); setReport(undefined); }}/><span>也可填入「补充说明」</span></label>
    </details>}
    {failure && <p className="feedback warning" role="alert">{failure}</p>}
    {report && <section aria-label="填写结果" className="panel-results">
      <div className="panel-results-head"><h2>{report.preview ? '检查结果' : '填写结果'}</h2><span>{report.elapsed} ms</span></div>
      {report.notice ? <p className="preview-note" role="status">{report.notice}</p>
        : report.preview && <p className="preview-note">检查未改动网页。填写时保留已有值，可逐项选择替换。</p>}
      {datesToReview > 0 && <button className="date-reminder" onClick={() => setFilter(report.preview ? 'ready' : 'filled')}>
        {datesToReview} 项日期{report.preview ? '将' : '已'}按当月 1 日补齐，点击核对
      </button>}
      {report.items.filter(row => row.rankNote && row.status !== 'pending' && row.status !== 'existing').map(row =>
        <button key={row.id} className="date-reminder" onClick={() => setFilter(row.status)}>
          {row.label} · {report.preview ? '预计' : '已选'} · {row.rankNote}
        </button>)}
      <div className="status-tabs" aria-label="筛选结果">{statuses.map(status => <button key={status} className={filter === status ? 'selected' : ''} aria-pressed={filter === status} onClick={() => setFilter(status)}>{statusNames[status]} <strong>{count(status)}</strong></button>)}</div>
      {report.skippedFrames > 0 && <p className="feedback warning">有 {report.skippedFrames} 个嵌入区块无法访问，请在网页中核对。</p>}
      {!report.items.length && !report.notice && !report.skippedFrames && !report.additions.length && <p className="muted">当前页没有找到可填写的网申字段。</p>}
      {!!report.items.length && !results.length && <p className="muted">这个状态下没有字段。</p>}
      {!!report.remainingSupplements.length && <details className="excerpt"><summary>{report.remainingSupplements.length} 条论文或技能待填写</summary><ul>{report.remainingSupplements.map((title, index) => <li key={index}>{title}</li>)}</ul></details>}
      {!!report.additions.length && <button className="button secondary" disabled={busy} onClick={()=>void fill(false,undefined,true)}>仅填现有行，不新增记录</button>}
      {report.additions.map(addition => <div key={addition.kind} className="add-record">
        <span>{addition.combinedAwards?'获奖':kindLabels[addition.kind]}还差 {addition.count} 条，填写本页时自动添加</span>
        <button className="button secondary" disabled={busy} onClick={() => void fill(false, addition)}>添加并填写「{addition.title}」</button>
      </div>)}
      {!!report.remainingAwards.length && !report.additions.some(a => a.kind === 'scholarship'||a.combinedAwards) && <details className="excerpt"><summary>{report.remainingAwards.length} 条奖学金未对应到网页</summary><ul>{report.remainingAwards.map((title, index) => <li key={index}>{title}</li>)}</ul>请先核对已有记录和网页的添加入口。</details>}
      {[...awards].map(([id, rows]) => rows.length > 1 && <button key={id} className="button secondary" disabled={busy}
        onClick={() => void writeField(rows[0], true)}>补齐「{rows[0].label.split(' · ')[0]}」的 {rows.length} 个空项</button>)}
      <ul className="results-list">{results.map(item => {
        const project=item.unmatchedProject;
        const rows=project && unmatched.get(project.id);
        if (project && rows && rows.length>1) {
          if (item!==rows[0]) return null;
          return <li className="unmatched-project" key={project.id}><details>
            <summary>{project.label} · {rows.length} 项待核对
              <strong>{project.title}</strong><span>{item.detail}</span>
            </summary>
            {rows.map(row=><button key={row.id} className="result-row" disabled={busy} onClick={()=>void locate(row.id)}>
              <strong>{row.label}{row.required && <small>必填</small>}</strong><Icon name="arrow" size={16}/>
            </button>)}
            {item.edit && <button className="text-button" onClick={()=>openField(item.edit!)}>核对项目档案</button>}
          </details></li>;
        }
        return <li key={item.id} className={item.comparison && item.status === 'pending' ? 'result-item difference' : 'result-item'}><button className="result-row" disabled={busy} onClick={() => void locate(item.id)}><span><strong>{item.label}{item.required && <small>必填</small>}{item.reviewDate && <small>日期待核对</small>}</strong><span>{item.detail}</span></span><Icon name="arrow" size={16}/></button>
        {item.status === 'ready' && <button className="text-button edit-field" aria-label={'只填此项 ' + item.label} disabled={busy} onClick={() => void writeField(item)}>{replacing === item.id ? '填写中…' : '只填此项'}</button>}
        {item.comparison && item.status === 'pending' && <div className="comparison">
          <dl><dt>网页当前内容</dt><dd>{item.comparison.web}</dd></dl>
          <dl className="archive-value"><dt>档案内容</dt><dd>{item.comparison.archive}</dd>
            {item.comparison.target && item.comparison.target !== item.comparison.archive && <dd>按网页格式写入「{item.comparison.target}」</dd>}
          </dl>
          <div className="comparison-actions">
            <button className="button secondary" disabled={busy} onClick={() => keep(item)}>保留网页</button>
            {item.comparison.target && <button className="button primary" disabled={busy} onClick={() => void writeField(item)}>{replacing === item.id ? '替换中…' : '用档案替换'}</button>}
            {item.comparison.target && item.edit?.kind === 'scholarship' && item.edit.key === 'name' &&
              <button className="button secondary" disabled={busy} onClick={() => void writeField(item,true)}>替换名称并补齐本条空项</button>}
          </div>
        </div>}
        {item.edit && !item.comparison && item.status === 'pending' && <button className="text-button edit-field" aria-label={'补录 ' + item.label} onClick={() => openField(item.edit!)}>{item.edit.kind === 'custom' ? '专属字段' : item.edit.key ? '补录' : '核对档案'}</button>}
      </li>})}</ul>
    </section>}
    {!report && !failure && <p className="panel-note"><Icon name="shield" size={18}/>检查本页只读。填写时保留已有值，请自行复核和提交。</p>}
  </main>;
}

createRoot(document.getElementById('app')!).render(<Panel/>);

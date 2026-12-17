import { useMemo, useState } from 'react';
import { localImport, modelImport, reviewKeys } from './import.ts';
import { acceptImport, defaultDestination, isSupplement, kindLabels, missingProjectDraft, proposedValues, supplementLabels, titleOf, type Entry, type ImportDraft, type Incoming, type Profile, type ReviewChoice, type Values } from './profile.ts';
import { preparePreview, providers, requestDraft, type Preferences, type Preview } from './ai.ts';
import { Dialog, errorMessage, Icon } from './ui.tsx';

function Diff({ kind, current, proposed, selected, onChange }: {
  kind: Incoming['kind'] | 'personal'; current: Values; proposed: Values; selected: string[]; onChange: (keys: string[]) => void;
}) {
  const keys = reviewKeys(kind, current, proposed);
  if (!keys.length) return <p className="muted compact">没有需要保存的字段变化。</p>;
  return <div className="diff-grid"><div className="diff-columns" aria-hidden="true"><span>字段</span><span>已有值</span><span>导入后</span></div>{keys.map(field => <label className="diff-row" key={field.key}>
    <input type="checkbox" checked={selected.includes(field.key)} onChange={event => onChange(event.target.checked ? [...selected, field.key] : selected.filter(key => key !== field.key))}/>
    <strong>{field.label}</strong><span className="diff-before">{current[field.key] || '空白'}</span><span className="diff-after">{proposed[field.key]}</span>
  </label>)}</div>;
}

const supplementaryKeys = Object.keys(supplementLabels);

type ReviewRow = { item: Incoming; candidates: Entry[]; blocked: boolean; destination: string; accepted: string[]; before: Values; after: Values };

function buildRows(profile: Profile, draft: ImportDraft, overrides: Record<string, Partial<ReviewChoice>>): ReviewRow[] {
  const rows: ReviewRow[] = [];
  const seen = new Map<string, ReviewRow>();
  for (const item of draft.entries) {
    const parent = item.parentId ? seen.get(item.parentId) : undefined;
    const explicit = item.targetId ? profile.entries.find(entry => entry.id === item.targetId) : undefined;
    const parentId = item.parentId ? parent?.destination || 'skip' : explicit?.parentId;
    const blocked = !!item.parentId && (!parentId || parentId === 'skip');
    const candidates = profile.entries.filter(entry => entry.kind === item.kind && entry.parentId === parentId);
    const override = overrides[item.id];
    const destination = blocked ? 'skip' : override?.destination ?? defaultDestination(item, profile.entries, parentId);
    const match = candidates.find(entry => entry.id === destination);
    const before = match?.values || {};
    const after = proposedValues(item, match);
    const accepted = override?.accepted ?? reviewKeys(item.kind, before, after).filter(field => item.targetId || !before[field.key]).map(field => field.key);
    const row = { item, candidates, blocked, destination, before, after, accepted };
    seen.set(item.id, row);
    rows.push(row);
  }
  return rows;
}

export function ImportDialog({ profile, target, initialDraft, preferences, onClose, onSave }: {
  profile: Profile; target?: Entry; initialDraft?: ImportDraft; preferences: Preferences; onClose: () => void; onSave: (profile: Profile) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [sourceName, setSourceName] = useState('');
  const [fullDraft, setDraft] = useState(initialDraft);
  const [preview, setPreview] = useState<Preview>();
  const [status, setStatus] = useState('');
  const [failure, setFailure] = useState('');
  const [projectsOnly, setProjectsOnly] = useState(false);
  const [allEdits, setAllEdits] = useState<Record<string, Partial<ReviewChoice>>>({});
  const [projectEdits, setProjectEdits] = useState<Record<string, Partial<ReviewChoice>>>({});
  const overrides = projectsOnly ? projectEdits : allEdits;
  const setOverrides = projectsOnly ? setProjectEdits : setAllEdits;
  const missing = useMemo(() => fullDraft && !initialDraft && !target && profile.entries.length
    ? missingProjectDraft(profile, fullDraft) : undefined, [fullDraft, initialDraft, target, profile]);
  const draft = projectsOnly ? missing : fullDraft;
  const [personalOverride, setPersonalOverride] = useState<string[]>();
  const rows = useMemo(() => draft ? buildRows(profile, draft, overrides) : [], [profile, draft, overrides]);
  const personalKeys = projectsOnly ? [] : personalOverride ?? (draft ? reviewKeys('personal', profile.personal, draft.personal).filter(field => !profile.personal[field.key]).map(field => field.key) : []);
  const choices = Object.fromEntries(rows.map(({ item, destination, accepted }) => [item.id, { destination, accepted }]));
  const next = draft ? acceptImport(profile, draft, personalKeys, choices) : undefined;
  const unresolved = rows.filter(row => {
    const hasChildren = rows.some(child => child.item.parentId === row.item.id && child.destination !== 'skip');
    if (row.destination === 'new' && (row.item.kind === 'project' || hasChildren)) {
      return !row.accepted.includes(row.item.kind === 'project' ? 'name' : 'company');
    }
    return !row.destination && (row.item.kind === 'project' || rows.some(child => child.item.parentId === row.item.id));
  });
  const changed = !!next && JSON.stringify(profile) !== JSON.stringify(next);
  const showDraft = (newDraft: ImportDraft) => { setDraft(newDraft); setProjectsOnly(false); setAllEdits({}); setProjectEdits({}); setPersonalOverride(undefined); setFailure(''); };

  async function openFile(file?: File) {
    if (!file) return;
    setStatus('正在提取文件文字…'); setFailure('');
    try {
      const { readDocument } = await import('./documents.ts');
      const result = await readDocument(file);
      if (!result.trim()) throw new Error('文件没有可读取的文字。请粘贴文本或导入带文字层的文件。');
      setText(result.trim()); setSourceName(file.name);
    } catch (error) { setFailure(errorMessage(error)); }
    finally { setStatus(''); }
  }

  async function previewModel() {
    setStatus('正在检测本机配置…'); setFailure('');
    try { setPreview(await preparePreview(preferences, text)); }
    catch (error) { setFailure(errorMessage(error)); }
    finally { setStatus(''); }
  }

  async function useModel() {
    if (!preview?.text.trim() || status) return;
    setStatus(providers[preview.provider].name + ' 正在提取档案…'); setFailure('');
    try {
      const data = await requestDraft(preview, target?.kind);
      showDraft(modelImport(data, preview.text, target));
      setPreview(undefined);
    } catch (error) { setFailure(errorMessage(error)); }
    finally { setStatus(''); }
  }

  async function save() {
    if (!next || !changed) return;
    setStatus('正在保存…'); setFailure('');
    try { await onSave(next); }
    catch (error) { setFailure(errorMessage(error)); }
    finally { setStatus(''); }
  }

  function changeRow(row: ReviewRow, update: Partial<ReviewChoice>) {
    setOverrides(previous => {
      const next = { ...previous, [row.item.id]: update.destination !== undefined ? update : { ...previous[row.item.id], ...update } };
      if (update.destination !== undefined) for (const child of rows) if (child.item.parentId === row.item.id) delete next[child.item.id];
      return next;
    });
  }

  const title = initialDraft ? '审核拆分条目' : target ? '更新 ' + titleOf(target) : '导入简历';
  return <Dialog title={title} onClose={onClose}>
    <div className="dialog-body import-body">
      {!draft && !preview && <>
        <label className="dropzone"><Icon name="upload" size={26}/><strong>选择简历或补充资料</strong><span>支持 PDF、DOCX、TXT</span><input type="file" accept=".pdf,.docx,.txt" aria-label="选择文件" disabled={!!status} onChange={event => void openFile(event.target.files?.[0])}/></label>
        {sourceName && <div className="source-file"><Icon name="file" size={16}/>{sourceName}</div>}
        <label className="stacked">简历或补充文字<textarea rows={9} value={text} disabled={!!status} onChange={event => setText(event.target.value)} placeholder={target ? '例如：v2 新增 DOCX 导入，覆盖项目原有的文件格式。' : '也可以直接粘贴简历正文。'}/></label>
        <div className="split-actions">
          <button className="button primary" disabled={!text.trim() || !!status} onClick={() => showDraft(localImport(text, target))}>本地解析</button>
          <button className="button secondary" disabled={!text.trim() || !!status} onClick={() => void previewModel()}>使用 {providers[preferences.provider].name} 解析</button>
        </div>
      </>}
      {!draft && preview && <>
        <p>确认后将以下文字发送至 <strong>{providers[preview.provider].name}</strong> · {preview.model}</p>
        <p className="muted compact">{preview.destination}</p>
        <label className="stacked">发送内容<textarea rows={10} value={preview.text} disabled={!!status} onChange={event => setPreview({ ...preview, text: event.target.value })}/></label>
        <div className="split-actions"><button className="button secondary" disabled={!!status} onClick={() => { setFailure(''); setPreview(undefined); }}>返回</button><button className="button primary" disabled={!preview.text.trim() || !!status} onClick={() => void useModel()}>发送并解析</button></div>
      </>}
      {draft && <>
        {!!missing?.entries.length && <label className="supplement-review-title">
          <input type="checkbox" checked={projectsOnly} onChange={event => setProjectsOnly(event.target.checked)}/>
          只补录新项目（{missing.entries.filter(item => item.kind === 'project').length}）
        </label>}
        <p className="muted">{projectsOnly ? '仅新增下列项目，保留已有实习和项目的全部字段。' : '勾选本次保存的内容。已有值和导入值会并排显示。'}</p>
        {(['个人信息', '简历补充资料'] as const).map((label, index) => {
          const proposed = Object.fromEntries(Object.entries(draft.personal).filter(([key]) => supplementaryKeys.includes(key) === Boolean(index)));
          if (!Object.keys(proposed).length) return null;
          return <section className="review-card" key={label}><h3>{label}</h3><Diff kind="personal" current={profile.personal} proposed={proposed} selected={personalKeys} onChange={setPersonalOverride}/></section>;
        })}
        {rows.map(row => <section className={`review-card ${row.item.parentId ? 'nested' : ''}`} key={row.item.id}>
          {isSupplement(row.item.kind) ? <label className="supplement-review-title">
            <input type="checkbox" checked={!!row.destination && row.destination !== 'skip'} onChange={event => changeRow(row, {
              destination: event.target.checked ? defaultDestination(row.item, profile.entries) : 'skip',
            })}/><strong>{titleOf(row.item)}</strong><span>{kindLabels[row.item.kind]}</span>
          </label> : <h3>{titleOf(row.item)}</h3>}
          {row.item.parentId && <p className="muted compact">实习项目 · {rows.find(parent => parent.item.id === row.item.parentId)?.after.company}</p>}
          <div className="stacked"><label htmlFor={`destination-${row.item.id}`}>{kindLabels[row.item.kind]}的保存位置</label><select id={`destination-${row.item.id}`} value={row.destination} disabled={row.blocked || !!row.item.targetId} onChange={event => changeRow(row, { destination: event.target.value })}>
            <option value="">请选择</option><option value="skip">跳过这条</option>{!row.item.targetId && <option value="new">新增记录</option>}
            {(!projectsOnly || row.item.targetId) && row.candidates.map(entry => <option value={entry.id} key={entry.id}>{projectsOnly ? '关联' : '更新'} {titleOf(entry)}{entry.values.startDate ? ` · ${entry.values.startDate}` : ''}</option>)}
          </select></div>
          {row.destination && row.destination !== 'skip' && <Diff kind={row.item.kind} current={row.before} proposed={row.after} selected={row.accepted} onChange={accepted => changeRow(row, { accepted })}/>}
          {row.item.source && <details className="excerpt"><summary>查看原文</summary><pre>{row.item.source}</pre></details>}
        </section>)}
        {!rows.length && !Object.keys(draft.personal).length && <p className="feedback warning">{initialDraft ? '没有识别到新的待审核条目。可以查看旧版原文或手动新增记录。' : '暂未从这段文字识别到档案字段。可以返回补充标题或改用手动录入。'}</p>}
        {!!unresolved.length && <p className="feedback warning" role="alert">请为「{unresolved.map(row => titleOf(row.item)).join('」「')}」选择保存位置并勾选名称，或明确跳过。</p>}
        <div className="split-actions"><button className="button secondary" disabled={!!status} onClick={() => initialDraft ? onClose() : setDraft(undefined)}>{initialDraft ? '关闭' : '返回原文'}</button><button className="button primary" disabled={!changed || !!status || !!unresolved.length} onClick={() => void save()}>保存已选变更</button></div>
      </>}
      {status && <p className="feedback" role="status">{status}</p>}
      {failure && <p className="feedback warning" role="alert">{failure}</p>}
    </div>
  </Dialog>;
}

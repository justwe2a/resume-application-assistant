import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { cleanValues, conversationLevels, extraKinds, fields, isExtra, isKind, isSupplement, kindLabels, legacyKeys, removeEntry, supplementLabels, titleOf, type Archive, type Entry, type ImportDraft, type Kind, type Profile, type Values } from './profile.ts';
import { send } from './messages.ts';
import { aiStorageKey, checkProvider, deepseekModels, initialPreferences, providers, readPreferences, validModel, type Preferences, type Provider } from './ai.ts';
import { ImportDialog } from './import-review.tsx';
import { Brand, Dialog, errorMessage, Icon } from './ui.tsx';
import { repairProjectSections } from './repair.ts';
import { extraDraft } from './import.ts';
import { legacyDraft } from './supplements.ts';

type Tab = 'personal' | Kind | 'settings';
const nav: { tab: Tab; label: string; icon: string }[] = [
  { tab: 'personal', label: '个人信息', icon: 'user' }, { tab: 'education', label: '教育经历', icon: 'school' },
  { tab: 'internship', label: '实习经历', icon: 'work' }, { tab: 'project', label: '项目经历', icon: 'project' },
  { tab: 'publication', label: '论文成果', icon: 'file' }, { tab: 'skill', label: '技能', icon: 'check' },
  { tab: 'language', label: '语言、奖项与更多', icon: 'list' }, { tab: 'custom', label: '网站专属字段', icon: 'project' },
  { tab: 'settings', label: 'AI 设置', icon: 'settings' },
];

function EditableFields({ kind, values, onChange, supplementary = false, group }: { kind: Kind | 'personal'; values: Values; onChange: (values: Values) => void; supplementary?: boolean; group?: string }) {
  const prefix = useId();
  const visible = kind === 'personal' ? fields[kind].filter(field => field.group === group && field.key !== 'research' && field.key !== 'skills' && (field.key === 'resumeNotes') === supplementary) : fields[kind];
  return <div className={kind === 'language' ? 'field-grid language-fields' : 'field-grid'}>{visible.map(field => {
    const id = `${prefix}-${field.key}`;
    const shared = { id, 'data-key': field.key, value: values[field.key] || '', placeholder: field.hint, onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => onChange({ ...values, [field.key]: event.target.value }) };
    return <div className={`stacked ${field.multiline ? 'wide' : ''}`} key={field.key}><label htmlFor={id}>{field.label}</label>{field.choices
      ? <select {...shared}><option value="">未填写</option>{field.choices.map(choice => <option key={choice}>{choice}</option>)}</select>
      : field.multiline
      ? <textarea rows={5} {...shared}/>
      : <input {...shared} type={field.key === 'idNumber' ? 'password' : 'text'} autoComplete="off" required={kind !== 'personal' && fields[kind][0].key === field.key}/>}
      {kind === 'language' && field.key === 'proficiency' && <div className="record-tabs" role="group" aria-label="常用语言水平">
        {conversationLevels.map(level => <button type="button" key={level} aria-pressed={shared.value === level}
          onClick={() => onChange({ ...values, proficiency: level })}>{level}</button>)}
      </div>}
    </div>;
  })}</div>;
}

function Settings({ preferences, onChange }: { preferences: Preferences; onChange: (value: Preferences) => void }) {
  const providerId = useId();
  const modelId = useId();
  const [provider, setProvider] = useState(preferences.provider);
  const [models, setModels] = useState(preferences.models);
  const [destination, setDestination] = useState('');
  const [failure, setFailure] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState(0);
  const model = models[provider] || '';
  const service = providers[provider];
  const checking = !destination && !failure;
  const valid = validModel(provider, model.trim());

  useEffect(() => {
    let active = true;
    setDestination(''); setFailure('');
    void checkProvider(provider).then(
      address => { if (active) setDestination(address); },
      error => { if (active) setFailure(errorMessage(error)); },
    );
    return () => { active = false; };
  }, [provider, check]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !valid || !destination) return;
    setSaving(true);
    try {
      const next = { provider, models: { ...preferences.models, [provider]: model.trim() } };
      await chrome.storage.local.set({ [aiStorageKey]: next });
      onChange(next); setSaved(true);
    } catch (error) { setFailure(errorMessage(error)); }
    finally { setSaving(false); }
  }

  function updateModel(value: string) {
    setModels({ ...models, [provider]: value });
    setSaved(false);
  }

  return <section className="surface settings-surface">
    <h2>简历解析</h2>
    <p className="muted">目前使用 {providers[preferences.provider].name} · {preferences.models[preferences.provider]}</p>
    <form onSubmit={event => void save(event)}>
      <div className="stacked"><label htmlFor={providerId}>服务商</label><select id={providerId} value={provider} disabled={saving} onChange={event => {
        setProvider(event.target.value as Provider); setSaved(false);
      }}>{Object.entries(providers).map(([id, item]) => <option value={id} key={id}>{item.name}</option>)}</select></div>
      <div className="stacked"><label htmlFor={modelId}>模型</label>{provider === 'deepseek'
        ? <select id={modelId} value={model} disabled={saving} onChange={event => updateModel(event.target.value)}>{deepseekModels.map(name => <option key={name}>{name}</option>)}</select>
        : <input id={modelId} value={model} autoComplete="off" disabled={saving} required placeholder="填写服务商提供的模型 ID" onChange={event => updateModel(event.target.value)}/>}</div>
      {model && !valid && <p className="feedback warning">请填写模型 ID。API Key 由本机程序从环境变量读取。</p>}
      <div className="connection-line">
        <span role="status">{checking ? '正在检测本机配置…' : destination ? <><span className="online-dot"/>已检测到密钥 · {destination}</> : '需要配置'}</span>
        <button className="text-button" type="button" disabled={checking || saving} onClick={() => { setCheck(value => value + 1); setSaved(false); }}>重新检测</button>
      </div>
      {failure && <p className="feedback warning" role="alert">{failure}</p>}
      <p className="compact muted">密钥读取自 <code>{service.variable}</code>。{provider === 'compatible'
        && <>在 Windows 用户环境变量中将 <code>RESUME_AI_BASE_URL</code> 设为 HTTPS 基础地址，例如 https://example.com/v1。服务需支持 Chat Completions。</>}</p>
      <button className="button primary" disabled={saving || !valid || !destination}>保存设置</button>
    </form>
    {saved && <p className="feedback success" role="status">已保存，下次打开自动使用。</p>}
  </section>;
}

function EntryEdit({ entry, creating, internships, onClose, onSave }: { entry: Entry; creating: boolean; internships: Entry[]; onClose: () => void; onSave: (entry: Entry) => Promise<void> }) {
  const [parentId, setParentId] = useState(entry.parentId || '');
  const [values, setValues] = useState(entry.values);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setFailure('');
    try {
      const data = cleanValues(values, entry.kind);
      if (!data[fields[entry.kind][0].key]) throw new Error(`请填写${fields[entry.kind][0].label}。`);
      if (entry.kind === 'custom') {
        if (!data.host || !data.answer) throw new Error('请填写域名和对应内容。');
        try { data.host = new URL('https://' + data.host.replace(/^https?:\/\//i, '')).hostname; }
        catch { throw new Error('请检查网站域名。'); }
      }
      await onSave({ ...entry, parentId: parentId || undefined, values: data });
    } catch (error) { setFailure(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <Dialog title={creating ? `新增${kindLabels[entry.kind]}` : `编辑 ${titleOf(entry)}`} onClose={onClose}>
    <form className="dialog-body" onSubmit={event => void submit(event)}>
      {entry.kind === 'project' && internships.length > 0 && <label className="stacked">所属实习
        <select value={parentId} onChange={event => setParentId(event.target.value)}>
          <option value="">独立项目</option>
          {internships.map(row => <option value={row.id} key={row.id}>{[titleOf(row), row.values.role, row.values.startDate].filter(Boolean).join(' · ')}</option>)}
        </select>
      </label>}
      <EditableFields kind={entry.kind} values={values} onChange={setValues}/>
      {failure && <p className="feedback warning" role="alert">{failure}</p>}
      <div className="split-actions"><button type="button" className="button secondary" onClick={onClose}>取消</button><button className="button primary" disabled={busy}>保存记录</button></div>
    </form>
  </Dialog>;
}

function App() {
  const [archive, setArchive] = useState<Archive>();
  const [tab, setTab] = useState<Tab>('personal');
  const [personal, setPersonal] = useState<Values>({});
  const [importing, setImporting] = useState<{ target?: Entry; initialDraft?: ImportDraft }>();
  const [editing, setEditing] = useState<{ entry: Entry; creating: boolean }>();
  const [deleting, setDeleting] = useState<Entry>();
  const [reviewRepair, setReviewRepair] = useState(false);
  const [preferences, setPreferences] = useState(initialPreferences);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void send<Archive>({ type: 'archive' }).then(value => {
      setArchive(value); setPersonal(value.profile.personal);
      const params = new URLSearchParams(location.hash.slice(1));
      const kind = params.get('kind');
      if (kind !== 'personal' && !isKind(kind)) return;
      setTab(kind);
      const key = params.get('key');
      if (!key || !fields[kind].some(field => field.key === key)) return;
      if (kind !== 'personal') {
        const entryId = params.get('entryId');
        const existing = value.profile.entries.find(item => item.id === entryId && item.kind === kind);
        if (entryId && !existing) return;
        const values: Values = kind === 'custom' ? { host: params.get('host') || '', label: params.get('label') || '' } : {};
        setEditing({ creating: !existing, entry: existing || { id: crypto.randomUUID(), kind, values } });
      }
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const input = document.querySelector<HTMLElement>((kind === 'personal' ? '.personal-surface' : 'dialog') + ' [data-key="' + key + '"]');
        const details = input?.closest('details');
        if (details) details.open = true;
        input?.focus();
        input?.scrollIntoView({ block: 'center' });
      }));
    }, error => setFailure(errorMessage(error)));
    void chrome.storage.local.get(aiStorageKey).then(data => setPreferences(readPreferences(data[aiStorageKey])));
    const onSettingsChanged = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes[aiStorageKey]) setPreferences(readPreferences(changes[aiStorageKey].newValue));
    };
    chrome.storage.local.onChanged.addListener(onSettingsChanged);
    return () => chrome.storage.local.onChanged.removeListener(onSettingsChanged);
  }, []);

  async function persist(profile: Profile, success: string) {
    if (!archive || saving) return;
    setSaving(true); setFailure(''); setMessage('');
    try {
      const next = await send<Archive>({ type: 'save', revision: archive.revision, profile });
      setArchive(next); setPersonal(next.profile.personal); setMessage(success);
    } finally { setSaving(false); }
  }

  async function repairAction(type: 'repair' | 'undoRepair') {
    if (!archive || saving) return;
    setSaving(true); setFailure(''); setMessage('');
    try {
      const next = await send<Archive>({ type, revision: archive.revision });
      setArchive(next); setPersonal(next.profile.personal); setReviewRepair(false);
      setMessage(type === 'repair' ? '已拆分项目后面的简历章节。' : '已撤销这次拆分。');
    } catch (error) { setFailure(errorMessage(error)); }
    finally { setSaving(false); }
  }

  function newEntry(kind: Kind, parentId?: string) {
    setEditing({ creating: true, entry: { id: crypto.randomUUID(), kind, ...(parentId ? { parentId } : {}), values: {} } });
  }

  function changeTab(next: Tab) { setTab(next); setFailure(''); setMessage(''); }
  const profile = archive?.profile;
  const extras = useMemo(() => profile ? extraDraft(profile) : undefined, [profile]);
  const extraCount = extras ? extras.entries.length + Object.keys(extras.personal).length : 0;
  const repairs = useMemo(() => profile ? repairProjectSections(profile).repairs : [], [profile]);
  const entries = profile?.entries || [];
  const selected = isExtra(tab) ? { label: kindLabels[tab], icon: 'list' } : nav.find(item => item.tab === tab)!;
  const activeTab = isExtra(tab) ? 'language' : tab;
  const dirty = JSON.stringify(cleanValues(personal, 'personal')) !== JSON.stringify(profile?.personal || {});
  const count = (kind: Kind) => entries.filter(entry => entry.kind === kind).length;
  const legacy = isSupplement(tab) && profile?.personal[legacyKeys[tab]];

  function record(entry: Entry, nested = false): React.JSX.Element {
    const children = entries.filter(item => item.parentId === entry.id);
    const owner = entries.find(item => item.id === entry.parentId);
    const detail = Object.entries(entry.values).filter(([key, value]) => value && ![fields[entry.kind][0].key, 'description', 'startDate', 'endDate'].includes(key));
    const dates = [entry.values.startDate, entry.values.endDate].filter(Boolean).join(' 至 ');
    return <article className={`record ${nested ? 'child-record' : ''}`} key={entry.id}>
      <div className="record-head"><div><h3>{titleOf(entry)}</h3><div className="record-subtitle">{dates}{owner && !nested ? ` · ${titleOf(owner)}实习` : ''}</div></div>
        <div className="record-actions"><button className="text-button" onClick={() => setEditing({ entry, creating: false })}>编辑</button>{!isSupplement(entry.kind) && !isExtra(entry.kind) && entry.kind !== 'custom' && <button className="text-button" onClick={() => setImporting({ target: entry })}>导入补充</button>}<button className="text-button danger" onClick={() => setDeleting(entry)}>删除</button></div>
      </div>
      {detail.length > 0 && <dl className="record-values">{detail.map(([key, value]) => <div key={key}><dt>{fields[entry.kind].find(field => field.key === key)?.label}</dt><dd>{value}</dd></div>)}</dl>}
      {entry.values.description && <p className="record-description">{entry.values.description}</p>}
      {entry.kind === 'internship' && <div className="sub-records"><div className="sub-record-heading"><h4>实习项目</h4><button className="text-button" onClick={() => newEntry('project', entry.id)}><Icon size={16} name="plus"/>添加项目</button></div>
        {!children.length && <p className="muted compact">尚未关联项目。可在「项目经历」中编辑所属实习，或点「导入补充」从简历补录。</p>}
        {children.map(child => record(child, true))}</div>}
    </article>;
  }

  return <div className="workspace">
    <aside className="navigation">
      <Brand/>
      <nav aria-label="求职档案导航">{nav.map(item => <button key={item.tab} className={activeTab === item.tab ? 'nav-entry active' : 'nav-entry'} aria-current={activeTab === item.tab ? 'page' : undefined} onClick={() => changeTab(item.tab)}><Icon name={item.icon}/>{item.label}</button>)}</nav>
      <div className="nav-footer"><Icon name="shield" size={17}/>本机档案 · v{chrome.runtime.getManifest().version}</div>
    </aside>
    <main className="main-content">
      <header className="page-heading"><div><h1>{selected.label}</h1>{tab === 'personal' && <p>导入简历，审核后保存。投递时可一键使用这份档案。</p>}</div>
        <button className="button primary" disabled={!profile || saving} onClick={() => setImporting({})}><Icon name="upload" size={18}/>导入简历</button>
      </header>
      {message && <div className="feedback success" role="status"><Icon name="check" size={16}/>{message}</div>}
      {failure && <div className="feedback warning" role="alert">{failure}</div>}
      {repairs.length > 0 && <div className="feedback warning split-feedback"><span>发现 {repairs.length} 个项目混入了后续简历章节。</span><button className="text-button" disabled={dirty || saving} onClick={() => setReviewRepair(true)}>查看拆分</button></div>}
      {archive?.canUndoRepair && <div className="feedback split-feedback"><span>本次拆分可在下次保存前撤销。</span><button className="text-button" disabled={dirty || saving} onClick={() => void repairAction('undoRepair')}>撤销拆分</button></div>}
      {!archive && !failure && <p className="muted">正在读取档案…</p>}
      {extras && extraCount > 0 && (tab === 'personal' || isExtra(tab)) && <div className="feedback split-feedback">
        <span>已有资料中有 {extraCount} 项可补录</span>
        <button className="text-button" disabled={dirty || saving} onClick={() => setImporting({ initialDraft: extras })}>检查补录内容</button>
      </div>}
      {tab === 'personal' && profile && <>
        <div className="overview">{nav.filter(item => ['education', 'internship', 'project'].includes(item.tab)).map(({ tab: kind, icon, label }) => <button className="overview-card" key={kind} onClick={() => changeTab(kind)}><span className="card-icon"><Icon name={icon}/></span><span className="overview-name">{label}<strong>{count(kind as Kind)} 条</strong></span><Icon name="arrow" size={16}/></button>)}</div>
        {Object.entries(legacyKeys).some(([, key]) => profile.personal[key]) && <div className="feedback split-feedback">
          <span>旧版档案原文</span><div className="split-actions">{Object.entries(legacyKeys).map(([kind, key]) => profile.personal[key] && <button className="text-button" type="button" key={kind} onClick={() => changeTab(kind as Kind)}>{supplementLabels[key]}</button>)}</div>
        </div>}
        <form className="surface personal-surface" onSubmit={event => { event.preventDefault(); void persist({ ...profile, personal: cleanValues(personal, 'personal') }, '个人信息已保存。').catch(error => setFailure(errorMessage(error))); }}>
          <div className="surface-head"><h2>联系与基本资料</h2><button className="button secondary" disabled={!dirty || saving}>保存个人信息</button></div>
          <EditableFields kind="personal" values={personal} onChange={setPersonal}/>
          {['证件与联系信息', '求职意向'].map(group => <details key={group} className="profile-group">
            <summary>{group}</summary>
            {group === '证件与联系信息' && <p className="muted">籍贯、民族和身份证号由你手动录入。身份证号在界面隐藏，本机存储未加密。点击「填写本页」时，助手会将已保存的号码填入 HTTPS 招聘页上匹配的本人身份证号栏。</p>}
            <EditableFields kind="personal" group={group} values={personal} onChange={setPersonal}/>
          </details>)}
          <div className="supplementary"><h2>简历补充资料</h2><EditableFields kind="personal" values={personal} onChange={setPersonal} supplementary/></div>
        </form>
      </>}
      {tab !== 'settings' && tab !== 'personal' && profile && <section className="records">
        {isExtra(tab) && <div className="record-tabs" aria-label="更多经历分类">{extraKinds.map(kind =>
          <button type="button" aria-pressed={kind === tab} key={kind} onClick={() => changeTab(kind)}>{kindLabels[kind]} <small>{count(kind)}</small></button>)}</div>}
        {tab === 'custom' && <p className="muted">仅在同一域名、相同标签且全页唯一的普通文本框复用。请勿录入证件号、密码或其他敏感信息。</p>}
        <div className="list-top"><p className="muted">{count(tab)} 条记录</p><button className="button secondary" onClick={() => newEntry(tab)}><Icon name="plus" size={17}/>新增{kindLabels[tab]}</button></div>
        {legacy && isSupplement(tab) && <section className="surface legacy-surface">
          <div className="surface-head"><h2>已有{kindLabels[tab]}原文</h2><button className="button secondary" disabled={saving} onClick={() => setImporting({ initialDraft: legacyDraft(profile, tab) })}>拆分并审核</button></div>
          <details className="excerpt"><summary>查看原文</summary><pre>{legacy}</pre></details>
        </section>}
        {entries.filter(entry => entry.kind === tab).map(entry => record(entry))}
        {!count(tab) && <div className="empty surface"><div className="card-icon"><Icon name={selected.icon} size={25}/></div><h2>暂无{kindLabels[tab]}</h2><p className="muted">{tab === 'custom' ? '从侧栏检查本页后，点击「专属字段」补录。' : '从简历提取，或新增一条记录。'}</p></div>}
      </section>}
      {tab === 'settings' && <Settings preferences={preferences} onChange={setPreferences}/>}
    </main>
    {importing && profile && <ImportDialog profile={profile} {...importing} preferences={preferences} onClose={() => setImporting(undefined)} onSave={async next => {
      await persist(next, importing.initialDraft ? '已保存审核通过的条目。' : '导入变更已保存。'); setImporting(undefined);
    }}/>}
    {editing && profile && <EntryEdit {...editing} internships={entries.filter(item => item.kind === 'internship')} onClose={() => setEditing(undefined)} onSave={async entry => {
      if (entry.kind === 'custom' && entries.some(other => other.kind === 'custom' && other.id !== entry.id && other.values.host === entry.values.host &&
        other.values.label.normalize('NFKC') === entry.values.label.normalize('NFKC'))) throw new Error('该网站已有相同字段，请编辑原记录。');
      const next = editing.creating ? [...entries, entry] : entries.map(item => item.id === entry.id ? entry : item);
      await persist({ ...profile, entries: next }, '记录已保存。'); setEditing(undefined);
    }}/>}
    {reviewRepair && <Dialog title="拆分项目中的其他章节" onClose={() => setReviewRepair(false)}><div className="dialog-body">
      <p>保留原项目的正文和记录，将识别出的后续章节归到对应位置。</p>
      <ul>{repairs.map(repair => <li key={repair.id}><strong>{repair.title}</strong><p>{repair.sections.join('、')}</p></li>)}</ul>
      {failure && <p className="feedback warning" role="alert">{failure}</p>}
      <div className="split-actions"><button className="button secondary" onClick={() => setReviewRepair(false)}>取消</button><button className="button primary" disabled={saving} onClick={() => void repairAction('repair')}>确认拆分</button></div>
    </div></Dialog>}
    {deleting && profile && <Dialog title={`删除 ${titleOf(deleting)}`} onClose={() => setDeleting(undefined)}><div className="dialog-body">
      <p>这条记录将从档案中删除。</p>
      {entries.some(item => item.parentId === deleting.id) && <><p>同时删除以下实习项目：</p><ul>{entries.filter(item => item.parentId === deleting.id).map(item => <li key={item.id}>{titleOf(item)}</li>)}</ul></>}
      <div className="split-actions"><button className="button secondary" onClick={() => setDeleting(undefined)}>取消</button><button className="button destructive" disabled={saving} onClick={() => void persist(removeEntry(profile, deleting.id), '记录已删除。').then(() => setDeleting(undefined), error => { setDeleting(undefined); setFailure(errorMessage(error)); })}>确认删除</button></div>
    </div></Dialog>}
  </div>;
}

createRoot(document.getElementById('app')!).render(<App/>);

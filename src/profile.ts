export type ExperienceKind = 'education' | 'internship' | 'project';
export type SupplementKind = 'publication' | 'skill';
export type Kind = ExperienceKind | SupplementKind;
export type LegacyKey = 'research' | 'skills';
export type Values = Record<string, string>;
export type Entry = { id: string; kind: Kind; parentId?: string; values: Values };
export type Profile = { personal: Values; entries: Entry[]; reviewedLegacy?: Partial<Record<LegacyKey, string[]>> };
export type Archive = { revision: number; profile: Profile; canUndoRepair?: boolean };
export type Incoming = { id: string; kind: Kind; parentId?: string; targetId?: string; values: Values; source: string };
export type ImportDraft = { personal: Values; entries: Incoming[]; legacy?: LegacyKey };
export type ReviewChoice = { destination: string; accepted: string[] };

type Field = { key: string; label: string; multiline?: boolean; hint?: string };
export const fields: Record<Kind | 'personal', Field[]> = {
  personal: [
    { key: 'name', label: '姓名' }, { key: 'phone', label: '手机' }, { key: 'email', label: '邮箱' },
    { key: 'englishName', label: '英文姓名' }, { key: 'birthDate', label: '出生日期', hint: 'YYYY-MM-DD' },
    { key: 'city', label: '现居城市' }, { key: 'portfolio', label: '作品集链接' }, { key: 'github', label: 'GitHub 链接' },
    { key: 'research', label: '科研成果', multiline: true }, { key: 'skills', label: '专业技能', multiline: true },
    { key: 'resumeNotes', label: '其他简历资料', multiline: true },
  ],
  education: [
    { key: 'school', label: '学校' }, { key: 'major', label: '专业' }, { key: 'department', label: '院系' },
    { key: 'level', label: '学历', hint: '如 硕士研究生' }, { key: 'degree', label: '学位', hint: '如 工学硕士' },
    { key: 'startDate', label: '入学时间', hint: 'YYYY-MM' }, { key: 'endDate', label: '毕业时间', hint: 'YYYY-MM' },
    { key: 'gpa', label: 'GPA', hint: '保留量制，如 3.8/4.0' },
    { key: 'duration', label: '学制', hint: '如 3 年' }, { key: 'researchDirection', label: '研究方向' },
    { key: 'advisor', label: '导师姓名' }, { key: 'rank', label: '成绩排名', hint: '按实际或网站提供的区段填写' },
  ],
  internship: [
    { key: 'company', label: '公司' }, { key: 'role', label: '岗位' }, { key: 'department', label: '部门' },
    { key: 'startDate', label: '开始时间', hint: 'YYYY-MM' }, { key: 'endDate', label: '结束时间', hint: 'YYYY-MM 或 至今' },
    { key: 'description', label: '实习职责与成果', multiline: true },
  ],
  project: [
    { key: 'name', label: '项目名称' }, { key: 'role', label: '项目角色' }, { key: 'version', label: '版本' },
    { key: 'startDate', label: '开始时间', hint: 'YYYY-MM' }, { key: 'endDate', label: '结束时间', hint: 'YYYY-MM 或 至今' },
    { key: 'stack', label: '技术栈' }, { key: 'link', label: '项目链接' },
    { key: 'description', label: '项目描述与成果', multiline: true },
  ],
  publication: [
    { key: 'title', label: '论文题目' }, { key: 'venue', label: '期刊或会议' },
    { key: 'status', label: '发表状态' }, { key: 'contributor', label: '作者身份' },
    { key: 'publishedDate', label: '发表日期', hint: '仅填写已知的实际发表日期' },
    { key: 'period', label: '研究起止时间' }, { key: 'doi', label: 'DOI' },
    { key: 'description', label: '研究内容与贡献', multiline: true },
  ],
  skill: [
    { key: 'skillName', label: '技能名称' }, { key: 'category', label: '技能分类' },
    { key: 'proficiency', label: '熟练程度' }, { key: 'description', label: '使用场景或经验', multiline: true },
  ],
};

export const kindLabels: Record<Kind, string> = { education: '教育经历', internship: '实习经历', project: '项目经历', publication: '论文成果', skill: '技能' };
export const supplementLabels = { research: '科研成果', skills: '专业技能', resumeNotes: '其他简历资料' };
export const legacyKeys = { publication: 'research', skill: 'skills' } as const;
export const entryTitleKeys: Record<Kind, string> = { education: 'school', internship: 'company', project: 'name', publication: 'title', skill: 'skillName' };
export const emptyArchive: Archive = { revision: 0, profile: { personal: {}, entries: [] } };

export function titleOf(entry: Pick<Entry, 'kind' | 'values'>) {
  return entry.values[entryTitleKeys[entry.kind]] || kindLabels[entry.kind];
}

export function isKind(value: unknown): value is Kind {
  return value === 'education' || value === 'internship' || value === 'project' || isSupplement(value);
}

export function isSupplement(value: unknown): value is SupplementKind {
  return value === 'publication' || value === 'skill';
}

export function skillIdentity(value: string) {
  return value.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ');
}

export function normalizeDate(raw: string) {
  if (/^(?:今|至今|在读|present|current|now)$/i.test(raw.trim())) return '至今';
  const parts = raw.normalize('NFKC').match(/\d+/g);
  if (!parts?.length || parts[0].length !== 4 || parts.length > 3) return raw.trim();
  return [parts[0], ...parts.slice(1).map(number => number.padStart(2, '0'))].join('-');
}

export function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function cleanValues(value: unknown, kind: Kind | 'personal'): Values {
  const object = asObject(value);
  return Object.fromEntries(fields[kind].flatMap(({ key }) => {
    const raw = object[key];
    return typeof raw === 'string' && raw.trim() ? [[key, raw.trim()]] : [];
  }));
}

export function cleanProfile(input: unknown): Profile {
  const raw = asObject(input);
  const ids = new Set<string>();
  const entries: Entry[] = [];
  for (const item of Array.isArray(raw.entries) ? raw.entries : []) {
    const { id, kind, values, parentId } = asObject(item);
    if (typeof id !== 'string' || !id || ids.has(id) || !isKind(kind)) continue;
    ids.add(id);
    entries.push({ id, kind, values: cleanValues(values, kind), ...(typeof parentId === 'string' && kind === 'project' ? { parentId } : {}) });
  }
  const internships = new Set(entries.filter(entry => entry.kind === 'internship').map(entry => entry.id));
  const personal = cleanValues(raw.personal, 'personal');
  const reviewedLegacy: Profile['reviewedLegacy'] = {};
  for (const key of Object.values(legacyKeys)) {
    const reviewed = asObject(raw.reviewedLegacy)[key];
    if (personal[key] && Array.isArray(reviewed)) reviewedLegacy[key] = [...new Set(reviewed.filter((item): item is string => typeof item === 'string' && !!item))];
  }
  return { personal, entries: entries.filter(entry => !entry.parentId || internships.has(entry.parentId)), ...(Object.keys(reviewedLegacy).length ? { reviewedLegacy } : {}) };
}

export function removeEntry(profile: Profile, id: string): Profile {
  return { ...profile, entries: profile.entries.filter(entry => entry.id !== id && entry.parentId !== id) };
}

function identity(text = '') {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

function titleIdentity(entry: Pick<Entry, 'kind' | 'values'>) {
  const title = entry.values[entryTitleKeys[entry.kind]] || '';
  if (entry.kind === 'skill') return skillIdentity(title);
  const stable = entry.kind === 'project' ? title.replace(/(?:\s*[-–—(（]?\s*(?:v|版本\s*)\d+(?:\.\d+)*[)）]?\s*)$/i, '') : title;
  return identity(stable);
}

export function doiIdentity(value = '') {
  return value.normalize('NFKC').trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:\s*)/i, '').toLowerCase();
}

export function legacyIdentity(item: Incoming) {
  return JSON.stringify([titleOf(item), item.values.category || '', item.source]);
}

export function defaultDestination(incoming: Incoming, entries: Entry[], parentId?: string) {
  if (incoming.targetId) return entries.some(entry => entry.id === incoming.targetId && entry.kind === incoming.kind && entry.parentId === parentId) ? incoming.targetId : '';
  const candidates = entries.filter(entry => entry.kind === incoming.kind && entry.parentId === parentId);
  const title = titleIdentity(incoming);
  if (incoming.kind === 'publication') {
    const doi = doiIdentity(incoming.values.doi);
    const exact = doi ? candidates.filter(entry => doiIdentity(entry.values.doi) === doi) : [];
    if (exact.length) return exact.length === 1 ? exact[0].id : '';
    if (doi && candidates.some(entry => title && titleIdentity(entry) === title && doiIdentity(entry.values.doi))) return '';
  }
  const category = skillIdentity(incoming.values.category || '');
  const matchByTitle = candidates.filter(entry => {
    const existingCategory = skillIdentity(entry.values.category || '');
    return title && titleIdentity(entry) === title && (incoming.kind !== 'skill' || !category || !existingCategory || category === existingCategory);
  });
  const link = identity(incoming.values.link);
  const matchByLink = incoming.kind === 'project' && link ? candidates.filter(entry => identity(entry.values.link) === link) : [];
  const matches = [...new Set([...matchByTitle, ...matchByLink])];
  if (matches.length > 1) return '';
  if (matches.length === 1) {
    const existing = matches[0];
    if (isSupplement(incoming.kind)) return existing.id;
    const distinguishingKey = incoming.kind === 'internship' ? 'role' : incoming.kind === 'education' ? 'major' : 'link';
    const before = identity(existing.values[distinguishingKey]);
    const after = identity(incoming.values[distinguishingKey]);
    if (before && after && before !== after) return '';
    const savedDate = normalizeDate(existing.values.startDate || '');
    const importedDate = normalizeDate(incoming.values.startDate || '');
    if (incoming.kind !== 'project' && savedDate && importedDate
      && !savedDate.startsWith(importedDate) && !importedDate.startsWith(savedDate)) return '';
    return existing.id;
  }
  if (!title) return '';
  // A changed title alone might be a rename. Distinct titles AND links identify a new project.
  if (incoming.kind === 'project' && candidates.length && !(link && candidates.every(entry => identity(entry.values.link)))) return '';
  return 'new';
}

/** Reuse an existing internship as a parent without proposing any edits to it. */
export function missingProjectDraft(profile: Profile, draft: ImportDraft): ImportDraft {
  const entries: Incoming[] = [];
  const parents = new Map<string, Entry>();
  for (const item of draft.entries) {
    if (item.kind !== 'internship') continue;
    const id = defaultDestination(item, profile.entries);
    const match = profile.entries.find(entry => entry.id === id);
    if (match) parents.set(item.id, match);
  }
  for (const project of draft.entries) {
    if (project.kind !== 'project' || project.targetId) continue;
    const parent = project.parentId ? parents.get(project.parentId) : undefined;
    if (project.parentId && !parent) continue;
    if (defaultDestination(project, profile.entries, parent?.id) !== 'new') continue;
    if (parent && project.parentId && !entries.some(item => item.id === project.parentId)) {
      entries.push({ kind: 'internship', id: project.parentId, targetId: parent.id, values: { company: parent.values.company }, source: '' });
    }
    entries.push(project);
  }
  return { personal: {}, entries };
}

export function proposedValues(incoming: Incoming, existing?: Entry): Values {
  const values = { ...incoming.values };
  if (incoming.targetId && existing?.values.description && values.description) {
    const before = existing.values.description.split('\n');
    const known = new Set(before.map(line => identity(line)));
    const additions = values.description.split('\n').filter(line => identity(line) && !known.has(identity(line)));
    values.description = [...before, ...additions].join('\n');
  }
  return values;
}

export function acceptImport(profile: Profile, draft: ImportDraft, personalKeys: string[], choices: Record<string, ReviewChoice>): Profile {
  const next = structuredClone(profile);
  for (const key of personalKeys) if (draft.personal[key]) {
    if (next.personal[key] !== draft.personal[key] && (key === 'research' || key === 'skills')) delete next.reviewedLegacy?.[key];
    next.personal[key] = draft.personal[key];
  }
  const reviewed = new Set(draft.legacy ? next.reviewedLegacy?.[draft.legacy] : []);
  const destinations = new Map<string, string>();
  const ordered = [...draft.entries.filter(item => !item.parentId), ...draft.entries.filter(item => item.parentId)];
  for (const item of ordered) {
    const choice = choices[item.id];
    if (!choice?.destination || choice.destination === 'skip') continue;
    const parentId = item.parentId ? destinations.get(item.parentId) : item.targetId ? next.entries.find(entry => entry.id === item.targetId)?.parentId : undefined;
    if (item.parentId && !parentId) continue;
    const target = next.entries.find(entry => entry.id === choice.destination && entry.kind === item.kind && entry.parentId === parentId);
    if (target) destinations.set(item.id, target.id);
    const changes = Object.fromEntries(Object.entries(proposedValues(item, target)).filter(([key]) => choice.accepted.includes(key)));
    if (draft.legacy && (target || (choice.destination === 'new' && changes[entryTitleKeys[item.kind]]))) reviewed.add(legacyIdentity(item));
    if (!Object.keys(changes).length) continue;
    if (target) {
      target.values = { ...target.values, ...changes };
      continue;
    }
    if (choice.destination === 'new' && changes[entryTitleKeys[item.kind]]) {
      const equivalent = next.entries.find(entry => entry.id === item.id || (entry.kind === item.kind && entry.parentId === parentId
        && Object.keys(entry.values).length === Object.keys(changes).length && Object.entries(changes).every(([key, value]) => entry.values[key] === value)));
      if (!equivalent) next.entries.push({ id: item.id, kind: item.kind, ...(parentId ? { parentId } : {}), values: changes });
      destinations.set(item.id, equivalent?.id ?? item.id);
    }
  }
  if (draft.legacy && reviewed.size) next.reviewedLegacy = { ...next.reviewedLegacy, [draft.legacy]: [...reviewed] };
  return next;
}

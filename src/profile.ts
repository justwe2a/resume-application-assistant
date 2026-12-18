export type ExperienceKind = 'education' | 'internship' | 'project';
export type SupplementKind = 'publication' | 'skill';
export const extraKinds = ['language', 'competition', 'scholarship', 'certificate', 'patent', 'conference', 'campus'] as const;
export type ExtraKind = typeof extraKinds[number];
export type Kind = ExperienceKind | SupplementKind | ExtraKind | 'custom';
export type LegacyKey = 'research' | 'skills';
export type Values = Record<string, string>;
export type Entry = { id: string; kind: Kind; parentId?: string; values: Values };
export type Profile = { personal: Values; entries: Entry[]; reviewedLegacy?: Partial<Record<LegacyKey, string[]>> };
export type Archive = { revision: number; profile: Profile; canUndoRepair?: boolean };
export type Incoming = { id: string; kind: Kind; parentId?: string; targetId?: string; values: Values; source: string };
export type ImportDraft = { personal: Values; entries: Incoming[]; legacy?: LegacyKey };
export type ReviewChoice = { destination: string; accepted: string[] };

type Field = { key: string; label: string; multiline?: boolean; hint?: string; choices?: string[]; group?: string };
export const conversationLevels = ['熟练', '日常会话'] as const;
export const fields: Record<Kind | 'personal', Field[]> = {
  personal: [
    { key: 'name', label: '姓名' }, { key: 'phone', label: '手机' }, { key: 'email', label: '邮箱' },
    { key: 'englishName', label: '英文姓名' }, { key: 'birthDate', label: '出生日期', hint: 'YYYY-MM-DD' },
    { key: 'city', label: '现居城市' }, { key: 'portfolio', label: '作品集链接' }, { key: 'github', label: 'GitHub 链接' },
    { key: 'gender', label: '性别' }, { key: 'phoneCode', label: '手机国际区号', hint: '仅填区号，如 +86' },
    { key: 'summary', label: '自我评价', multiline: true },
    { key: 'idCountry', label: '证件签发国家/地区', group: '证件与联系信息' }, { key: 'idType', label: '证件类型', group: '证件与联系信息' },
    { key: 'nativePlace', label: '籍贯', hint: '如 江苏省南京市', group: '证件与联系信息' },
    { key: 'nationality', label: '国籍（地区）', group: '证件与联系信息' },
    { key: 'hometown', label: '家乡', hint: '按实际家乡城市填写', group: '证件与联系信息' },
    { key: 'ethnicity', label: '民族', hint: '按本人实际情况填写', group: '证件与联系信息' },
    { key: 'idNumber', label: '身份证号', hint: '选填，保存后参与一键填写', group: '证件与联系信息' },
    { key: 'wechat', label: '微信号', group: '证件与联系信息' }, { key: 'linkedin', label: 'LinkedIn链接', group: '证件与联系信息' },
    { key: 'targetRole', label: '意向岗位', group: '求职意向' }, { key: 'targetCity', label: '期望工作城市', group: '求职意向' },
    { key: 'secondCity', label: '第二意向工作地', group: '求职意向' },
    { key: 'allowLocationChange', label: '是否接受工作地变更', choices: ['是', '否'], group: '求职意向' },
    { key: 'allowRoleChange', label: '是否服从岗位调配', choices: ['是', '否'], group: '求职意向' },
    { key: 'availableDate', label: '最早到岗时间', group: '求职意向' }, { key: 'internDuration', label: '可实习时长', group: '求职意向' },
    { key: 'daysPerWeek', label: '每周可实习天数', group: '求职意向' }, { key: 'hobbies', label: '兴趣爱好', group: '求职意向' },
    { key: 'research', label: '科研成果', multiline: true }, { key: 'skills', label: '专业技能', multiline: true },
    { key: 'resumeNotes', label: '其他简历资料', multiline: true },
  ],
  education: [
    { key: 'school', label: '学校' }, { key: 'major', label: '专业' }, { key: 'department', label: '院系' },
    { key: 'level', label: '学历', hint: '如 硕士研究生' }, { key: 'degree', label: '学位', hint: '如 工学硕士' },
    { key: 'startDate', label: '入学时间', hint: 'YYYY-MM' }, { key: 'endDate', label: '毕业时间', hint: 'YYYY-MM' },
    { key: 'gpa', label: 'GPA', hint: '保留量制，如 3.8/4.0' },
    { key: 'duration', label: '学制年限', hint: '如 3 年' }, { key: 'researchDirection', label: '研究方向' },
    { key: 'advisor', label: '导师姓名' }, { key: 'rank', label: '成绩排名', hint: '按实际或网站提供的区段填写' },
    { key: 'schoolCountry', label: '院校所在国家/地区' }, { key: 'schoolProvince', label: '院校所在省份' },
    { key: 'schoolCity', label: '院校所在城市' }, { key: 'studyMode', label: '学习形式', hint: '全日制或非全日制' },
    { key: 'educationType', label: '学历类型（含招生方式）', hint: '按实际填写，如统招全日制或自考' },
    { key: 'keyLab', label: '是否国家重点实验室', choices: ['是', '否'] }, { key: 'labLevel', label: '实验室级别' }, { key: 'labName', label: '实验室名称' },
    { key: 'cadre', label: '是否学生干部', choices: ['是', '否'] }, { key: 'cadreRole', label: '学生干部职务' },
    { key: 'courses', label: '主修课程', multiline: true },
  ],
  internship: [
    { key: 'company', label: '公司' }, { key: 'role', label: '岗位' }, { key: 'department', label: '部门' },
    { key: 'startDate', label: '开始时间', hint: 'YYYY-MM' }, { key: 'endDate', label: '结束时间', hint: 'YYYY-MM 或 至今' },
    { key: 'city', label: '工作城市' }, { key: 'industry', label: '所属行业' },
    { key: 'description', label: '实习职责与成果', multiline: true },
  ],
  project: [
    { key: 'name', label: '项目名称' }, { key: 'role', label: '项目角色' }, { key: 'version', label: '版本' },
    { key: 'startDate', label: '开始时间', hint: 'YYYY-MM' }, { key: 'endDate', label: '结束时间', hint: 'YYYY-MM 或 至今' },
    { key: 'stack', label: '技术栈' }, { key: 'link', label: '项目链接' },
    { key: 'description', label: '项目描述与成果', multiline: true },
    { key: 'responsibilities', label: '项目职责', multiline: true },
  ],
  publication: [
    { key: 'title', label: '论文题目' }, { key: 'venue', label: '期刊或会议' },
    { key: 'status', label: '发表状态' }, { key: 'contributor', label: '作者身份' },
    { key: 'publishedDate', label: '发表日期', hint: '仅填写已知的实际发表日期' },
    { key: 'period', label: '研究起止时间' }, { key: 'doi', label: 'DOI' },
    { key: 'paperLink', label: '论文链接' }, { key: 'impactFactor', label: '影响因子' },
    { key: 'description', label: '研究内容与贡献', multiline: true },
  ],
  skill: [
    { key: 'skillName', label: '技能名称' }, { key: 'category', label: '技能分类' },
    { key: 'proficiency', label: '熟练程度' }, { key: 'description', label: '使用场景或经验', multiline: true },
  ],
  language: [
    { key: 'language', label: '语言名称' }, { key: 'proficiency', label: '熟练程度' },
    { key: 'certificate', label: '证书' }, { key: 'score', label: '成绩' },
    { key: 'examDate', label: '考试时间' },
  ],
  competition: [
    { key: 'name', label: '竞赛名称' }, { key: 'scope', label: '奖项级别' },
    { key: 'grade', label: '奖项等级' }, { key: 'awardDate', label: '获奖时间' },
    { key: 'issuer', label: '颁发单位' }, { key: 'description', label: '获奖项目概述', multiline: true },
  ],
  scholarship: [
    { key: 'name', label: '奖学金名称' }, { key: 'scope', label: '奖学金级别' },
    { key: 'grade', label: '奖项等级' }, { key: 'awardDate', label: '获奖时间' },
    { key: 'issuer', label: '颁发单位' }, { key: 'description', label: '获奖说明', multiline: true },
  ],
  certificate: [
    { key: 'name', label: '证书名称' }, { key: 'issuer', label: '发证机构' },
    { key: 'issueDate', label: '获得时间' }, { key: 'expiryDate', label: '有效期至' },
    { key: 'grade', label: '证书等级' },
  ],
  patent: [
    { key: 'name', label: '专利名称' }, { key: 'number', label: '专利号' },
    { key: 'type', label: '专利类型' }, { key: 'status', label: '专利状态' },
    { key: 'contributor', label: '发明人排序' }, { key: 'applicationDate', label: '申请日期' },
    { key: 'grantDate', label: '授权日期' }, { key: 'description', label: '专利简介', multiline: true },
  ],
  conference: [
    { key: 'name', label: '会议名称' }, { key: 'role', label: '参会身份' },
    { key: 'city', label: '会议地点' }, { key: 'startDate', label: '参会时间' },
    { key: 'endDate', label: '结束时间' }, { key: 'description', label: '参会内容', multiline: true },
  ],
  campus: [
    { key: 'name', label: '组织名称' }, { key: 'role', label: '担任职务' },
    { key: 'startDate', label: '开始时间' }, { key: 'endDate', label: '结束时间' },
    { key: 'description', label: '活动描述', multiline: true },
  ],
  custom: [
    { key: 'label', label: '网页字段名称' }, { key: 'host', label: '网站域名' },
    { key: 'answer', label: '填写内容', multiline: true },
  ],
};

export const kindLabels: Record<Kind, string> = {
  education: '教育经历', internship: '实习经历', project: '项目经历', publication: '论文成果', skill: '技能',
  language: '语言情况', competition: '竞赛奖项', scholarship: '奖学金', certificate: '资格证书',
  patent: '发明专利', conference: '学术会议', campus: '校园经历', custom: '网站专属字段',
};
export const supplementLabels = { research: '科研成果', skills: '专业技能', resumeNotes: '其他简历资料' };
export const legacyKeys = { publication: 'research', skill: 'skills' } as const;
export const entryTitleKeys = Object.fromEntries(Object.entries(fields).map(([kind, list]) => [kind, list[0].key])) as Record<Kind, string>;
export const emptyArchive: Archive = { revision: 0, profile: { personal: {}, entries: [] } };

export function titleOf(entry: Pick<Entry, 'kind' | 'values'>) {
  return entry.values[entryTitleKeys[entry.kind]] || kindLabels[entry.kind];
}

export function isKind(value: unknown): value is Kind {
  return typeof value === 'string' && Object.hasOwn(kindLabels, value);
}

export function isExtra(value: unknown): value is ExtraKind {
  return extraKinds.some(kind => kind === value);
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
  return Object.fromEntries(fields[kind].flatMap(({ key, choices }) => {
    const raw = object[key];
    return typeof raw === 'string' && raw.trim() && (!choices || choices.includes(raw.trim())) ? [[key, raw.trim()]] : [];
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
  // An old or incomplete parent reference must not erase a project during the next save.
  for (const entry of entries) if (entry.parentId && !internships.has(entry.parentId)) delete entry.parentId;
  return { personal, entries, ...(Object.keys(reviewedLegacy).length ? { reviewedLegacy } : {}) };
}

export function removeEntry(profile: Profile, id: string): Profile {
  return { ...profile, entries: profile.entries.filter(entry => entry.id !== id && entry.parentId !== id) };
}

function identity(text = '') {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

export function examIdentity(text = '') {
  const key = identity(text);
  for (const [number, han] of [['4','四'], ['6','六']]) {
    const cet = 'cet' + number;
    const level = '(' + han + '|' + number + ')级';
    const chinese = '(?:大学)?英语' + level + '(?:考试)?';
    if (new RegExp('^(?:' + level + '|' + chinese + '(?:' + cet + ')?|' + cet + '(?:' + chinese + ')?)$').test(key)) return cet;
  }
  if (/^(?:英语)?专业(?:四|4)级$|^专四$/.test(key)) return 'tem4';
  if (/^(?:英语)?专业(?:八|8)级$|^专八$/.test(key)) return 'tem8';
  if (key === '雅思') return 'ielts';
  if (key === '托福') return 'toefl';
  return key;
}

export const manualPersonalKeys = ['nativePlace', 'ethnicity', 'idNumber'];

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
  if (incoming.kind === 'internship' && matchByTitle.length) {
    // Require both ends of the period before tolerating a differently worded job title.
    const dates = ['startDate', 'endDate'];
    const periods = matchByTitle.filter(entry => dates.every(key => {
      const date = normalizeDate(incoming.values[key] || '');
      return (/^\d{4}-\d{2}(?:-\d{2})?$/.test(date) || date === '至今') && date === normalizeDate(entry.values[key] || '');
    }));
    if (periods.length === 1) return periods[0].id;
  }
  if (incoming.kind === 'language' && incoming.values.certificate) {
    const matching = matchByTitle.filter(entry => examIdentity(entry.values.certificate) === examIdentity(incoming.values.certificate));
    if (matching.length) return matching.length === 1 ? matching[0].id : '';
  }
  const matchByLink = incoming.kind === 'project' && link ? candidates.filter(entry => identity(entry.values.link) === link) : [];
  const matches = [...new Set([...matchByTitle, ...matchByLink])];
  if (matches.length > 1) return '';
  if (matches.length === 1) {
    const existing = matches[0];
    if (isSupplement(incoming.kind)) return existing.id;
    if (isExtra(incoming.kind)) {
      const key = incoming.kind === 'language' ? 'certificate' : incoming.kind === 'patent' ? 'number' : incoming.kind === 'certificate' ? 'issueDate' : 'awardDate';
      if (incoming.values[key] && existing.values[key] && identity(incoming.values[key]) !== identity(existing.values[key])) return 'new';
    }
    const distinguishingKey = incoming.kind === 'internship' ? 'role' : incoming.kind === 'education' ? 'major' : 'link';
    const before = identity(existing.values[distinguishingKey]);
    const after = identity(incoming.values[distinguishingKey]);
    if (before && after && before !== after) return '';
    if (incoming.kind === 'internship' && incoming.values.endDate && existing.values.endDate &&
        normalizeDate(incoming.values.endDate) !== normalizeDate(existing.values.endDate)) return '';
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

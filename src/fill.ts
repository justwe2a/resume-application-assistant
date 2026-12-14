import { doiIdentity, isSupplement, skillIdentity, titleOf, type Entry, type Kind, type Profile, type SupplementKind } from './profile.ts';
import type { FillItem } from './messages.ts';
import { formatSupplement, type SupplementSelection } from './supplements.ts';

export type Option = { label: string; value: string };
export type WidgetKind = 'aui-select' | 'aui-date' | 'aui-linked-select' | 'aui-radio';
export type ScannedField = {
  id: string; label: string; name: string; autocomplete: string; type: string; context: string; kind?: Kind;
  groupId: string; formId: string; current: string; required: boolean; blocked: boolean; options?: Option[]; maxLength: number; widget?: WidgetKind;
};
export type FillAction = { id: string; value: string; key?: string };
export type Scan = { scanId: string; fields: ScannedField[]; pageHint: boolean; skippedFrames: number };

function normalized(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

const alias = (rules: Record<string, string>) => new Map(Object.entries(rules).flatMap(([key, labels]) => labels.split('|').map(label => [normalized(label), key] as const)));
const common = alias({
  name: '姓名|中文姓名|候选人姓名|真实姓名|全名|name|full name|candidate name',
  englishName: '英文姓名|英文名|english name', phone: '手机|手机号|手机号码|移动电话|移动电话号码|联系手机|联系电话|联系电话手机|联系方式手机号|phone|mobile|mobile number|telephone|tel|phone number',
  email: '邮箱|电子邮箱|电子邮件|个人邮箱|常用邮箱|邮箱地址|联系邮箱|Email|e-mail|Email address|电子邮箱地址',
  birthDate: '出生日期|出生年月|生日|date of birth|birth date|birthday|bday', age: '年龄|周岁|age',
  city: '现居地|现居城市|当前城市|目前所在城市|current city',
  portfolio: '作品集|作品集链接|个人网站|portfolio|portfolio url|personal website', github: 'GitHub|GitHub 链接|GitHub URL',
});

const rules: Record<Kind, Map<string, string>> = {
  education: alias({
    school: '学校|学校名称|学校全称|所在学校|院校|院校名称|就读院校|毕业院校|毕业学校|学校院校|大学|school|school name|university|institution',
    major: '专业|所学专业|所学专业名称|专业名称|主修专业|major|field of study', department: '院系|院系名称|就读院系|所在院系|学院|学院名称|department|faculty',
    level: '学历|最高学历|教育程度|学历层次|education level', degree: '学位|获得学位|degree|degree title',
    startDate: '入学时间|入学日期|开始日期|开始时间|start date|from',
    endDate: '毕业时间|预计毕业时间|毕业或预计毕业时间|毕业或预计毕业日期|获得毕业证或学位证时间|毕业日期|毕业年月|预计毕业日期|结束时间|结束日期|end date|graduation date|to', gpa: 'GPA|平均绩点|绩点|gpa score',
    duration: '学制|修业年限|学制年限', researchDirection: '研究方向|研究领域', advisor: '导师姓名|导师', rank: '成绩排名|学习成绩排名|专业成绩排名|年级排名',
  }),
  internship: alias({
    company: '公司|公司名称|实习单位|单位|实习公司|单位名称|企业名称|company|employer',
    role: '岗位|实习岗位|职位|职务|岗位名称|实习职位|job title|role|position', department: '部门|部门名称|department',
    startDate: '开始日期|开始时间|实习开始时间|入职时间|start date|from',
    endDate: '结束日期|结束时间|实习结束时间|离职时间|end date|to',
    description: '实习内容|实习职责|职责|实习描述|实习经历描述|工作描述|工作内容|工作职责|主要职责|job description|description|responsibilities',
  }),
  project: alias({
    name: '名称|项目名称|项目名|project name|title|name', role: '项目角色|担任角色|职责角色|角色|项目职责|role',
    version: '项目版本|版本|version', stack: '技术栈|使用技术|技术工具|technology stack|tech stack', link: '项目链接|项目地址|项目网址|project url|project link',
    startDate: '开始日期|开始时间|项目开始时间|项目开始日期|start date|from',
    endDate: '结束日期|结束时间|项目结束时间|项目结束日期|end date|to',
    description: '项目描述|项目内容|项目简介|项目成果|项目经验描述|描述|project description|description|achievements',
  }),
  publication: alias({
    title: '论文题目|论文标题|论文名称|已发表论文题目|已发表论文名称|题目|标题|名称|paper title|publication title|title',
    venue: '期刊或会议|期刊|期刊名称|会议|会议名称|刊物名称|发表刊物|发表期刊|发表会议|venue|journal|conference',
    status: '论文状态|发表状态|投稿状态|状态|publication status|status',
    contributor: '作者身份|作者角色|作者排序|署名|本人排名|author role|authorship',
    publishedDate: '发表日期|发表时间|发表年月|出版时间|出版日期|publication date|date published',
    period: '研究起止时间|研究时间|research period', doi: 'DOI|DOI 链接|数字对象标识符',
    description: '研究内容|研究工作|研究贡献|贡献|个人贡献|论文摘要|摘要|论文简介|论文描述|abstract|contribution|description',
  }),
  skill: alias({
    skillName: '技能|专业技能|技能名称|技能名|软件工具|工具名称|名称|skill|skill name',
    category: '技能分类|技能类别|技能类型|类别|skill category|category',
    proficiency: '熟练程度|掌握程度|熟练度|技能等级|proficiency|skill level',
    description: '使用场景|相关经验|使用经验|技能描述|使用场景或经验|说明|description|experience',
  }),
};

export function kindOf(text: string): Kind | undefined {
  if (/^(?:科研成果|(?:已(?:公开)?)?(?:发表|出版)(?:的)?论文(?:题目|标题|名称|信息)?|学术(?:成果|发表)|论文(?:成果|列表|信息|经历|题目|标题|名称)?|(?:academic |published )?publications?|published papers?|paper title)(?:\s*(?:[-–—#第]?\s*\d+))?$/i.test(text)) return 'publication';
  if (/^(?:专业技能|技术技能|技能(?:信息|列表|名称)?|(?:technical )?skills?|skill name)(?:\s*(?:[-–—#第]?\s*\d+))?$/i.test(text)) return 'skill';
  if (/(?:项目(?:经历|经验|信息|名称)|项目名|project\s*(?:experience|name|details)|^projects?$)/i.test(text)) return 'project';
  if (/(?:实习|internship)/i.test(text)) return 'internship';
  if (/(?:教育|就读院校|毕业院校|预计毕业|入学时间|^学历$|^学位$|^GPA$|\beducation\b|graduation date|field of study)/i.test(text)) return 'education';
}

const manualPattern = /(?:紧急联系人|紧急联络|证件|身份证|签证|验证码|密码|推荐人|内推|邮寄|家庭成员|监护人|联系人姓名|期望|到岗|实习时长|离职原因|当前薪|薪资|意向|协议|隐私|为什么|如何看待|确认邮箱|确认手机|备用电话|备用邮箱|亲属|verification|password|emergency|reference|referr|sponsor|salary|consent|search|confirm email|otp|family member|alternate|company email|business email)/i;
const autocomplete: Record<string, string> = { name: 'name', tel: 'phone', email: 'email', bday: 'birthDate' };
const notMapped = new Set(['file', 'checkbox', 'password', 'hidden', 'radio', 'search', 'color', 'range', 'time', 'datetime-local']);
const levels = alias({ bachelor: '本科|大学本科|bachelor|bachelors degree', master: '硕士研究生|研究生硕士|硕士|master|masters degree', doctor: '博士研究生|研究生博士|博士|doctorate|phd', college: '大专|专科|大学专科|associate degree' });
const proficiencies = alias({ fluent: '熟练|熟练使用|熟练掌握', familiar: '熟悉', basic: '了解', expert: '精通', mastered: '掌握' });
const statuses = alias({ review: '在审|审稿中|under review', submitted: '已投稿|submitted', accepted: '已录用|已接收|accepted', published: '已发表|已出版|published' });
const aggregateLabels = alias({
  publication: '科研成果|论文成果|论文列表|发表论文|已发表论文|学术成果|学术发表|代表性论文|论文发表情况|publications|research publications|publication summary',
  skill: '专业技能|技能特长|技能|个人技能|技术技能|技术能力|技能概述|专业技能描述|skills|technical skills|skills summary',
  both: '论文成果及专业技能|论文成果与技能|科研成果与专业技能|科研成果及专业技能|科研成果与技能|科研成果及技能|论文与技能|论文及技能|论文和技能|publications and skills|research and skills',
  generic: '补充说明|补充信息|其他说明|其他补充信息|补充资料|additional information|additional comments',
});
export const publishedScope = /已(?:公开)?发表|已出版|\bpublished (?:papers?|publications?)\b/i;
const publishedOnly = (field: ScannedField) => publishedScope.test(field.context) || publishedScope.test(field.label);

function fieldKey(field: ScannedField) {
  if (field.blocked || notMapped.has(field.type) || manualPattern.test(`${field.label} ${field.context}`)) return undefined;
  const lookup = field.kind ? rules[field.kind] : common;
  const label = normalized(field.label);
  const fieldName = normalized(field.name);
  const type = lookup.get(label) || (!label ? lookup.get(fieldName) : undefined);
  if (type || field.kind || label) return type;
  return autocomplete[field.autocomplete.split(/\s+/).at(-1) || ''];
}

export function matchingOption(options: Option[], value: string, key?: string) {
  const search = normalized(value);
  if (!search) return undefined;
  const exact = options.filter(option => option.value && option.label.trim() && !/^(?:请选择|请选择一项|please select|select an option|select\.\.\.)$/i.test(option.label.trim())
    && (normalized(option.label) === search || normalized(option.value) === search));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1 || !['level', 'duration', 'proficiency', 'status'].includes(key || '')) return undefined;
  const alternatives = options.filter(option => option.value && sameValue(key!, value, option.label));
  return alternatives.length === 1 ? alternatives[0] : undefined;
}

export function yearMonthDay(value: string) {
  const bits = value.match(/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/);
  if (!bits) return undefined;
  const year = Number(bits[1]);
  const month = bits[2] ? Number(bits[2]) : null;
  const day = bits[3] ? Number(bits[3]) : null;
  if (!year || (month !== null && (month < 1 || month > 12))) return undefined;
  if (day !== null && month !== null && (day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate())) return undefined;
  return { year, month, day };
}

function ageOf(birthDate = '', today: Date) {
  const birth = yearMonthDay(birthDate);
  if (!birth?.month || !birth.day) return '';
  const hadBirthday = today.getMonth() + 1 > birth.month || (today.getMonth() + 1 === birth.month && today.getDate() >= birth.day);
  const age = today.getFullYear() - birth.year - (hadBirthday ? 0 : 1);
  return age >= 0 ? String(age) : '';
}

function valueFor(field: ScannedField, key: string, value: string) {
  if (field.options) return matchingOption(field.options, value, key)?.value;
  if (field.widget === 'aui-date') {
    const date = yearMonthDay(value);
    return date?.month ? value : undefined;
  }
  if (field.type === 'month') return yearMonthDay(value)?.month ? value.slice(0, 7) : undefined;
  if (field.type === 'date') return yearMonthDay(value)?.day ? value : undefined;
  if (field.type === 'number' && !/^-?\d+(?:\.\d+)?$/.test(value)) return undefined;
  if (field.type === 'email' && !/^[^\s@]+@[^\s@]+$/.test(value)) return undefined;
  if (field.type === 'url' && key === 'doi' && /^10\.\d{4,9}\/\S+$/i.test(doiIdentity(value))) return 'https://doi.org/' + doiIdentity(value);
  if (field.type === 'url' && !/^https?:\/\//i.test(value)) return undefined;
  if (key === 'phone' && /^[+\d\s-]+$/.test(value)) {
    const compact = value.replace(/[\s-]+/g, '');
    return compact.length <= 11 || field.maxLength !== 11 ? compact : /^\+861\d{10}$/.test(compact) ? compact.slice(3) : undefined;
  }
  return value;
}

function sameValue(key: string, expected: string, actual: string) {
  if (key === 'skillName' || key === 'aggregate') return !!expected && skillIdentity(expected) === skillIdentity(actual);
  if (key === 'doi') return !!expected && doiIdentity(expected) === doiIdentity(actual);
  if (normalized(expected) === normalized(actual)) return true;
  if (key === 'level') return levels.has(normalized(expected)) && levels.get(normalized(expected)) === levels.get(normalized(actual));
  if (key === 'proficiency') return proficiencies.has(normalized(expected)) && proficiencies.get(normalized(expected)) === proficiencies.get(normalized(actual));
  if (key === 'status') return statuses.has(normalized(expected)) && statuses.get(normalized(expected)) === statuses.get(normalized(actual));
  if (key === 'duration') {
    const years = (value: string) => value.normalize('NFKC').trim().match(/^(\d+(?:\.\d+)?)\s*年?$/)?.[1];
    const duration = years(expected);
    return !!duration && duration === years(actual);
  }
  if (key.endsWith('Date')) {
    const date = (value: string) => yearMonthDay(value.trim().replace(/[./]/g, '-'));
    const a = date(expected);
    const b = date(actual);
    return !!a?.month && !!b?.month && a.year === b.year && a.month === b.month && (!a.day || !b.day || a.day === b.day);
  }
  return false;
}

type Aggregate = SupplementKind | 'both' | 'generic';
type MappedField = ScannedField & { key?: string; aggregate?: Aggregate };
const anchorKeys: Record<Kind, string[]> = {
  education: ['school', 'major', 'startDate'], internship: ['company', 'role', 'startDate'], project: ['name', 'startDate'],
  publication: ['title', 'doi'], skill: ['skillName'],
};

function allowedInGroup(record: Entry, group: ScannedField[]) {
  return record.kind !== 'publication' || !group.some(publishedOnly)
    || statuses.get(normalized(record.values.status || '')) === 'published' || !!record.values.publishedDate && !record.values.status;
}

function matchRows(kind: Kind, groups: MappedField[][], records: Entry[]) {
  const ordered = records.filter(record => record.kind === kind);
  const anchor = anchorKeys[kind];
  const assigned = new Map<MappedField[], Entry>();
  const taken = new Set<string>();
  for (const group of groups) {
    const keys = group.flatMap(field => field.key ? [field.key] : []);
    if (new Set(keys).size !== keys.length) continue;
    const anchors = group.filter(field => field.key && (anchor.includes(field.key) || (kind === 'education' && field.key === 'level')) && field.current.trim());
    if (!anchors.length) continue;
    const matches = (record: Entry, field: MappedField) => {
      const value = field.options?.find(option => option.value === field.current)?.label || field.current;
      return sameValue(field.key!, record.values[field.key!] || '', value);
    };
    let options = ordered.filter(record => allowedInGroup(record, group) && anchors.every(field => matches(record, field)));
    const academicIdentity = kind === 'education' ? anchors.filter(field => ['school', 'major', 'level'].includes(field.key!)) : [];
    if (academicIdentity.some(field => field.key === 'school') && academicIdentity.length >= 2) {
      const bySchool = ordered.filter(record => academicIdentity.every(field => matches(record, field)));
      if (bySchool.length === 1) options = bySchool;
    }
    if (options.length === 1 && !taken.has(options[0].id)) {
      assigned.set(group, options[0]);
      taken.add(options[0].id);
    }
  }
  const unfilled = kind === 'publication' ? [...groups].sort((a, b) => Number(b.some(publishedOnly)) - Number(a.some(publishedOnly))) : groups;
  for (const group of unfilled) {
    const keys = group.flatMap(field => field.key ? [field.key] : []);
    if (new Set(keys).size !== keys.length) {
      continue;
    }
    if (assigned.has(group) || group.some(field => field.current.trim())) continue;
    const record = ordered.find(candidate => !taken.has(candidate.id) && allowedInGroup(candidate, group));
    if (record) {
      assigned.set(group, record);
      taken.add(record.id);
    }
  }
  return assigned;
}

function aggregateOf(field: ScannedField, allowGeneric: boolean) {
  if (field.type !== 'textarea' || field.blocked || (field.kind && !isSupplement(field.kind)) || manualPattern.test(field.label + ' ' + field.context)) return undefined;
  const kind = aggregateLabels.get(normalized(field.label)) as Aggregate | undefined;
  return kind === 'generic' && !allowGeneric ? undefined : kind;
}

export function makeFillPlan(scan: Scan, profile: Profile, today = new Date(), selection?: SupplementSelection) {
  const mapped: MappedField[] = scan.fields.map(field => {
    const aggregate = aggregateOf(field, selection?.allowGeneric === true);
    return { ...field, key: aggregate ? 'aggregate' : fieldKey(field), aggregate };
  });
  const forms = new Map<string, MappedField[]>();
  for (const field of mapped) {
    if (!forms.has(field.formId)) forms.set(field.formId, []);
    forms.get(field.formId)!.push(field);
  }
  const actions: FillAction[] = [];
  const items: FillItem[] = [];
  const selectedIds = selection && new Set(selection.ids);
  const records = profile.entries.filter(entry => !isSupplement(entry.kind) || !selectedIds || selectedIds.has(entry.id));
  const supplements = records.filter(entry => isSupplement(entry.kind));
  const coverage = new Map<string, string[]>();
  const eligibleForms = [...forms.values()].filter(pageFields => {
    const hasCareer = pageFields.some(field => field.key && (field.kind || field.aggregate && field.aggregate !== 'generic'));
    const names = pageFields.some(field => !field.kind && field.key === 'name');
    const contact = pageFields.some(field => !field.kind && (field.key === 'phone' || field.key === 'email'));
    return hasCareer || (scan.pageHint && (names && contact || pageFields.some(field => field.aggregate === 'generic')));
  });
  const resolved = new Map<string, Entry>();
  const hasRows = new Set<Kind>();
  const rowId = (kind: Kind, groupId: string) => kind + ':' + groupId;
  for (const kind of ['education', 'internship', 'project', 'publication', 'skill'] as const) {
    const groups = new Map<string, MappedField[]>();
    for (const pageFields of eligibleForms) {
      for (const field of pageFields.filter(item => item.kind === kind && item.key && !item.aggregate)) {
        if (!groups.has(field.groupId)) groups.set(field.groupId, []);
        groups.get(field.groupId)!.push(field);
      }
    }
    const rows = [...groups.values()].filter(group => !isSupplement(kind) || group.some(field => anchorKeys[kind].includes(field.key!)));
    if (rows.length) hasRows.add(kind);
    for (const [group, entry] of matchRows(kind, rows, records)) resolved.set(rowId(kind, group[0].groupId), entry);
  }
  const aggregateFields = eligibleForms.flat().filter(field => field.aggregate);
  const aggregateEntries = new Map<string, Entry[]>();
  const ambiguous = new Set<string>();
  for (const kind of ['publication', 'skill'] as const) {
    if (hasRows.has(kind)) continue;
    for (const category of [kind, 'both', 'generic'] as const) {
      const matches = aggregateFields.filter(field => field.aggregate === category);
      if (!matches.length) continue;
      if (matches.length > 1) matches.forEach(field => ambiguous.add(field.id));
      else {
        const field = matches[0];
        const list = aggregateEntries.get(field.id) || [];
        list.push(...supplements.filter(entry => entry.kind === kind && allowedInGroup(entry, [field])));
        aggregateEntries.set(field.id, list);
      }
      break;
    }
  }
  for (const pageFields of eligibleForms) {
    const labelCount = new Map<string, number>();
    for (const field of pageFields) if (!field.kind && field.key && !field.aggregate) labelCount.set(field.key, (labelCount.get(field.key) || 0) + 1);
    for (const field of pageFields) {
      const { key } = field;
      if (!key && !field.required) continue;
      const label = field.label || field.name || '未命名字段';
      if (field.aggregate && !ambiguous.has(field.id) && !aggregateEntries.has(field.id)) continue;
      const entry = field.kind && !field.aggregate ? resolved.get(rowId(field.kind, field.groupId)) : undefined;
      const item: FillItem = { id: field.id, label: entry ? `${titleOf(entry)} · ${label}` : label, required: field.required, status: 'pending', detail: '请手动填写' };
      items.push(item);
      const values = entry?.values || (field.kind ? {} : profile.personal);
      const combined = aggregateEntries.get(field.id);
      const value = key === 'aggregate' ? formatSupplement(combined || []) : key === 'age' ? ageOf(values.birthDate, today) : key ? values[key] : undefined;
      const covered = combined ? combined.map(entry => entry.id) : key && entry && isSupplement(entry.kind) && anchorKeys[entry.kind].includes(key) ? [entry.id] : [];
      if (ambiguous.has(field.id) && !combined?.length) { item.detail = '找到多个同类文本框，请手动选择填写位置'; continue; }
      if (field.current.trim()) {
        const shown = field.options?.find(option => option.value === field.current)?.label || field.current;
        if ((entry || combined) && key && value && !sameValue(key, value, shown)) item.detail = '网页已有值与档案不同，请核对';
        else { item.status = 'existing'; item.detail = '网页已有值'; }
        if (value && covered.length && key && sameValue(key, value, shown)) coverage.set(field.id, covered);
        continue;
      }
      if (!key) {
        if (field.widget === 'aui-linked-select') item.detail = '网站使用联动下拉，请逐级选择';
        else if (field.widget === 'aui-radio') item.detail = '这项需要你确认并选择';
        else if (!field.blocked && !notMapped.has(field.type) && !manualPattern.test(label)) item.detail = '档案尚未支持此字段，请手动填写';
        continue;
      }
      if (!field.aggregate && ((field.kind && !entry) || (!field.kind && (labelCount.get(key) || 0) > 1))) { item.detail = '请核对字段与经历的对应关系'; continue; }
      if (!value) { item.detail = field.aggregate ? '没有可填入这里的已选条目' : '档案缺少对应信息'; continue; }
      const formatted = valueFor(field, key, value);
      if (field.aggregate && field.maxLength > -1 && value.length > field.maxLength) {
        item.detail = '所选条目共 ' + value.length + ' 字符，网页上限 ' + field.maxLength + '。请减少勾选后重试';
        continue;
      }
      if (!formatted || (field.maxLength > -1 && formatted.length > field.maxLength)) {
        item.detail = key === 'endDate' && value === '至今' ? '档案为「至今」，请补充预计毕业或结束时间' : '请核对网站选项或填写格式';
        continue;
      }
      actions.push({ id: field.id, value: formatted, ...(field.widget ? { key } : {}) });
      if (covered.length) coverage.set(field.id, covered);
      item.detail = '正在验证写入结果';
    }
  }
  const relevant = supplements.filter(entry => hasRows.has(entry.kind) || aggregateFields.some(field => [entry.kind, 'both', 'generic'].includes(field.aggregate!)));
  return { actions, items, coverage, supplements: relevant };
}

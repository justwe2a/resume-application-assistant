import { conversationLevels, doiIdentity, entryTitleKeys, examIdentity, extraKinds, fields, kindLabels, isSupplement, skillIdentity, titleOf, type Entry, type Kind, type Profile, type SupplementKind } from './profile.ts';
import type { Addition, FillItem } from './messages.ts';
import { generalAward } from './repeat.ts';
import { locationKey, samePlace } from './locations.ts';
import { formatSupplement, type SupplementSelection } from './supplements.ts';

import { displayDate, formatDate, phonePrefix, studyMode, yearMonthDay } from './formats.ts';
export { yearMonthDay } from './formats.ts';

export type Option = { label: string; value: string };
export type WidgetKind = 'menu-select' | 'aui-select' | 'aui-date' | 'aui-linked-select' | 'aui-radio' | 'choice' | 'period' | 'year';
export type ScannedField = {
  id: string; label: string; name: string; autocomplete: string; type: string; context: string; kind?: Kind;
  groupId: string; formId: string; current: string; required: boolean; blocked: boolean; options?: Option[]; maxLength: number; widget?: WidgetKind; linked?: string[]; mask?: string;
  validation?: 'locked' | 'invalid';
  contactSection?: string;
};
export type FillAction = { id: string; value: string; key?: string; path?: string[] };
export type Scan = { host?: string; origin?: string; scanId: string; fields: ScannedField[]; pageHint: boolean; skippedFrames: number; hasEdit?:boolean; adders?: Partial<Record<Kind,string>>; emptySections?:Kind[]; combinedAwards?:boolean };

function normalized(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

const alias = (rules: Record<string, string>) => new Map(Object.entries(rules).flatMap(([key, labels]) => labels.split('|').map(label => [normalized(label), key] as const)));
const common = alias({
  nationality: '国籍|国籍（地区）|国籍/地区|nationality|citizenship',
  hometown: '家乡|家乡城市|故乡|hometown|home town',
  nativePlace: '籍贯|本人籍贯|籍贯省市|籍贯所在省份|籍贯省份|place of origin|native place',
  ethnicity: '民族|本人民族|民族名称|ethnicity|ethnic group',
  idNumber: '身份证号|身份证号码|本人身份证号|居民身份证号码|居民身份证号|中华人民共和国居民身份证号码|证件号码|证件号',
  gender: '性别|本人性别|gender|sex', phoneCode: '手机国际区号|国际区号|手机区号|country calling code',
  idCountry: '证件签发国家/地区|证件签发地区|证件签发国家|证件签发国|证件签发地国家或地区|签发国家/地区', idType: '证件类型|证件种类|证件类别|证件名称',
  summary: '自我评价|个人评价|个人简介|自我介绍|个人总结|个人优势|个人描述|professional summary|about me|personal statement',
  hobbies: '兴趣爱好|业余爱好|爱好|hobbies|interests', wechat: '微信号|微信|wechat|wechat id', linkedin: 'LinkedIn|LinkedIn链接|LinkedIn URL|LinkedIn profile',
  secondCity: '第二意向工作地|第二意向城市|第二意向工作地点|第二志愿工作地点|意向工作地2',
  allowLocationChange: '是否接受工作地变更|是否接受工作地点变更', allowRoleChange: '是否服从岗位调配|是否接受岗位调剂|是否服从岗位调剂',
  targetCity: '目标工作城市|第一意向工作地|第一意向城市|第一意向工作地点|第一志愿工作地点|意向工作地1|期望工作城市|意向工作城市|期望工作地点|意向城市|意向工作地|期望城市|preferred location',
  targetRole: '期望职位|应聘职位|应聘岗位|目标职位|意向岗位|求职意向|期望岗位|desired position|preferred role',
  availableDate: '可到岗时间|到岗时间|最早到岗时间|预计到岗时间|可入职时间|可以实习入职时间|earliest start date|available from',
  internDuration: '可以实习的时长|可实习时长|实习时长|可实习时间长度|实习周期|internship duration', daysPerWeek: '每周可实习天数|每周实习天数|每周出勤天数|days per week',
  name: '姓名|中文姓名|候选人姓名|真实姓名|全名|name|full name|candidate name',
  englishName: '英文姓名|英文名|english name', phone: '手机|手机号|手机号码|移动电话|移动电话号码|联系手机|联系电话|联系电话手机|联系方式手机号|phone|mobile|mobile number|telephone|tel|phone number',
  email: '邮箱|电子邮箱|电子邮件|个人邮箱|常用邮箱|邮箱地址|联系邮箱|Email|e-mail|Email address|电子邮箱地址',
  birthDate: '出生日期|出生年月|生日|date of birth|birth date|birthday|bday', age: '年龄|周岁|age',
  city: '现居地|现居城市|当前城市|目前所在城市|居住城市|当前居住城市|current city',
  portfolio: '作品集|作品集链接|个人网站|portfolio|portfolio url|personal website', github: 'GitHub|GitHub 链接|GitHub URL',
});

const awardAliases = {
  scope: '奖项级别|获奖级别|竞赛级别|比赛级别|奖学金级别|award level', grade: '奖项等级|奖项名次|获奖等级|获奖名次|奖学金等级|名次|award grade',
  awardDate: '获奖时间|获奖日期|获得时间|获奖年月|获奖月份|获奖年份|获奖年度|颁发年份|award year|year awarded|award date|date received', issuer: '颁发单位|颁奖单位|主办单位|颁发机构|issuer',
  description: '获奖项目概述|获奖说明|获奖描述|奖项描述|竞赛描述|荣誉描述|荣誉说明|荣誉详情|奖项简介|获奖详情|描述|description',
};
const rules: Record<Kind, Map<string, string>> = {
  language: alias({
    language: '语言名称|语言|语种|外语语种|外语名称|语言类型|外语类型|语言种类|language|language name',
    proficiency: '熟练程度|语言水平|掌握程度|精通程度|语言熟练程度|proficiency|language proficiency',
    certificate: '证书|证书名称|考试名称|语言证书|外语证书|考试类型|语言考试|外语考试|certificate|test name|language test',
    score: '成绩|分数|考试成绩|考试分数|证书成绩|score|test score', examDate: '考试时间|考试日期|test date',
  }),
  competition: alias({ ...awardAliases, name: '竞赛名称|赛事名称|比赛名称|奖项名称|获奖名称|荣誉名称|获奖项目|获奖项目名称|奖项|竞赛奖项名称|competition name|award name|award title' }),
  scholarship: alias({ ...awardAliases, name: '奖学金名称|奖项名称|获奖名称|荣誉名称|scholarship name|award name' }),
  certificate: alias({ name: '证书名称|资格证书名称|证书|certificate name|certification', issuer: '颁发单位|发证机构|颁发机构|发证单位|issuer|issuing organization',
    issueDate: '获得时间|获证日期|获证时间|发证时间|颁发日期|issue date', expiryDate: '有效期至|到期时间|expiry date|expiration date', grade: '证书等级|等级|grade' }),
  patent: alias({ name: '专利名称|专利标题|发明名称|patent title', type: '专利类型|专利类别', number: '专利号|专利编号|patent number', status: '专利状态|状态',
    applicationDate: '申请时间|申请日期|filing date', grantDate: '授权时间|授权日期|grant date', contributor: '发明人排序|本人排名|本人排序', description: '专利简介|专利描述|专利内容|专利概述|description' }),
  conference: alias({ name: '会议名称|学术会议名称|会议全称|conference name', city: '会议地点|举办地点|地点|location', role: '参会身份|参会角色|会议角色|role',
    startDate: '参会时间|会议时间|开始日期|开始时间|start date', endDate: '结束日期|结束时间|end date', description: '参会内容|会议简介|会议描述|会议概述|description' }),
  campus: alias({ name: '组织名称|社团名称|活动名称|组织|organization', role: '职务|职位|担任职务|担任职位|角色|position', startDate: '开始时间|开始日期|start date',
    endDate: '结束时间|结束日期|end date', description: '活动描述|经历描述|活动内容|工作职责|主要职责与业绩|description' }),
  custom: new Map(),
  education: alias({
    schoolCountry: '毕业院校所在国家/地区|院校所在国家/地区|学校所在国家/地区|学校所在国家|院校所在国家|国家/地区|school country|country of study',
    schoolProvince: '院校所在省份|学校所在省份|学校省份|省份|省/州|province', schoolCity: '院校所在城市|学校所在城市|学校城市|就读城市|城市|school city|city',
    studyMode: '学习形式|学习方式|培养方式|学历类型|教育类型|是否全日制|是否为全日制|study mode', courses: '主修课程|主要课程|核心课程|courses|coursework',
    keyLab: '是否国家重点实验室|是否为国家重点实验室|是否属于国家重点实验室', labName: '实验室|实验室名称|重点实验室名称|国家重点实验室名称|所在实验室',
    cadre: '是否学生干部|是否为学生干部|是否担任学生干部', cadreRole: '学生干部职务|担任学生干部职务|学生干部职位|干部职务',
    school: '学校|学校名称|学校全称|所在学校|院校|院校名称|就读院校|毕业院校|毕业学校|学校院校|大学|school|school name|university|institution',
    major: '专业|所学专业|所学专业名称|专业名称|主修专业|major|field of study', department: '院系|院系名称|就读院系|所在院系|学院|学院名称|department|faculty',
    level: '学历|最高学历|教育程度|学历层次|education level', degree: '学位|获得学位|degree|degree title',
    startDate: '入学时间|入学日期|开始日期|开始时间|start date|from',
    endDate: '毕业时间|预计毕业时间|毕业或预计毕业时间|毕业或预计毕业日期|获得毕业证或学位证时间|毕业日期|毕业年月|预计毕业日期|结束时间|结束日期|end date|graduation date|to', gpa: 'GPA|平均绩点|绩点|gpa score',
    duration: '学制|修业年限|学制年限', researchDirection: '研究方向|研究领域', advisor: '导师姓名|导师', rank: '成绩排名|学习成绩排名|专业成绩排名|年级排名|专业排名|成绩排名区段|class rank',
  }),
  internship: alias({
    city: '工作城市|工作地点|实习地点|所在城市|location|work location', industry: '行业|所属行业|公司行业|行业类别|industry',
    company: '公司|公司名称|实习单位|单位|实习公司|单位名称|企业名称|工作单位|任职单位|工作单位名称|company name|company|employer',
    role: '岗位|实习岗位|职位|职务|岗位名称|实习职位|担任职位|担任职务|职位名称|job title|role|position', department: '部门|部门名称|任职部门|所在部门|实习部门|department',
    startDate: '开始日期|开始时间|实习开始时间|入职时间|start date|from',
    endDate: '结束日期|结束时间|实习结束时间|离职时间|end date|to',
    description: '实习内容|实习职责|职责|实习描述|实习经历描述|工作描述|工作内容|工作职责|主要职责|主要职责与业绩|职责与业绩|工作职责与业绩|工作职责及业绩|描述|job description|description|responsibilities',
  }),
  project: alias({
    name: '名称|项目名称|项目名|project name|title|name', role: '项目角色|项目职务|项目职位|担任角色|职责角色|角色|担任职位|role',
    version: '项目版本|版本|version', stack: '技术栈|使用技术|技术工具|technology stack|tech stack', link: '项目链接|项目地址|项目网址|project url|project link',
    startDate: '开始日期|开始时间|项目开始时间|项目开始日期|start date|from',
    endDate: '结束日期|结束时间|项目结束时间|项目结束日期|end date|to',
    description: '项目描述|项目内容|项目简介|项目成果|项目经验描述|主要职责与业绩|项目职责|项目职责与业绩|项目贡献|项目业绩|个人职责|描述|project description|description|achievements',
  }),
  publication: alias({
    title: '论文题目|论文标题|论文名称|文章标题|文章名称|已发表论文题目|已发表论文名称|题目|标题|名称|paper title|publication title|title',
    venue: '期刊或会议|期刊|期刊名称|会议|会议名称|刊物名称|发表刊物|发表刊物名称|发表期刊或会议|期刊/会议名称|发表期刊|发表会议|发表渠道|venue|journal|conference',
    status: '论文状态|发表状态|投稿状态|状态|publication status|status',
    contributor: '作者身份|作者角色|作者排序|作者顺序|署名|本人排名|author role|authorship',
    paperLink: '论文链接|论文地址|paper url|publication url', impactFactor: '影响因子|期刊影响因子|impact factor',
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
  text = text.trim().replace(/\s*(?:[-–—#第]?\s*\d+|[（(]\s*\d+\s*[)）])\s*$/, '').trim();
  if (common.has(normalized(text))) return;
  if (generalAward(text)) return 'competition';
  if (/^(?:语言(?:情况|能力|水平|名称|技能|经历|信息)|外语(?:水平|能力|情况|语种)|语种|languages?|language skills?)$/i.test(text)) return 'language';
  if (/^(?:奖学金(?:情况|名称|信息|级别|经历)?|scholarships?)$/i.test(text)) return 'scholarship';
  if (/^(?:竞赛(?:奖项|名称|经历|获奖|情况)?|荣誉(?:名称|奖项)?|获奖(?:经历|情况|信息)?|奖项荣誉|奖项名称|比赛名称|awards?|honors|competitions?)$/i.test(text)) return 'competition';
  if (/^(?:资格证书|职业资格|证书(?:信息|情况|名称)?|专业证书|certifications?|certificates?)$/i.test(text)) return 'certificate';
  if (/^(?:发明专利|专利(?:名称|信息|情况|成果)?|patents?)$/i.test(text)) return 'patent';
  if (/^(?:参加学术会议|学术会议(?:名称|经历)?|参会经历|conferences?)$/i.test(text)) return 'conference';
  if (/^(?:校园经历|校园活动|校内经历|社团经历|社会实践|在校经历|campus experience|extracurricular activities)$/i.test(text)) return 'campus';
  if (/^(?:科研成果|(?:已(?:公开)?)?(?:发表|出版)(?:的)?论文(?:题目|标题|名称|信息)?|学术(?:成果|发表)|论文(?:成果|列表|信息|经历|题目|标题|名称)?|(?:academic |published )?publications?|published papers?|paper title)(?:\s*(?:[-–—#第]?\s*\d+))?$/i.test(text)) return 'publication';
  if (/^(?:专业技能|技术技能|技能(?:信息|列表|名称)?|(?:technical )?skills?|skill name)(?:\s*(?:[-–—#第]?\s*\d+))?$/i.test(text)) return 'skill';
  if (/(?:项目(?:经历|经验|信息|名称|职务|职位|角色)|项目名|project\s*(?:experience|name|details)|^projects?$)/i.test(text)) return 'project';
  if (/(?:实习|internship|^工作(?:经历|经验|单位)$|^(?:任职单位|单位名称|公司名称|企业名称|company name|employer)$|^work experience$|^employment history$)/i.test(text)) return 'internship';
  if (/(?:教育|就读院校|毕业院校|预计毕业|入学时间|^(?:学校|学校名称|院校名称|就读院系|毕业学校|所学专业|大学|school name|university|成绩排名|学习成绩排名)$|^学历$|^学位$|^GPA$|\beducation\b|graduation date|field of study)/i.test(text)) return 'education';
}

const manualPattern = /(?:国籍|民族|政治面貌|健康|户口|户籍|住址|婚姻|银行卡|银行账户|账号|口令|短信|校验码|登录|授权|同意|声明|承诺|签名|护照|证号|验证码|证书编号|身份证号|passport|social security|national id|token|secret|pin code|bank account|紧急联系人|紧急联络|证件|身份证|签证|验证码|密码|推荐人|内推|邮寄|家庭成员|监护人|联系人姓名|离职原因|当前薪|薪资|协议|隐私|为什么|如何看待|确认邮箱|确认手机|备用电话|备用邮箱|亲属|verification|password|emergency|reference|referr|sponsor|salary|consent|\bsearch\b|confirm email|otp|family member|alternate|company email|business email)/i;
export const privateField = /(?:身份证(?:号|号码)|证件号码?|护照号|验证码|密码|口令|银行卡|one-time-code|password|cc-|id_?(?:card|number|no)\b|passport_?(?:no|number)|verification_?code)/i;
const autocomplete: Record<string, string> = { name: 'name', tel: 'phone', email: 'email', bday: 'birthDate' };
const notMapped = new Set(['file', 'checkbox', 'password', 'hidden', 'search', 'color', 'range', 'time', 'datetime-local']);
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

export function profileFieldKey(kind: Kind | 'personal', text: string) {
  const label = normalized(text);
  const lookup = kind === 'personal' ? common : rules[kind];
  return lookup.get(label) || fields[kind].find(item => !['research', 'skills', 'resumeNotes'].includes(item.key) && normalized(item.label) === label)?.key;
}

function fieldKey(field: ScannedField, host?: string) {
  if (field.blocked || notMapped.has(field.type) || manualPattern.test(field.context)) return undefined;
  const lookup = field.kind ? rules[field.kind] : common;
  const label = normalized(field.label);
  const fieldName = normalized(field.name);
  if (!field.kind && common.get(label) === 'idNumber' && ['text','tel'].includes(field.type) && !field.widget
    && !/(?:pass|otp|验证码|确认|监护|亲属|配偶|parent|emergency|confirm|one-time-code|cc-)/i.test(field.name + ' ' + field.autocomplete)) return 'idNumber';
  if ((manualPattern.test(field.name) && !(common.get(label) === 'ethnicity' && common.get(fieldName) === 'ethnicity')) || privateField.test(field.name + ' ' + field.autocomplete)) return;
  const type = profileFieldKey(field.kind || 'personal', field.label) || (!label ? lookup.get(fieldName) : undefined);
  // Huawei uses 学制 for attendance mode, while many other portals ask for a number of years.
  if (type === 'duration' && label === '学制' &&
    (field.options?.some(option => studyMode(option.label)) || (!field.options && host === 'career.huawei.com'))) return 'studyMode';
  if (type === 'idNumber') return;
  if (type === 'idCountry' || type === 'idType' || type === 'ethnicity' || type === 'nationality') return type;
  if (manualPattern.test(field.label) || (field.type === 'radio' && !(field.kind === 'language' && type === 'proficiency') &&
      !['gender', 'cadre', 'keyLab', 'studyMode', 'allowLocationChange', 'allowRoleChange'].includes(type || ''))) return;
  if (type || field.kind || label) return type;
  return autocomplete[field.autocomplete.split(/\s+/).at(-1) || ''];
}

// Skill and language records share a storage key, but only language menus
// may translate a general proficiency label to a conversation level.
function optionKey(field: ScannedField, key: string) {
  return field.kind === 'language' && key === 'proficiency' ? 'languageProficiency' : key;
}

// Keep numeric ranges, rankings, grades and technical punctuation distinct.
function optionIdentity(value: string, key?: string) {
  const compact = value.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  if (key === 'certificate') return examIdentity(value);
  if (key === 'contributor') return compact.replace(/^第([一二三四五六七八九十])作者$/,'$1作');
  if (key === 'language') return /^(?:english|英文|英语)$/.test(compact) ? '英语' : /^(?:japanese|日文|日语)$/.test(compact) ? '日语' : compact;
  if (key === 'ethnicity') return compact.replace(/族$/, '');
  if (key === 'nativePlace') return compact.replace(/[省市]$/, '');
  if (key === 'schoolProvince' || key === 'schoolCity' || key === 'targetCity' || key === 'secondCity' || key === 'city') return compact.replace(/[省市]$/, '');
  if (key === 'idCountry' && /^(?:中国大陆|中国\(大陆\)|mainlandchina|chinamainland)$/.test(compact)) return '中国';
  if (key === 'schoolCountry' || key === 'idCountry') return /^(中国|中华人民共和国|china)$/.test(compact) ? '中国' : compact;
  if (key === 'rank') return compact.replace(/[~～–—至]/g, '-').replace(/^(?:排名)?(?:前|top)(\d+(?:\.\d+)?)%$/, 'top$1%');
  if (key === 'studyMode') return studyMode(compact) || compact;
  if (key === 'idType' && /^(?:(?:中华人民共和国|中国(?:大陆)?)[-–—]?)?(?:居民)?身份证$/.test(compact)) return '身份证';
  if (key === 'phoneCode') return phonePrefix(compact) || compact.match(/(?:^|[^\d])(\+\d{1,3})(?:[^\d]|$)/)?.[1] || compact;
  if (key === 'duration') return compact.replace(/^([一二三四五六七八九])年制?$/, (_, n) => String('一二三四五六七八九'.indexOf(n) + 1)).replace(/^(\d+(?:\.\d+)?)年制?$/, '$1');
  return compact;
}

function rankPercent(text: string) {
  const match = optionIdentity(text, 'rank').match(/^top(\d+(?:\.\d+)?)%$/);
  const percent = match && Number(match[1]);
  return percent && percent > 0 && percent <= 100 ? percent : undefined;
}

export function rankNote(archive: string, web: string) {
  const source = rankPercent(archive);
  const target = rankPercent(web);
  return source && target && target > source ? '档案「' + archive + '」，网页「' + web + '」，请核对排名档位' : undefined;
}

function rankTier(options: Option[], value: string) {
  const source = rankPercent(value);
  if (!source) return;
  const tiers = options.filter(row => row.value && row.label.trim() && !/^(?:其他|其它|未排名|不适用|other|请选择.*|select.*)$/i.test(row.label.trim()))
    .map(row => ({ row, percent: rankPercent(row.label) }));
  // Only compare ordered TOP thresholds. An isolated option, a percentile range
  // or an ordinal rank does not establish such a scale.
  if (new Set(tiers.map(t => t.percent)).size < 2 || tiers.some(t => !t.percent)) return;
  const qualifying = tiers.filter(t => t.percent! >= source).sort((a,b) => a.percent! - b.percent!);
  if (qualifying.length && qualifying[0].percent !== qualifying[1]?.percent) return qualifying[0].row;
}

export function matchingOption(options: Option[], value: string, key?: string): Option | undefined {
  const search = optionIdentity(value, key);
  if (!search) return undefined;
  if (locationKey(key)) {
    const matches=options.filter(row=>row.value && samePlace(value,row.label));
    if (matches.length) return matches.length===1 ? matches[0] : undefined;
  }
  // For the issuing region, prefer the displayed spelling over an alias or a hidden code.
  if (key === 'idCountry' && search === '中国') {
    const regions = options.filter(row => row.value && optionIdentity(row.label, key) === search);
    const literal = regions.filter(row => optionIdentity(row.label) === optionIdentity(value));
    const choices = literal.length ? literal : regions;
    return choices.length === 1 ? choices[0] : undefined;
  }
  const exact = options.filter(option => option.value && option.label.trim() && !/^(?:请选择|请选择一项|please select|select an option|select\.\.\.)$/i.test(option.label.trim())
    && (optionIdentity(option.label, key) === search || (key !== 'certificate' && key !== 'languageProficiency' && !option.value.startsWith('@row:') && optionIdentity(option.value, key) === search)));
  if (exact.length === 1) return exact[0];
  if (!exact.length && key === 'rank') return rankTier(options, value);
  if (!exact.length && key === 'nativePlace') {
    const province = value.trim().match(/^(.+?)(?:省|自治区|市|[/／\s])/u)?.[1];
    if (province && province !== value.trim()) return matchingOption(options, province, key);
  }
  if (exact.length > 1 || !['level', 'duration', 'proficiency', 'languageProficiency', 'status'].includes(key || '')) return undefined;
  const alternatives = options.filter(option => option.value && sameValue(key!, value, option.label));
  return alternatives.length === 1 ? alternatives[0] : undefined;
}

function ageOf(birthDate = '', today: Date) {
  const birth = yearMonthDay(birthDate);
  if (!birth?.month || !birth.day) return '';
  const hadBirthday = today.getMonth() + 1 > birth.month || (today.getMonth() + 1 === birth.month && today.getDate() >= birth.day);
  const age = today.getFullYear() - birth.year - (hadBirthday ? 0 : 1);
  return age >= 0 ? String(age) : '';
}

function valueFor(field: ScannedField, key: string, value: string) {
  if (field.type === 'radio' && !field.options) return;
  if (key === 'phoneCode') {
    const code = phonePrefix(value);
    if (!code) return;
    value = code;
  }
  if (key.endsWith('Date')) {
    const formatted = formatDate(value, field);
    if (!formatted) return;
    value = formatted;
  }
  if (field.options) return matchingOption(field.options, value, optionKey(field,key))?.value;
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

function sameValue(key: string, expected: string, actual: string): boolean {
  if (locationKey(key) && samePlace(expected,actual)) return true;
  if (key === 'nativePlace') return !!matchingOption([{ label: actual, value: '@row:0' }], expected, key);
  if (key === 'skillName' || key === 'aggregate') return !!expected && skillIdentity(expected) === skillIdentity(actual);
  if (key === 'doi') return !!expected && doiIdentity(expected) === doiIdentity(actual);
  if (optionIdentity(expected, key) === optionIdentity(actual, key)) return true;
  if (!expected || !actual) return false;
  if (key === 'level') return levels.has(normalized(expected)) && levels.get(normalized(expected)) === levels.get(normalized(actual));
  if (key === 'languageProficiency' && [expected, actual].every(text=>conversationLevels.some(level=>level===optionIdentity(text)))) return true;
  if (key === 'proficiency' || key === 'languageProficiency') return proficiencies.has(normalized(expected)) && proficiencies.get(normalized(expected)) === proficiencies.get(normalized(actual));
  if (key === 'status') return statuses.has(normalized(expected)) && statuses.get(normalized(expected)) === statuses.get(normalized(actual));
  if (key === 'duration') {
    const years = (value: string) => value.normalize('NFKC').trim().match(/^(\d+(?:\.\d+)?)\s*年?$/)?.[1];
    const duration = years(expected);
    return !!duration && duration === years(actual);
  }
  if (key.endsWith('Date')) {
    const a = yearMonthDay(expected);
    const b = yearMonthDay(actual);
    return !!a?.month && !!b?.month && a.year === b.year && a.month === b.month && (!a.day || !b.day || a.day === b.day);
  }
  return false;
}

type Aggregate = SupplementKind | 'both' | 'generic';
type MappedField = ScannedField & { key?: string; aggregate?: Aggregate; original: string };
const anchorKeys: Record<Kind, string[]> = {
  language: ['language', 'certificate'], competition: ['name', 'awardDate'], scholarship: ['name', 'awardDate'], certificate: ['name', 'issuer'],
  conference: ['name', 'startDate'], patent: ['name', 'number'], campus: ['name', 'role', 'startDate'], custom: [],
  education: ['school', 'major', 'startDate'], internship: ['company', 'role', 'startDate'], project: ['name', 'startDate'],
  publication: ['title', 'doi'], skill: ['skillName'],
};

function allowedInGroup(record: Entry, group: ScannedField[]) {
  return record.kind !== 'publication' || !group.some(publishedOnly)
    || statuses.get(normalized(record.values.status || '')) === 'published' || !!record.values.publishedDate && !record.values.status;
}

// Relaxed names are for a user-reviewed comparison only. They never bind a row.
function scholarshipSuggestion(group: MappedField[], records: Entry[]) {
  const names = group.filter(field => field.key === 'name');
  if (names.length !== 1 || !names[0].current.trim()) return;
  const title = names[0].current;
  const simplify = (name: string) => normalized(name)
    .replace(/^(?:19|20)\d{2}(?:学年度|年度|年)?/, '')
    .replace(/(硕士|博士)研究生/g, '$1').replace(/学业学金$/, '学业奖学金');
  const simplifiedTitle = simplify(title);
  if (!simplifiedTitle) return;
  const year = normalized(title).match(/^(?:19|20)\d{2}/)?.[0];
  const candidates = records.filter(record => {
    const name = record.values.name || '';
    if (!name || simplify(name) !== simplifiedTitle) return false;
    return (!year || normalized(name).startsWith(year)) && group.every(field =>
      !field.key || field.key === 'name' || !field.current.trim() || !record.values[field.key]
      || sameValue(field.key, record.values[field.key], field.current));
  });
  return candidates.length === 1 ? candidates[0] : undefined;
}

// Compare the title separately only when the appended repository really
// belongs to this record. Never rewrite the site's combined title.
function titleWithLink(entry: Entry, text: string) {
  if (entry.kind !== 'project' || !entry.values.link) return false;
  const split = text.match(/^(.+?)\s*[|｜]\s*(?:(?:github|gitlab|项目链接|项目地址|仓库地址)\s*[:：]\s*)?(https?:\/\/\S+)\s*$/i);
  if (!split || !sameValue('name', entry.values.name || '', split[1])) return false;
  try {
    const url = (raw: string) => {
      const u=new URL(raw);
      if (u.hostname==='github.com' && /^\/[\w.-]+\/[\w.-]+\/?$/.test(u.pathname)) u.pathname=u.pathname.toLowerCase();
      return u.href.replace(/\/$/, '');
    };
    return url(split[2]) === url(entry.values.link);
  } catch { return false; }
}

function matchesField(field: MappedField, key: string, expected: string, shown: string) {
  if (field.mask==='YYYY' && key.endsWith('Date') && /^\d{4}年?$/.test(shown.trim())) {
    const date=yearMonthDay(expected);
    return !!date && date.year===yearMonthDay(shown)?.year;
  }
  return sameValue(optionKey(field,key),expected,shown);
}

// A parser may omit a trailing English project alias. A shorter title is
// evidence only with both months, never a general prefix or row-order match.
function projectAlias(entry:Entry, shown:string, group:MappedField[]) {
  if (entry.kind!=='project') return false;
  const name=(entry.values.name || '').normalize('NFKC').trim();
  const base=name.replace(/\s*\([a-zA-Z][a-zA-Z0-9_-]*\)$/,'');
  return base!==name && !!base && sameValue('name',base,shown) && ['startDate','endDate'].every(key=>{
    const date=group.find(field=>field.key===key);
    return !!date && !!yearMonthDay(date.current)?.month && matchesField(date,key,entry.values[key] || '',date.current);
  });
}

function matchRows(kind: Kind, groups: MappedField[][], ordered: Entry[]) {
  const anchor = anchorKeys[kind];
  const assigned = new Map<MappedField[], Entry>();
  const taken = new Set<string>();
  for (const group of groups) {
    const keys = group.flatMap(field => field.key ? [field.key] : []);
    if (new Set(keys).size !== keys.length) continue;
    const anchors = group.filter(field => field.key && (anchor.includes(field.key) || (kind === 'education' && field.key === 'level')) && field.current.trim());
    // A partially entered scholarship may only have its level or grade so far.
    // Use these as evidence only when exactly one record fits the whole row.
    if (!anchors.length && kind === 'scholarship') {
      anchors.push(...group.filter(field => field.key && field.current.trim()));
    }
    if (!anchors.length) continue;
    const matches = (record: Entry, field: MappedField) => {
      const value = field.options?.find(option => option.value === field.current)?.label || field.current;
      if (kind === 'project' && field.key === 'name') {
        if (titleWithLink(record, value) || projectAlias(record,value,group)) return true;
        const role = group.find(other => other.key === 'role')?.current;
        if (role && sameValue('name', record.values.name || '', role + '：' + value)) return true;
      }
      return matchesField(field, field.key!, record.values[field.key!] || '', value);
    };
    let options = ordered.filter(record => allowedInGroup(record, group) && anchors.every(field => matches(record, field)));
    if (!isSupplement(kind)) {
      const title = anchors.find(field => field.key === entryTitleKeys[kind]);
      if (title && !options.length) {
        const exact = ordered.filter(record => matches(record, title));
        const end=group.find(f=>f.key==='endDate' && f.current.trim());
        // A unique project title and matching end month identify the record
        // even when the page uses a different start month. Keep that date.
        if (exact.length === 1 && (anchors.every(field => !exact[0].values[field.key!] || matches(exact[0], field))
          || kind==='project' && end && matches(exact[0],end))) options = exact;
      }
    }
    const academicIdentity = kind === 'education' ? anchors.filter(field => ['school', 'major', 'level'].includes(field.key!)) : [];
    if (academicIdentity.some(field => field.key === 'school') && academicIdentity.length >= 2) {
      const bySchool = ordered.filter(record => academicIdentity.filter(field => matches(record, field)).length >= 2
        && academicIdentity.every(field => !record.values[field.key!] || matches(record, field)));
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

export function makeFillPlan(scan: Scan, profile: Profile, today = new Date(), selection?: SupplementSelection, firstDay = false) {
  const mapped: MappedField[] = scan.fields.map(field => {
    const aggregate = aggregateOf(field, selection?.allowGeneric === true);
    const key = aggregate ? 'aggregate' : fieldKey(field, scan.host);
    const mask = field.mask || (scan.host === 'career.huawei.com' && field.widget === 'aui-date' ? 'YYYY-MM-DD' : undefined);
    const current = key?.endsWith('Date') && field.current && !field.options ? displayDate(field.current, field) : field.current;
    return { ...field, mask, key, aggregate, current, original: field.current };
  }).filter(field => !selection?.skipPublications || (field.kind !== 'publication' && field.aggregate !== 'publication'));
  const host = scan.host?.toLowerCase();
  const siteFields = profile.entries.filter(entry => entry.kind === 'custom' && host && entry.values.host?.toLowerCase() === host);
  const customKey = (label: string) => label.normalize('NFKC').trim();
  const labels = new Map<string, number>();
  for (const { label } of mapped) labels.set(customKey(label), (labels.get(customKey(label)) || 0) + 1);
  const forms = new Map<string, MappedField[]>();
  for (const field of mapped) {
    if (!forms.has(field.formId)) forms.set(field.formId, []);
    forms.get(field.formId)!.push(field);
  }
  const actions: FillAction[] = [];
  let afterIdType: { typeId: string; numberId: string } | undefined;
  // Never include a non-empty control in the automatic batch.
  const replacements = new Map<string, FillAction>();
  const items: FillItem[] = [];
  const selectedIds = selection && new Set(selection.ids);
  const records = profile.entries.filter(entry => !(selection?.skipPublications && entry.kind === 'publication') &&
    (!isSupplement(entry.kind) || !selectedIds || selectedIds.has(entry.id)));
  const supplements = records.filter(entry => isSupplement(entry.kind));
  const coverage = new Map<string, string[]>();
  // Some resume editors use a separate form per personal field. Only join
  // isolated contacts inside a shared, explicitly titled personal section.
  const contacts = new Map<string,MappedField[]>();
  if (scan.pageHint) for (const pageFields of forms.values()) {
    for (const field of pageFields) {
      if (!field.contactSection || field.blocked || field.kind || !field.key) continue;
      if (!contacts.has(field.contactSection)) contacts.set(field.contactSection,[]);
      contacts.get(field.contactSection)!.push(field);
    }
  }
  const eligibleForms = [...forms.values()].filter(pageFields => {
    const hasCareer = pageFields.some(field => field.key && (field.kind || field.aggregate && field.aggregate !== 'generic'));
    const names = pageFields.some(field => !field.kind && field.key === 'name');
    const contact = pageFields.some(field => !field.kind && (field.key === 'phone' || field.key === 'email'));
    const resumeField = pageFields.some(field => field.key && !['name', 'phone', 'email'].includes(field.key));
    const siteMatch = pageFields.some(field => siteFields.some(entry => entry.values.label === field.label));
    const hasPlainQuestion = pageFields.every(field => !field.key) && pageFields.some(field => field.label && !field.blocked && ['text', 'textarea'].includes(field.type));
    const section = pageFields.length===1 && pageFields[0].contactSection;
    const peers = section && contacts.get(section);
    const splitContacts=peers && peers.filter(f=>f.key==='name').length===1 &&
      peers.some(f=>f.key==='phone' || f.key==='email') && peers.filter(f=>f.key===pageFields[0].key).length===1;
    return hasCareer || (scan.pageHint && (names && contact || splitContacts || resumeField || siteMatch || hasPlainQuestion));
  });
  const resolved = new Map<string, Entry>();
  const awardSuggestions = new Map<string, Entry>();
  const groupLabels = new Map<string, string>();
  const hasRows = new Set<Kind>();
  const additions: Addition[] = [];
  const rowSets = new Map<Kind, {entryId?: string; fields: ScannedField[]}[]>();
  const rowId = (kind: Kind, groupId: string) => kind + ':' + groupId;
  // A shared awards container uses one set of physical rows. Keep the true
  // entry kinds for editing and deduplication, including after a rescan.
  const awardFields=mapped.filter(field=>field.kind==='competition');
  const combinedAwards = !scan.adders?.scholarship && !mapped.some(f=>f.kind==='scholarship') &&
    !awardFields.some(f=>/竞赛|赛事|比赛|competition/i.test(f.context+' '+f.label)) &&
    (scan.combinedAwards || awardFields.some(f=>generalAward(f.context)));
  for (const kind of ['education', 'internship', 'project', 'publication', 'skill', ...extraKinds] as const) {
    const groups = new Map<string, MappedField[]>();
    for (const pageFields of eligibleForms) {
      for (const field of pageFields.filter(item => item.kind === kind && item.key && !item.aggregate)) {
        if (!groups.has(field.groupId)) groups.set(field.groupId, []);
        groups.get(field.groupId)!.push(field);
      }
    }
    if (kind==='project') {
      for (const group of groups.values()) {
        const duties=group.filter(f=>f.key==='description' && /^(?:项目职责|个人职责|项目职责与业绩)$/.test(f.label));
        if (duties.length===1 && group.some(f=>f!==duties[0] && f.key==='description')) duties[0].key='responsibilities';
      }
    }
    const rows = [...groups.values()].filter(group => !isSupplement(kind) || group.some(field => anchorKeys[kind].includes(field.key!)));
    if (rows.length) hasRows.add(kind);
    rows.forEach((group, index) => groupLabels.set(rowId(kind, group[0].groupId), kindLabels[kind] + (rows.length > 1 ? ' ' + (index + 1) : '')));
    const pool=records.filter(entry=>entry.kind===kind ||
      (combinedAwards && kind==='competition' && entry.kind==='scholarship'));
    const matches = matchRows(kind, rows, pool);
    rowSets.set(kind, rows.map(fields => ({fields,entryId:matches.get(fields)?.id})));
    for (const [group, entry] of matches) resolved.set(rowId(kind, group[0].groupId), entry);
    // Reuse blank rows first. A partially identified record could already be
    // the missing entry; do not append another copy until it is resolved.
    const titleKey = entryTitleKeys[kind];
    // A separate work-history opt-out is not an internship row.
    const empty=scan.pageHint && scan.emptySections?.includes(kind) && !mapped.some(field=>
      (field.kind===kind || field.aggregate===kind) && !(kind==='internship' && field.type==='checkbox' &&
        /^(?:无|没有)(?:正式)?工作经历$/.test(field.label.trim())));
    if (scan.adders?.[kind] && (rows.length || empty) && matches.size === rows.length &&
        rows.every(row => row.filter(f => f.key === titleKey).length === 1 && new Set(row.map(f => f.key)).size === row.length)) {
      const used = new Set(matches.values());
      const available = pool.filter(entry => entry.values[titleKey]?.trim() && allowedInGroup(entry, rows.flat()));
      const missing = available.filter(entry => !used.has(entry));
      const next = missing[0];
      const identity = (entry: Entry) => JSON.stringify(anchorKeys[kind].map(key => optionIdentity(entry.values[key] || '',key)));
      if (next && !rows.some(row => row.some(f => f.current.trim()) && !row.some(f => f.key === titleKey && f.current.trim()))
          && available.filter(entry => identity(entry) === identity(next)).length === 1) {
        additions.push({kind,entryId:next.id,title:titleOf(next),count:missing.length,...(kind==='competition' && combinedAwards?{combinedAwards:true}:{})});
      }
    }
    if (kind === 'scholarship') {
      const used = new Set(matches.values());
      const unused = records.filter(record => record.kind === kind && !used.has(record));
      for (const group of rows) {
        if (matches.has(group)) continue;
        const candidate = scholarshipSuggestion(group, unused);
        if (candidate) awardSuggestions.set(rowId(kind, group[0].groupId), candidate);
      }
    }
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
      let { key } = field;
      if (!key && !field.required && (!field.label || field.blocked || ['hidden','password','search','checkbox'].includes(field.type))) continue;
      const label = field.label || field.name || '未命名字段';
      if (field.aggregate && !ambiguous.has(field.id) && !aggregateEntries.has(field.id)) continue;
      const row = field.kind && !field.aggregate ? rowId(field.kind, field.groupId) : '';
      let entry = resolved.get(row);
      const suggested = awardSuggestions.get(row);
      if (suggested && key === 'name' && field.original.trim() && !field.widget && (field.type === 'text' || field.type === 'textarea')) {
        entry = suggested;
      }
      const custom = !key && host && !field.blocked && !field.widget && ['text','textarea'].includes(field.type)
        && !privateField.test([field.name, field.label, field.autocomplete].join(' ')) && field.label && field.label.length <= 60 && !manualPattern.test([field.label, field.context, field.name].join(' '))
        && labels.get(customKey(field.label)) === 1 && !aggregateLabels.has(normalized(field.label));
      if (custom) {
        const matches = siteFields.filter(record => customKey(record.values.label || '') === customKey(field.label));
        if (matches.length === 1) { entry = matches[0]; key = 'answer'; }
        if (matches.length > 1) { items.push({ id: field.id, label, required: field.required, status: 'pending', detail: '本站有多条同名规则，请核对', edit: { kind: 'custom' } }); continue; }
      }
      const prefix = entry && entry.kind !== 'custom' ? titleOf(entry) : groupLabels.get(row);
      const item: FillItem = { id: field.id, label: prefix ? `${prefix} · ${label}` : label, required: field.required, status: 'pending', detail: '请手动填写' };
      items.push(item);
      const values = entry?.values || (field.kind ? {} : profile.personal);
      if (key==='description' && entry?.kind==='project' && /^(?:项目职责|个人职责|项目职责与业绩)$/.test(label) && values.responsibilities) key='responsibilities';
      const combined = aggregateEntries.get(field.id);
      let value = key === 'aggregate' ? formatSupplement(combined || []) : key === 'age' ? ageOf(values.birthDate, today) : key ? values[key] : undefined;
      if (key==='paperLink' && !value && /^10\.\d{4,9}\/\S+$/i.test(doiIdentity(values.doi || '')))
        value='https://doi.org/'+doiIdentity(values.doi);
      if ((combinedAwards && field.kind==='competition' || field.kind==='scholarship' && field.label==='荣誉描述') &&
          key==='description' && entry && !value && !field.current.trim()) {
        // A year grid loses the original month. Keep that precision in the description.
        const separate=new Set(mapped.filter(f=>f.kind===field.kind && f.groupId===field.groupId &&
          !(f.key==='awardDate' && f.mask==='YYYY' && yearMonthDay(values.awardDate || '')?.month)).map(f=>f.key));
        value=['issuer','scope','grade','awardDate'].filter(k=>!separate.has(k)).map(k=>values[k]).filter(Boolean).join(' · ');
        if (value) item.preview='合并档案信息「'+value+'」';
      }
      if (key === 'studyMode') {
        const precise=/^(?:学历类型|教育类型)$/.test(label) && values.educationType;
        value = precise || studyMode(values.studyMode) || studyMode(values.duration);
        if (value && /^是否(?:为)?全日制$/.test(label)) value=value==='全日制'?'是':'否';
      }
      if (key === 'phoneCode') value = phonePrefix(values.phoneCode || '', values.phone);
      if (key==='labLevel' && !value && values.labName==='无') value='无';
      if (key==='labName' && value==='无' && !field.current && mapped.some(f=>f.groupId===field.groupId && f.key==='labLevel' && (!f.current || f.current==='无')) && !values.labLevel) {
        items.pop();
        continue;
      }
      if (key === 'duration' && value && (studyMode(value) || levels.has(normalized(value)))) value = undefined;
      const covered = combined ? combined.map(entry => entry.id) : key && entry && isSupplement(entry.kind) && anchorKeys[entry.kind].includes(key) ? [entry.id] : [];
      if (ambiguous.has(field.id) && !combined?.length) { item.detail = '找到多个同类文本框，请手动选择填写位置'; continue; }
      const regionKeys = ['schoolCountry', 'schoolProvince', 'schoolCity'];
      if (field.original.trim() || field.linked?.some(Boolean)) {
        const selected = field.options?.filter(option => option.value === field.original);
        const option = selected?.length === 1 ? selected[0] : undefined;
        const shown = option?.label || field.current;
        if (key === 'rank' && value && (!field.options || matchingOption(field.options, value, key)?.value === field.original)
          && (field.options || field.widget || field.type === 'combobox')) {
          const note = rankNote(value, shown);
          if (note) { item.status = 'existing'; item.rankNote = note; item.detail = note; continue; }
        }
        const conflict = field.linked ? field.linked.some((part, i) => part && values[regionKeys[i]] && !sameValue(regionKeys[i], values[regionKeys[i]], part))
          : key && value && !matchesField(field, key, value, shown) && !(entry && key === 'name' &&
              (titleWithLink(entry, shown) || projectAlias(entry,shown,pageFields.filter(f=>f.groupId===field.groupId && f.kind==='project'))));
        if (key?.endsWith('Date') && value && shown && yearMonthDay(shown)?.day === 1 && !yearMonthDay(value)?.day && !conflict) item.reviewDate = true;
        if (conflict && key && key !== 'idNumber' && !field.blocked && field.original !== '•••'
          && (entry || combined || labelCount.get(key) === 1) && (!field.options || option)) {
          const path = field.linked?.map((_, i) => values[regionKeys[i]] || '未填写');
          item.comparison = {
            web: field.linked?.map(part => part || '未选择').join(' / ') || option?.label || field.original,
            archive: path?.join(' / ') || value!,
            source: JSON.stringify([key, entry?.id, combined?.map(row => row.id)]),
          };
          if (field.linked) { item.detail = '联动地区请在网页逐级核对，避免清空下级选项'; continue; }
        } else if (field.original.trim()) {
          if (field.validation) {
            item.detail = field.validation === 'locked'
              ? '网页已锁定此项并显示校验提示，请核对上级选项'
              : '网页已有值，但仍有校验提示，请在网页核对';
            continue;
          }
          item.status = 'existing';
          item.detail = item.reviewDate ? '网页为当月 1 日，档案仅到月，请核对' : '网页已有值';
          if (value && covered.length && key && sameValue(key, value, shown)) coverage.set(field.id, covered);
          continue;
        }
      }
      if (!key) {
        if (field.widget === 'aui-linked-select') item.detail = '网站使用联动下拉，请逐级选择';
        else if (field.widget === 'aui-radio') item.detail = '这项需要你确认并选择';
        else if (custom) {
          item.detail = '可保存为本网站的专属字段';
          item.edit = { kind: 'custom', host, label, key: 'answer' };
        } else if (field.type === 'file') item.detail = '请在网页选择附件';
        else if (manualPattern.test(label) || field.blocked) item.detail = '请本人在网页核对或填写';
        else if (!notMapped.has(field.type)) item.detail = '未匹配到唯一字段，请手动填写';
        continue;
      }
      if (field.kind && !field.aggregate && !entry) {
        const present = records.some(record => record.kind === field.kind);
        item.detail = present ? '请核对字段与经历的对应关系' : '档案缺少' + kindLabels[field.kind];
        if (present && field.kind==='project') {
          const titles=pageFields.filter(f=>f.kind==='project' && f.groupId===field.groupId && f.key==='name' && f.current.trim());
          if (titles.length===1) {
            item.unmatchedProject={id:row,label:groupLabels.get(row) || '项目经历',title:titles[0].current.trim()};
            item.detail='网页项目未能唯一对应档案，已保留原行';
          }
        }
        if (suggested) item.detail = '奖学金名称不一致，请先核对名称，再填写其他字段';
        item.edit = { kind: field.kind, key: present ? undefined : key };
        continue;
      }
      if (!field.kind && !field.aggregate && (labelCount.get(key) || 0) > 1) { item.detail = '同名字段重复，请核对填写位置'; continue; }
      if (!field.aggregate) item.edit = { kind: entry?.kind || 'personal', entryId: entry?.id, key: key === 'age' ? 'birthDate' : key };
      if (key === 'idNumber') {
        if (!value) { item.detail = '可在个人信息中手动补录身份证号'; continue; }
        if (!scan.origin?.startsWith('https://')) { item.detail = '身份证号仅在 HTTPS 招聘页面填写'; continue; }
        if (!scan.pageHint || mapped.filter(other => other.key === key).length !== 1) {
          item.detail = '请在唯一明确的本人身份证号栏填写';
          continue;
        }
        const types = pageFields.filter(other => other.key === 'idType');
        const selected = types[0];
        const type = selected?.options?.find(option => option.value === selected.current)?.label || selected?.current;
        value = value.normalize('NFKC').replace(/\s/g, '').toUpperCase();
        if (!/^(?:\d{15}|\d{17}[\dX])$/.test(value)) { item.detail = '请核对档案中身份证号的格式'; continue; }
        if (types.length === 1 && !type && optionIdentity(values.idType || '', 'idType') === '身份证') {
          afterIdType = { typeId: selected.id, numberId: field.id };
          item.detail = '填写本页时先选证件类型，网页确认是居民身份证后再填号码';
          continue;
        }
        if (types.length > 1 || ((!field.label.includes('身份证') || type) && optionIdentity(type || '', 'idType') !== '身份证')) {
          item.detail = '请先在网页选择身份证，再点击「填写本页」'; continue;
        }
      }
      if (field.widget === 'aui-linked-select') {
        const prior = field.linked || [];
        const keys = regionKeys.slice(0, prior.length);
        const path = keys.map(name => values[name]);
        if (key !== 'schoolCountry' || !prior.length || prior.length > keys.length || path.some(part => !part)) {
          item.detail = '网站使用联动下拉，请逐级选择';
          const missing = keys.filter(name => !values[name]);
          if (missing.length) item.detail = '联动下拉需补录' + missing.map(name => fields.education.find(field => field.key === name)!.label.replace('院校所在', '')).join('、');
          if (item.edit) item.edit.key = missing[0] || key;
        } else if (prior.some((part, i) => part && (!sameValue(keys[i], path[i], part) || prior.slice(0, i).some(value => !value)))) item.detail = '网页已有地区与档案不同，请核对';
        else {
          actions.push({ id: field.id, key, value: path.join(' / '), path });
          item.detail = '正在验证院校所在地';
        }
        continue;
      }
      if (!value) {
        item.detail = field.aggregate ? '没有可填入这里的已选条目'
          : key === 'studyMode' ? '请补录学习形式或完整的学历类型'
          : key === 'duration' ? '请补录学制年限，如 3 年'
          : key === 'phoneCode' ? '请补录国际区号，如 +86'
          : '档案缺少对应信息';
        continue;
      }
      if (key.endsWith('Date') && field.type !== 'month') {
        const date = yearMonthDay(value);
        const dayRequired = field.type === 'date' || field.mask?.includes('D');
        if (date?.month && !date.day && dayRequired) {
          if (firstDay && entry && ['startDate', 'endDate', 'awardDate', 'examDate'].includes(key)) {
            value = date.year + '-' + String(date.month).padStart(2, '0') + '-01';
            item.reviewDate = true;
          } else {
            item.detail = '网站要求具体日期，请补录真实的日';
            continue;
          }
        }
      }
      const formatted = valueFor(field, key, value);
      if (field.aggregate && field.maxLength > -1 && value.length > field.maxLength) {
        item.detail = '所选条目共 ' + value.length + ' 字符，网页上限 ' + field.maxLength + '。请减少勾选后重试';
        continue;
      }
      if (!formatted || (field.maxLength > -1 && formatted.length > field.maxLength)) {
        item.detail = key === 'endDate' && value === '至今' ? '档案为「至今」，请补充预计毕业或结束时间'
          : key.endsWith('Date') && !yearMonthDay(value) ? '请核对真实日期，可用 YYYY-MM 或 YYYY-MM-DD'
          : key.endsWith('Date') && (field.type === 'date' || field.mask?.includes('D')) && !yearMonthDay(value)?.day ? '网站要求具体日期，请补录真实的日'
          : field.options ? '没有唯一匹配的选项，请核对网页列表'
          : formatted && field.maxLength > -1 ? '内容超出网页上限 ' + field.maxLength + ' 字符' : '请核对网站选项或填写格式';
        continue;
      }
      const action = { id: field.id, value: formatted, ...(field.widget || field.type === 'combobox' ? { key: optionKey(field,key) } : {}) };
      if (item.comparison) {
        const targets = field.options?.filter(option => option.value === formatted);
        const target = targets?.[0]?.label || formatted;
        if (formatted === field.original) {
          delete item.comparison;
          item.status = 'existing';
          item.detail = '网页已有值';
        } else if (targets && targets.length !== 1) {
          item.detail = '网页有重复选项，请在网页手动选择';
        } else if (field.widget==='period') {
          item.detail='组合日期已有值，请在网页核对后修改';
        } else if (field.type === 'combobox' && !field.widget) {
          item.detail = '联想框需要清空后搜索，请在网页手动选择';
        } else {
          item.comparison.target = target;
          item.detail = suggested ? '可能是同一笔奖学金，请核对名称和年份。替换后再填写本页' : '网页已有值与档案不同，请核对';
          replacements.set(field.id, action);
        }
        continue;
      }
      actions.push(action);
      if (covered.length) coverage.set(field.id, covered);
      if (key.endsWith('Date')) item.preview = '拟填写 ' + formatted + (item.reviewDate ? '，按当月 1 日补齐' : '');
      if (key === 'studyMode') item.preview = '按学习形式匹配「' + value + '」';
      if (field.widget==='choice' && (field.kind==='education' && key==='department' || field.kind==='language' && key==='proficiency'))
        item.preview = '档案「' + value + '」，填写时核对选项';
      if (key === 'rank') {
        item.rankNote = rankNote(value, field.options?.find(option => option.value === formatted)?.label || '');
        item.preview = item.rankNote || '按档案排名「' + value + '」匹配网页选项';
      }
      if (key === 'major') item.preview = '档案专业「' + value + '」' + (field.widget || field.type === 'combobox' ? '，填写时核对选项' : '');
      if (key === 'certificate' && examIdentity(value) === 'cet6') item.preview = '按英语六级（CET-6）匹配网页选项';
      item.detail = '正在验证写入结果';
    }
  }
  const relevant = supplements.filter(entry => hasRows.has(entry.kind) || aggregateFields.some(field => [entry.kind, 'both', 'generic'].includes(field.aggregate!)));
  const matchedAwards = new Set([...resolved.values(), ...awardSuggestions.values()].filter(entry => entry.kind === 'scholarship').map(entry => entry.id));
  const remainingAwards = hasRows.has('scholarship') || combinedAwards ? records.filter(entry => entry.kind === 'scholarship' && !matchedAwards.has(entry.id)).map(titleOf) : [];
  return { actions, replacements, items, coverage, supplements: relevant, afterIdType, remainingAwards, additions, rowSets };
}

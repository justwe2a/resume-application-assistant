import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptImport, cleanProfile, defaultDestination } from '../src/profile.ts';
import { extraDraft, localImport, modelImport } from '../src/import.ts';
import { kindOf, makeFillPlan, matchingOption } from '../src/fill.ts';

const source = [
  '个人信息', '性别：女', '意向岗位：测试工程师', '教育经历', '学校：远山大学', '院校所在省份：广东', '是否学生干部：否',
  '语言情况', '英语 CET-6 550分', '日语 JLPT N1', '竞赛奖项', '竞赛名称：程序赛｜奖项等级：二等奖｜奖项级别：省级',
  '奖学金', '奖学金名称：学业奖学金', '获奖时间：2026.06', '自我评价', '喜欢拆解问题。',
].join('\n');

test('labeled campus data is extracted and reviewed separately and never duplicates existing rows', () => {
  const draft = localImport(source);
  assert.equal(draft.personal.summary, '喜欢拆解问题。');
  assert.equal(draft.personal.targetRole, '测试工程师');
  assert.deepEqual(draft.entries.map(item => item.values), [
    { school: '远山大学', schoolProvince: '广东', cadre: '否' },
    { language: '英语', certificate: 'CET-6', score: '550' }, { language: '日语', certificate: 'JLPT N1' },
    { name: '程序赛', scope: '省级', grade: '二等奖' }, { name: '学业奖学金', awardDate: '2026-06' },
  ]);
  const profile = cleanProfile({ personal: { skills: '工具与语言：英语 CET-6，日语 JLPT N1。', resumeNotes: '自我评价\n喜欢拆解问题。' } });
  const offer = extraDraft(profile);
  assert.deepEqual(offer.entries.map(row => row.values.language), ['英语', '日语']);
  const choices = Object.fromEntries(offer.entries.map(item => [item.id, { destination: 'new', accepted: Object.keys(item.values) }]));
  const accepted = acceptImport(profile, offer, ['summary'], choices);
  assert.deepEqual(extraDraft(accepted), { personal: {}, entries: [] });
  assert.equal(accepted.personal.skills, profile.personal.skills);
  assert.equal(profile.entries.length, 0);
  assert.equal(defaultDestination({ kind: 'language', values: { language: '英语', certificate: 'IELTS' } }, accepted.entries), 'new');
});

test('model extras require verbatim evidence and explicit yes or no', () => {
  const draft = modelImport({
    education: [{ school: '远山大学', keyLab: '是', cadre: '否', schoolCity: '北京', source: '学校：远山大学\n院校所在省份：广东\n是否学生干部：否' }],
    scholarships: [{ name: '学业奖学金', grade: '一等奖', source: '奖学金名称：学业奖学金' }],
    conferences: [{ name: '不存在的会议', source: '未出现' }],
    languages: [{ language: '英语', certificate: 'CET-6', score: '600', source: '英语 CET-6 550分' }],
  }, source);
  assert.deepEqual(draft.entries.find(row => row.kind === 'education').values, { school: '远山大学', cadre: '否' });
  assert.deepEqual(draft.entries.filter(row => row.kind === 'scholarship').map(row => row.values), [{ name: '学业奖学金', awardDate: '2026-06' }]);
  assert.equal(draft.entries.filter(row => row.kind === 'language').length, 2);
  assert.equal(draft.entries.find(row => row.kind === 'language').values.score, '550');
  assert.equal(draft.entries.some(row => row.kind === 'conference'), false);
});

function field(id, label, other = {}) {
  return { id, label, name: '', autocomplete: '', type: 'text', context: '', groupId: '1', formId: '1',
    current: '', required: false, blocked: false, maxLength: -1, ...other };
}
const plan = (fields, entries, host = 'jobs.example.org') => makeFillPlan({ fields, pageHint: true, host }, cleanProfile({ entries }));

test('custom answers require a unique exact label and hostname and cannot override protections', () => {
  const entries = ['擅长的工具组合', '证件号码', '亲属姓名', '验证码', '薪资', '隐私声明'].map((label, i) =>
    ({ id: String(i), kind: 'custom', values: { host: 'jobs.example.org', label, answer: '测试内容' } }));
  const fields = entries.map(entry => field(entry.id, entry.values.label));
  assert.deepEqual(plan(fields, entries).actions, [{ id: '0', value: '测试内容' }]);
  assert.equal(plan(fields, entries, 'other.jobs.example.org').actions.length, 0);
  assert.equal(plan([...fields, { ...fields[0], formId: '2', id: 'repeat' }], entries).actions.length, 0);
  for (const change of [{ current: '本人回答' }, { type: 'radio' }, { type: 'checkbox' }, { blocked: true }, { context: '紧急联系人' }]) {
    assert.equal(plan([{ ...fields[0], ...change }], entries).actions.length, 0);
  }
});

test('patents, conferences, certificates and campus roles are scoped to their own records', () => {
  const data = [
    ['发明专利', '专利名称', '专利号', { name: '测试专利', number: 'TEST' }],
    ['参加学术会议', '会议名称', '参会身份', { name: '测试会议', role: '报告人' }],
    ['资格证书', '证书名称', '发证机构', { name: '示例证书', issuer: '测试组织' }],
    ['校园经历', '组织名称', '担任职务', { name: '校社团', role: '社长' }],
  ];
  const entries = data.map(([title, , , values]) => ({ id: title, kind: kindOf(title), values }));
  const fields = data.flatMap(([title, first, second]) => [first, second].map(label => field(label, label, { kind: kindOf(title), groupId: title })));
  assert.deepEqual(plan(fields, entries).actions.map(item => item.value), ['测试专利','TEST','测试会议','报告人','示例证书','测试组织','校社团','社长']);
  assert.equal(matchingOption([{ label: '前10%', value: '@row:0' }], '前1.0%', 'rank'), undefined);
  assert.equal(matchingOption([{ label: '硕士', value: '@row:0' }], '0', 'level'), undefined);
});

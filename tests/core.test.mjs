import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { emptyArchive, acceptImport, cleanProfile, defaultDestination, missingProjectDraft, proposedValues, removeEntry } from '../src/profile.ts';
import { localImport, modelImport, redactForModel, reviewKeys } from '../src/import.ts';
import { makeFillPlan, matchingOption } from '../src/fill.ts';
import { createRelay } from '../scripts/deepseek.mjs';
import { repairProjectSections } from '../src/repair.ts';
import { legacyDraft } from '../src/supplements.ts';
import { joinPdfPages } from '../src/documents.ts';

const misplacedSections = `实习简历
校内工单助手：自动归档 2026.08
远山大学软件实验室 | 校园工程实践 | GitHub: https://example.com/internship-project
项目背景：协助归档报修工单。
科研成果
论文题目：
Learning from Campus Service Tickets
研究内容：整理工单与服务质量的关系。
四、【专 业 技 能】
编程：熟悉 Python 和 TypeScript。`;

test('ends a project at the next resume section and preserves research and skills separately', () => {
  const prefix = '项目经历\n访客登记助手 2026.05–2026.07\n项目介绍：登记并查询访客记录。';
  const source = `${prefix}\n${misplacedSections}`;
  const draft = localImport(source);
  assert.deepEqual(draft.entries.map(entry => entry.kind), ['project', 'internship', 'project', 'publication', 'skill', 'skill']);
  const [project, internship, internshipProject] = draft.entries;
  assert.equal(project.values.description, '项目介绍：登记并查询访客记录。');
  assert.equal(internship.values.company, '远山大学软件实验室');
  assert.equal(internship.values.startDate, '2026-08');
  assert.equal(internshipProject.values.name, '校内工单助手：自动归档');
  assert.equal(internshipProject.parentId, internship.id);
  assert.equal(draft.entries[3].values.title, 'Learning from Campus Service Tickets');
  assert.deepEqual(draft.entries.slice(4).map(item => item.values.skillName), ['Python', 'TypeScript']);
  assert.deepEqual(localImport('专业技能：Python\n科研成果：一项研究').personal, { research: '一项研究' });
  const ai = modelImport({ projects: [
    { name: '访客登记助手', description: `登记并查询访客记录。\n${misplacedSections}` },
    { name: 'Learning from Campus Service Tickets', description: '整理工单与服务质量的关系。' },
  ] }, source);
  assert.deepEqual(ai.entries.map(entry => entry.kind), ['project', 'publication', 'skill', 'skill']);
  assert.equal(ai.entries[0].values.description, '登记并查询访客记录。');
  assert.deepEqual(ai.entries.slice(1).map(entry => entry.values), draft.entries.slice(3).map(entry => entry.values));
});

const internshipTitle = '工单分类与调度平台';
const mainProject = '校园服务台（HelpDesk）';
const nextProject = 'TicketLab：多语言工单分析系统';
const projectResume = `实习经历
青岚科技有限公司：软件开发实习生 2026.07 - 2026.10
工作内容：协助客服团队。
${internshipTitle}
项目背景：减少重复派单。
• 工单分类：开发模型。
项目经历
${mainProject} | GitHub：https://example.com/service 2026.09 - 2026.12
项目介绍：优化服务流程。
${nextProject}       2026.08
远山大学实验室 | 校园开发挑战赛 | GitHub：https://example.com/tickets
项目背景：构建测试集。
科研成果
论文题目：工单分类研究
研究内容：分析误差。`;

function verifyProjects(draft) {
  const internships = draft.entries.filter(item => item.kind === 'internship');
  assert.equal(internships.length, 1);
  const [internship] = internships;
  assert.equal(internship.values.company, '青岚科技有限公司');
  assert.doesNotMatch(internship.values.description || '', /重复派单/);
  const projects = draft.entries.filter(item => item.kind === 'project');
  assert.equal(projects.length, 3);
  const [child] = projects.filter(item => item.parentId === internship.id);
  assert.equal(child.values.name, internshipTitle);
  assert.match(child.values.description, /开发模型/);
  const [first, second] = projects.filter(item => !item.parentId);
  assert.equal(first.values.name, mainProject);
  assert.equal(first.values.link, 'https://example.com/service');
  assert.equal(first.values.role, undefined);
  assert.doesNotMatch(first.values.description, /TicketLab|测试集/);
  assert.equal(second.values.name, nextProject);
  assert.equal(second.values.startDate, '2026-08');
  assert.equal(second.values.endDate, undefined);
  assert.equal(second.values.link, 'https://example.com/tickets');
  assert.match(second.values.description, /构建测试集/);
  assert.doesNotMatch(second.values.description, /科研成果|分析误差/);
  assert.equal(draft.entries.filter(item => item.kind === 'publication').length, 1);
}

test('removes repeated PDF footer labels without swallowing a real internship heading', () => {
  const split = projectResume.indexOf(nextProject);
  const pages = [projectResume.slice(0, split), projectResume.slice(split)]
    .map(text => ({ body: '实习简历\n' + text, footer: '实习简历', footerStart: 0 }));
  verifyProjects(localImport(joinPdfPages(pages)));
  assert.equal(joinPdfPages([pages[0]]), pages[0].body);
  const first = { body: '实习简历\n公司：示例\n实习简历', footer: '实习简历', footerStart: 11 };
  assert.ok(joinPdfPages([first, pages[1]]).startsWith('实习简历\n公司：示例\n\n'));
});

test('distinguishes a bare internship project, a linked project and a second title with one month', () => {
  const draft = localImport(projectResume);
  verifyProjects(draft);
  assert.equal(draft.entries[0].values.role, '软件开发实习生');
  const adjacent = localImport(projectResume.replace('工作内容：协助客服团队。\n', ''));
  verifyProjects(adjacent);
  assert.deepEqual(localImport('实习经历\n公司：示例公司\n工作内容：负责测试\n项目背景：测试流程复杂。').entries.map(e => e.kind), ['internship']);
});

test('reconciles flat, omitted and nested model projects with source-backed records without duplicates', () => {
  for (const mode of ['flat', 'omitted', 'nested']) {
    const project = { name: internshipTitle, stack: 'TypeScript' };
    const internship = { company: '青岚科技有限公司', description: '协助客服团队。' };
    if (mode === 'nested') internship.projects = [project];
    const projects = [{ name: mainProject }, { name: '工单分类研究' }];
    if (mode !== 'omitted') projects.push(project, { name: nextProject });
    const draft = modelImport({ internships: [internship], projects }, projectResume);
    verifyProjects(draft);
    if (mode !== 'omitted') assert.equal(draft.entries.find(item => item.parentId).values.stack, 'TypeScript');
  }
});

test('repair import adds only the two missing projects and preserves saved fields on re-import', () => {
  const draft = localImport(projectResume);
  const old = { personal: { city: '北京' }, entries: [
    { id: 'company', kind: 'internship', values: { company: '青岚科技有限公司', role: '软件开发实习生', startDate: '2026.07', description: '个人修改的职责' } },
    { id: 'saved', kind: 'project', values: { name: mainProject, link: 'https://example.com/service', description: '个人修改的内容' } },
  ] };
  const missing = missingProjectDraft(old, draft);
  assert.equal(missing.entries.length, 3);
  const [parent, child, independent] = missing.entries;
  assert.equal(parent.targetId, 'company');
  assert.equal(child.values.name, internshipTitle);
  assert.equal(independent.values.name, nextProject);
  const choices = Object.fromEntries(missing.entries.map(item => [item.id, {
    destination: defaultDestination(item, old.entries, item.parentId ? 'company' : undefined),
    accepted: item.targetId ? [] : Object.keys(item.values),
  }]));
  const after = acceptImport(old, missing, [], choices);
  assert.deepEqual(after.entries.slice(0, 2), old.entries);
  assert.deepEqual(after.personal, old.personal);
  assert.equal(after.entries.length, 4);
  assert.equal(after.entries.find(item => item.values.name === internshipTitle).parentId, 'company');
  assert.equal(after.entries.find(item => item.values.name === nextProject).parentId, undefined);
  assert.deepEqual(missingProjectDraft(after, localImport(projectResume)).entries, []);
  assert.equal(defaultDestination({ ...independent, values: { name: '名称有变化' } }, old.entries), '');
});

test('legacy sections can be approved in batches without reviving deleted entries', () => {
  const original = { personal: { research: [
    '论文题目：', 'Learning from Campus', 'Service Tickets', '2027 Research Track（Under Review） | 第一作者',
    '2026.06 - 2026.11', '研究内容：跟踪工单。', '论文题目：城市报修分类',
    '期刊：软件测试学报', '发表日期：2025.06', 'DOI：10.1234/example', '研究工作：分析错误。',
  ].join('\n'), skills: '编程与工程：熟悉 C、C++、C#，掌握 Python 用于数据分析。' }, entries: [] };
  const draft = legacyDraft(original, 'publication');
  const [first, second] = draft.entries;
  assert.equal(first.values.title, 'Learning from Campus Service Tickets');
  assert.equal(first.values.status, 'Under Review');
  assert.equal(first.values.venue, '2027 Research Track');
  assert.equal(first.values.contributor, '第一作者');
  assert.equal(first.values.period, '2026.06 - 2026.11');
  assert.equal(first.values.publishedDate, undefined);
  assert.equal(second.values.publishedDate, '2025-06');
  const result = cleanProfile(acceptImport(original, draft, [], { [second.id]: { destination: 'new', accepted: Object.keys(second.values) } }));
  const kept = result.entries[0];
  assert.equal(result.personal.research, original.personal.research);
  assert.deepEqual(legacyDraft(removeEntry(result, kept.id), 'publication').entries.map(item => item.values.title), [first.values.title]);
  const samePaper = { ...second, values: { title: '更新后的论文名称', doi: 'https://doi.org/10.1234/EXAMPLE' } };
  assert.equal(defaultDestination(samePaper, result.entries), kept.id);
  const skills = legacyDraft(original, 'skill').entries;
  assert.deepEqual(skills.map(item => [item.values.skillName, item.values.proficiency]), [['C', '熟悉'], ['C++', '熟悉'], ['C#', '熟悉'], ['Python', '掌握']]);
  assert.equal(skills[3].values.description, '用于数据分析');
  assert.equal(defaultDestination(skills[1], [skills[0]]), 'new');
  const more = localImport('专业技能\n评估：熟悉 LLM as Judge、自动化评测集构建、bad case 归因、幻觉检测，能够编写报告。\n图形工具：熟练使用 Blender、FreeCAD 等工具制作模型。').entries;
  assert.deepEqual(more.map(item => item.values.skillName), ['LLM as Judge', '自动化评测集构建', 'bad case 归因', '幻觉检测', 'Blender', 'FreeCAD']);
  assert.equal(more[3].values.description, '能够编写报告');
  assert.equal(more[4].values.description, '等工具制作模型');
});

test('fills selected supplements by structure, preserves existing values and reports website limits', () => {
  const field = (id, label, overrides = {}) => ({ id, label, name: '', autocomplete: '', type: 'text', context: '', groupId: id, formId: 'form', current: '', required: false, blocked: false, maxLength: -1, ...overrides });
  const scan = { scanId: 'supplements', skippedFrames: 0, pageHint: true, fields: [
    field('paper1', '论文题目', { kind: 'publication', groupId: 'row1', context: '论文成果' }),
    field('status1', '发表状态', { kind: 'publication', groupId: 'row1', context: '论文成果' }),
    field('paper2', '论文题目', { kind: 'publication', groupId: 'row2', context: '已发表论文' }),
    field('papers', '科研成果', { kind: 'publication', type: 'textarea' }),
    field('skills', '专业技能', { kind: 'skill', type: 'textarea' }),
    field('generic', '补充说明', { type: 'textarea' }),
  ] };
  const profile = { personal: {}, entries: [
    { id: 'a', kind: 'publication', values: { title: 'Paper A', status: 'Under Review' } },
    { id: 'b', kind: 'publication', values: { title: 'Paper B', status: 'Under Review' } },
    { id: 'c', kind: 'skill', values: { skillName: 'C++', proficiency: '熟悉' } },
    { id: 'd', kind: 'skill', values: { skillName: 'C#' } },
  ] };
  const select = { ids: ['a', 'b', 'c'], allowGeneric: true };
  const plan = makeFillPlan(scan, profile, new Date(), select);
  assert.deepEqual(plan.actions, [{ id: 'paper1', value: 'Paper A' }, { id: 'status1', value: 'Under Review' }, { id: 'skills', value: 'C++（熟悉）' }]);
  const combined = { ...scan, fields: [field('combined', '论文与技能', { type: 'textarea' })] };
  const text = makeFillPlan(combined, profile, new Date(), select).actions[0].value;
  assert.match(text, /Paper A\nUnder Review\n\nPaper B/);
  assert.match(text, /专业技能\nC\+\+/);
  assert.doesNotMatch(text, /C#/);
  const generic = { ...scan, fields: [field('generic', '补充说明', { type: 'textarea', maxLength: 8 })] };
  assert.equal(makeFillPlan(generic, profile).actions.length, 0);
  const tooLong = makeFillPlan(generic, profile, new Date(), select);
  assert.equal(tooLong.actions.length, 0);
  assert.match(tooLong.items[0].detail, /上限 8/);
  const existing = { ...combined, fields: [{ ...combined.fields[0], current: '网页原有资料' }] };
  const different = makeFillPlan(existing, profile, new Date(), select);
  assert.equal(different.actions.length, 0);
  assert.equal(different.items[0].comparison.web, '网页原有资料');
  assert.equal(different.items[0].comparison.archive, different.replacements.get(existing.fields[0].id).value);
  assert.equal(different.items[0].comparison.archive, makeFillPlan(combined, profile, new Date(), select).actions[0].value);
});

test('repairs saved entries in place, preserves existing fields, and is safe to repeat', () => {
  const old = { personal: { skills: '原有技能。' }, entries: [
    { id: 'keep-id', kind: 'project', values: { name: '访客登记助手', version: 'v2', description: `登记并查询访客记录。\n${misplacedSections}` } },
    { id: 'other-id', kind: 'project', values: { name: '独立项目', description: '项目成果：保持原样。' } },
  ] };
  const { profile, repairs } = repairProjectSections(old);
  assert.equal(repairs.length, 1);
  assert.deepEqual(repairs[0].sections, ['实习经历', '科研成果', '专业技能']);
  assert.equal(profile.entries[0].id, 'keep-id');
  assert.equal(profile.entries[0].values.version, 'v2');
  assert.equal(profile.entries[0].values.description, '登记并查询访客记录。');
  assert.deepEqual(profile.entries[1], old.entries[1]);
  assert.match(profile.personal.skills, /原有技能。\n\n编程：熟悉 Python 和 TypeScript。/);
  assert.equal(profile.entries.at(-1).parentId, profile.entries.find(entry => entry.kind === 'internship').id);
  assert.equal(repairProjectSections(profile).repairs.length, 0);
  assert.match(old.entries[0].values.description, /实习简历/);
});

test('imports a resume, targets the original project, appends new details and removes records explicitly', async () => {
  const text = await readFile(new URL('../examples/试用简历.txt', import.meta.url), 'utf8');
  const draft = localImport(text);
  assert.equal(draft.personal.name, '林予舟');
  assert.equal(draft.entries.filter(item => item.kind === 'education').length, 2);
  const choices = Object.fromEntries(draft.entries.map(item => [item.id, { destination: 'new', accepted: Object.keys(item.values) }]));
  const initial = acceptImport(emptyArchive.profile, draft, Object.keys(draft.personal), choices);
  const project = initial.entries.find(entry => entry.kind === 'project');
  const update = localImport('v2 新增移动端提醒。', project);
  const item = update.entries[0];
  const keys = reviewKeys('project', project.values, proposedValues(item, project)).map(field => field.key);
  const updated = acceptImport(initial, update, [], { [item.id]: { destination: project.id, accepted: keys } });
  assert.equal(updated.entries.length, initial.entries.length);
  const after = updated.entries.find(entry => entry.id === project.id);
  assert.equal(after.values.version, 'v2');
  assert.equal(after.values.description, '支持从课表生成提醒。\n新增移动端提醒。');
  assert.deepEqual(reviewKeys('project', after.values, proposedValues(item, after)), []);

  const sameProject = { ...item, targetId: undefined, values: { name: '课程提醒工具 v2' } };
  assert.equal(defaultDestination(sameProject, updated.entries), project.id);
  assert.equal(defaultDestination(sameProject, [...updated.entries, { ...after, id: 'another-record' }]), '');
  assert.equal(removeEntry(updated, project.id).entries.some(entry => entry.id === project.id), false);
});

test('a child project remains under the selected internship and is removed with it', () => {
  const source = '青岚科技实习，产出提醒工具';
  const local = localImport('实习经历\n公司：青岚科技\n实习项目：提醒工具\n项目描述：构建提醒模块');
  assert.equal(local.entries[1].parentId, local.entries[0].id);
  assert.equal(local.entries[1].values.description, '构建提醒模块');
  const draft = modelImport({ internships: [{ company: '青岚科技', source, projects: [{ name: '提醒工具', source, description: '构建提醒模块' }] }] }, source);
  const choices = Object.fromEntries(draft.entries.map(item => [item.id, { destination: 'new', accepted: Object.keys(item.values) }]));
  const profile = acceptImport(emptyArchive.profile, draft, [], choices);
  const [parent, child] = profile.entries;
  assert.equal(child.parentId, parent.id);
  const update = localImport('v2 处理时区', child);
  assert.equal(defaultDestination(update.entries[0], profile.entries, parent.id), child.id);
  const updated = acceptImport(profile, update, [], { [update.entries[0].id]: { destination: child.id, accepted: ['version', 'description'] } });
  assert.equal(updated.entries[1].parentId, parent.id);
  assert.equal(updated.entries[1].values.version, 'v2');
  assert.deepEqual(removeEntry(updated, parent.id).entries, []);
});

test('uses local evidence for fill and leaves existing, sensitive or incompatible fields alone', () => {
  const field = (id, label, overrides = {}) => ({ id, label, name: '', autocomplete: '', type: 'text', context: '', groupId: 'group', formId: 'form', current: '', required: true, blocked: false, maxLength: -1, ...overrides });
  const scan = { scanId: 'example', skippedFrames: 0, pageHint: true, fields: [
    field('name', '姓名'), field('email', '电子邮箱', { current: 'existing@example.com' }), field('phone', '手机号码', { maxLength: 11 }),
    field('emergency', '紧急联系人姓名', { autocomplete: 'name' }), field('agree', '隐私协议', { type: 'checkbox' }),
    field('school', '院校', { kind: 'education' }), field('level', '学历', { kind: 'education', options: [{ label: '请选择', value: '' }, { label: '大学本科', value: 'ba' }] }),
    field('date', '毕业日期', { kind: 'education', type: 'date' }),
  ] };
  const archive = { personal: { name: '测试者', phone: '+8613800000000', email: 'test@example.com' }, entries: [{ id: 'edu', kind: 'education', values: { school: '示例大学', level: '本科', endDate: '2026-06' } }] };
  const result = makeFillPlan(scan, archive);
  assert.deepEqual(result.actions, [{ id: 'name', value: '测试者' }, { id: 'phone', value: '13800000000' }, { id: 'school', value: '示例大学' }, { id: 'level', value: 'ba' }]);
  const mail = result.items.find(item => item.id === 'email');
  assert.equal(mail.status, 'pending');
  assert.equal(mail.comparison.web, 'existing@example.com');
  assert.equal(mail.comparison.archive, 'test@example.com');
  assert.deepEqual(result.replacements.get('email'), { id: 'email', value: 'test@example.com' });
  assert.ok(result.items.filter(item => ['emergency', 'agree', 'date'].includes(item.id)).every(item => item.status === 'pending'));
  assert.equal(matchingOption([{ label: '示例大学', value: '1' }, { label: '示例大学', value: '2' }], '示例大学'), undefined);
});

test('matches each AUI school record across separate forms and flags stale dates', () => {
  const field = (id, label, row, current = '', widget) => ({ id, label, name: '', autocomplete: '', type: 'text', context: '教育经历', kind: 'education', groupId: row, formId: row, current, required: true, blocked: widget === 'aui-linked-select', maxLength: -1, widget });
  const fields = [
    field('start1', '入学时间', '1', '2025-09', 'aui-date'), field('end1', '毕业或预计毕业时间', '1', '', 'aui-date'),
    field('school1', '毕业院校', '1', '远山大学', 'aui-select'), field('major1', '专业', '1', '计算机科学与技术', 'aui-select'),
    field('country1', '毕业院校所在国家/地区', '1', '', 'aui-linked-select'), field('faculty1', '就读院系', '1'),
    field('start2', '入学时间', '2', '2025-09', 'aui-date'), field('end2', '毕业或预计毕业时间', '2', '', 'aui-date'),
    field('school2', '毕业院校', '2', '海湾理工大学', 'aui-select'), field('major2', '专业', '2', '软件工程', 'aui-select'),
    field('level2', '学历', '2', '', 'aui-select'), field('rank2', '学习成绩排名', '2', '', 'aui-select'),
  ];
  const profile = { personal: {}, entries: [
    { id: 'a', kind: 'education', values: { school: '远山大学', major: '计算机科学与技术', startDate: '2025-09', endDate: '至今' } },
    { id: 'b', kind: 'education', values: { school: '海湾理工大学', major: '软件工程', startDate: '2021-09', endDate: '2025-06', level: '本科' } },
  ] };
  const plan = makeFillPlan({ fields, scanId: 'test', skippedFrames: 0, pageHint: true }, profile);
  assert.deepEqual(plan.actions, [{ id: 'end2', value: '2025-06', key: 'endDate' }, { id: 'level2', value: '本科', key: 'level' }]);
  assert.match(plan.items.find(item => item.id === 'start2').detail, /网页已有值与档案不同/);
  assert.match(plan.items.find(item => item.id === 'end1').detail, /至今/);
  assert.match(plan.items.find(item => item.id === 'faculty1').detail, /档案缺少/);
  assert.match(plan.items.find(item => item.id === 'country1').detail, /联动下拉/);
  assert.match(plan.items.find(item => item.id === 'rank2').detail, /档案缺少/);
});

test('only opted-in import extraction can send sanitized content through a paired relay', async () => {
  let calls = 0;
  const { server, token } = createRelay('fake-secret', async (url, options) => {
    calls++;
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer fake-secret');
    assert.equal(JSON.parse(options.body).messages[1].content, '项目 A [证件号已移除]');
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"projects":[{"name":"A"}]}' } }] });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const endpoint = `http://127.0.0.1:${server.address().port}/extract`;
    const options = { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ model: 'deepseek-flash', text: redactForModel('项目 A 123456789012345678') }) };
    assert.equal((await fetch(endpoint, options)).status, 403);
    assert.equal(calls, 0);
    const reply = await fetch(endpoint, { ...options, headers: { ...options.headers, Origin: `chrome-extension://${'a'.repeat(32)}` } });
    assert.deepEqual(await reply.json(), { draft: { projects: [{ name: 'A' }] } });
    assert.equal(calls, 1);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

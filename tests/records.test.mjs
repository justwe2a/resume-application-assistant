import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localImport, modelImport, redactForModel } from '../src/import.ts';
import { acceptImport, cleanProfile, defaultDestination, missingProjectDraft, fields as schema } from '../src/profile.ts';
import { makeFillPlan, matchingOption } from '../src/fill.ts';
import { addKind } from '../src/repeat.ts';

const options = (...labels) => labels.map((label, i) => ({ label, value:'@row:' + i }));
const field = (id, label, other = {}) => ({
  id, label, type:'text', current:'', name:'', autocomplete:'', formId:'1', groupId:'1',
  maxLength:-1, required:true, blocked:false, context:'基本信息', ...other,
});
const scan = fields => ({ fields, pageHint:true, host:'jobs.example.org' });

test('only explicit row additions are recognized and a generic add needs a named section',()=>{
  for (const [name,kind] of Object.entries({'＋ 添加奖学金':'scholarship','增加一段实习经历':'internship',
    '新增项目履历':'project','Add education':'education','添加竞赛奖项':'competition','新增语言情况':'language',
    'Add another certificate':'certificate','添加论文':'publication','添加专业技能':'skill','添加学术会议':'conference',
    '新增发明专利':'patent','添加校园经历':'campus'})) assert.equal(addKind(name),kind);
  assert.equal(addKind('新增','教育经历'),'education');
  for (const action of ['添加','保存并添加奖学金','添加附件','提交','下一步','添加奖学金并保存','添加学历证明']) assert.equal(addKind(action),undefined);
});

test('all structured record types use matched rows and selected entries when planning additions',()=>{
  for (const kind of ['education','internship','project','publication','skill','language','scholarship','competition','patent','conference','campus','certificate']) {
    const {key,label} = schema[kind][0];
    const entries=['已有记录','补充记录'].map((value,i)=>({id:'r'+i,kind,values:{[key]:value}}));
    const run = (current,selection) => makeFillPlan({...scan([field('row1',label,{kind,current})]),adders:{[kind]:'button'}},
      {personal:{},entries},new Date(),selection);
    assert.deepEqual(run('已有记录').additions,[{kind,entryId:'r1',title:'补充记录',count:1}],kind);
    assert.equal(run('其他手填内容').additions.length,0,kind);
    if (kind==='skill'||kind==='publication') assert.equal(run('已有记录',{ids:['r0']}).additions.length,0);
  }
  const aggregate = field('summary','专业技能',{type:'textarea',kind:'skill'});
  const result = makeFillPlan({...scan([aggregate]),adders:{skill:'button'}},{personal:{},entries:['Python','SQL'].map(skillName=>({kind:'skill',id:skillName,values:{skillName}}))});
  assert.deepEqual(result.additions,[]);
});

test('conflicts respect record identity, field limits, date precision, and masks', () => {
  const work = { id: 'work', kind: 'internship', values: { company: '青岚科技', endDate: '2026-10', description: '新版岗位职责' } };
  const profile = { personal: { idNumber: '00000000000000000X', name: '测试姓名' }, entries: [work] };
  const employer = field('employer', '公司名称', { kind: 'internship', current: '青岚科技' });
  const duty = field('duty', '主要职责与业绩', { kind: 'internship', current: '旧版', type: 'textarea', maxLength: 3 });
  const date = field('end', '结束时间', { kind: 'internship', current: '12/01/2026', mask: 'DD/MM/YYYY' });
  const masked = field('id', '身份证号', { current: '•••' });
  const form = scan([employer, duty, date, masked]);
  const protectedPlan = makeFillPlan(form, profile);
  assert.deepEqual(protectedPlan.actions, []);
  assert.equal(protectedPlan.replacements.size, 0);
  assert.equal(protectedPlan.items[1].comparison.archive, work.values.description);
  assert.match(protectedPlan.items[1].detail, /超出网页上限/);
  assert.equal(protectedPlan.items[2].comparison.web, date.current);
  assert.equal(protectedPlan.items[3].comparison, undefined);
  assert.doesNotMatch(JSON.stringify(protectedPlan.items), /0000000000/);
  const dates = makeFillPlan(form, profile, new Date(), undefined, true);
  assert.equal(dates.replacements.get('end').value, '01/10/2026');
  assert.equal(dates.items[2].comparison.target, '01/10/2026');
  assert.equal(dates.items[2].reviewDate, true);
  const ambiguous = makeFillPlan(form, { ...profile, entries: [work, { ...work, id: 'other' }] });
  assert.ok(ambiguous.items.every(item => !item.comparison));
  const names = makeFillPlan(scan([field('1', '姓名', { current:'甲' }), field('2', '姓名', { current:'乙' }), masked]), profile);
  assert.ok(names.items.every(item => !item.comparison));
});

test('language levels prefer literal options and only pair 熟练 with 日常会话 for language records', () => {
  const key='languageProficiency';
  const imported=localImport('语言情况\n英语：日常会话\n日语 熟练').entries.filter(e=>e.kind==='language');
  assert.deepEqual(imported.map(e=>e.values.proficiency),['日常会话','熟练']);
  for (const [saved,other] of [['熟练','日常会话'],['日常会话','熟练']]) {
    assert.equal(matchingOption(options(other,saved),saved,key).label,saved);
    assert.equal(matchingOption(options(other,other),saved,key),undefined);
    assert.equal(matchingOption(options(other),saved,'proficiency'),undefined);
    assert.equal(matchingOption(options('母语／双语','无障碍商务沟通','商务会话','入门'),saved,key),undefined);
    assert.equal(matchingOption([{value:saved,label:'商务会话'}],saved,key),undefined);
    const profile={personal:{},entries:[{id:'en',kind:'language',values:{language:'英语',proficiency:saved}}]};
    const language=field('lang','语言类型',{kind:'language',current:'英语'});
    const level=field('p','语言水平',{kind:'language',type:'select-one',options:options('商务会话',other)});
    const plan=makeFillPlan(scan([language,level]),profile);
    assert.deepEqual(plan.actions,[{id:'p',value:'@row:1'}]);
    const after=makeFillPlan(scan([language,{...level,current:'@row:1'}]),profile);
    assert.equal(after.items.find(i=>i.id==='p').status,'existing');
    assert.deepEqual(after.actions,[]);
  }
  assert.equal(matchingOption(options('日常会话'),'CET-6',key),undefined);
  assert.equal(matchingOption(options('日常会话'),'JLPT N1',key),undefined);
});

test('English six is a distinct exam and equivalent labels match both imports and webpage rows', () => {
  const english = {id:'l',kind:'language',values:{language:'英语',certificate:'CET-6',score:'550'}};
  for (const label of ['CET 6','CET6','CET-6','英语六级','大学英语六级','大学英语六级考试','大学英语六级（CET-6）']) {
    const rows = localImport('专业技能\n其他工具与语言：' + label + '，日语 JLPT N1。').entries.filter(item=>item.kind==='language');
    assert.equal(rows.filter(row => row.values.language === '英语').length, 1, label);
    assert.equal(defaultDestination(rows[0], [english]), 'l', label);
    assert.equal(matchingOption(options('英语四级','英语专业四级','英语六级','英语专业八级'), label, 'certificate').label, '英语六级');
  }
  assert.equal(matchingOption(options('英语四级','英语专业八级'), '六级','certificate'), undefined);
  assert.equal(matchingOption(options('英语六级','CET6'), '六级','certificate'), undefined);
  assert.equal(matchingOption(options('英语专业四级'), 'CET-4','certificate'), undefined);
  assert.equal(matchingOption(options('英语六级'), 'CET-6','name'), undefined);
  const language = (id,label,current) => field(id,label,{current,kind:'language',context:'语言情况'});
  const exam = makeFillPlan(scan([language('l','语言类型','英语'),language('c','语言考试','')]),{personal:{},entries:[english]});
  assert.equal(exam.actions.find(a=>a.id==='c')?.value,'CET-6');
  const result = makeFillPlan(scan([language('l','语言','英语'),language('c','证书','英语六级'),language('s','成绩','')]),{personal:{},entries:[english]});
  assert.deepEqual(result.actions,[{ id:'s',value:'550' }]);
  assert.equal(result.items[1].status,'existing');
});

test('one-click ID filling on HTTPS keeps manual data out of import and verifies the document type', () => {
  const personal = { nativePlace:'江苏省南京市', ethnicity:'汉族', idNumber:'00000000000000000x' };
  const raw = '民族：汉族｜籍贯：江苏省南京市｜身份证号：' + personal.idNumber;
  assert.deepEqual(localImport(raw).personal,{});
  assert.deepEqual(modelImport({personal},raw).personal,{});
  assert.doesNotMatch(redactForModel(raw),/汉族|南京|0000/);
  const profile = cleanProfile({ personal, entries:[] });
  const id = field('id','证件号码',{name:'idNumber'});
  const plan = (fields, origin='https://jobs.example.org') => makeFillPlan({...scan(fields),origin},profile);
  const type = field('type','证件类型',{current:'居民身份证'});
  assert.deepEqual(plan([type,id]).actions,[{id:'id',value:personal.idNumber.toUpperCase()}]);
  assert.deepEqual(plan([{...type,current:'中国居民身份证'},id]).actions,[{id:'id',value:personal.idNumber.toUpperCase()}]);
  assert.doesNotMatch(JSON.stringify(plan([type,id]).items),/0000/);
  assert.equal(plan([type,id],'http://jobs.example.org').actions.length,0);
  assert.equal(plan([{ ...id, label:'身份证号码' }]).actions.length,1);
  assert.equal(plan([{ ...type, current:'护照' },{ ...id, label:'身份证号' }]).actions.length,0);
  for (const fields of [[id],[{...type,current:'护照'},id],[type,{...id,current:'•••'}],[type,{...id,context:'家庭成员'}],
    [type,{...id,label:'护照号码'}],[type,{...id,type:'password'}],[type,{...id,blocked:true}],[type,id,{...id,id:'2'}]]) {
    assert.equal(plan(fields).actions.length,0);
  }
  const result = plan([field('a','籍贯',{options:options('北京','江苏','安徽')}),field('b','民族',{options:options('汉','回')})]);
  assert.deepEqual(result.actions,[{id:'a',value:'@row:1'},{id:'b',value:'@row:0'}]);
});

test('a partially filled scholarship uses only unique evidence, reporting other unplaced awards', () => {
  const records = ['2025新生奖学金','2026学业奖学金'].map((name, i) =>
    ({id:'s'+i,kind:'scholarship',values:{name,grade:i?'三等奖':'二等奖',scope:'校级',awardDate:(2025+i)+'-10'}}));
  const fields = ['奖学金级别','奖学金名称','奖项等级','获奖时间'].map((label,i) => field('a'+i,label,{kind:'scholarship'}));
  const run = () => makeFillPlan(scan(fields),{personal:{},entries:records});
  fields[0].current='校级';
  assert.equal(run().actions.length,0);
  fields[2].current='三等奖';
  assert.deepEqual(run().actions.map(action=>action.value), ['2026学业奖学金','2026-10']);
  assert.deepEqual(run().remainingAwards, ['2025新生奖学金']);
  fields[1].current='2026学业奖学金';
  fields[2].current='一等奖';
  assert.deepEqual(run().actions.map(action=>action.value), ['2026-10']);
  assert.equal(run().items[2].comparison.web,'一等奖');
});

test('a partial scholarship title only suggests a comparison, never binds the details without confirmation', () => {
  const name = field('title','奖学金名称',{kind:'scholarship',current:'远山硕士研究生学业学金'});
  const grade = field('grade','奖项等级',{kind:'scholarship'});
  const rows = ['2025远山硕士新生奖学金','2026远山硕士学业奖学金','2025远山硕士学业奖学金'].map((name,i) =>
    ({id:String(i), kind:'scholarship', values:{name,grade:'三等奖'}}));
  const run = (count,current=name.current) => makeFillPlan(scan([{...name,current},grade]), { personal:{}, entries: rows.slice(0,count) });
  assert.deepEqual(run(2).actions,[]);
  assert.equal(run(2).items[0].comparison.archive,rows[1].values.name);
  assert.equal(run(3).items[0].comparison,undefined);
  assert.equal(run(2,'2024远山硕士学业奖学金').items[0].comparison,undefined);
  assert.equal(run(2,rows[1].values.name).actions[0].value,'三等奖');
});

test('internship project survives model role drift, scoped supplements, persistence and repeated review', () => {
  const body = '实习经历\n公司：青岚科技有限公司\n岗位：软件研发实习生\n开始时间：2026.07\n结束时间：2026.10\n实习项目：工单日志平台\n项目介绍：提供查询功能。';
  const parent = {id:'saved',kind:'internship',values:{company:'青岚科技有限公司',role:'软件研发实习生',startDate:'2026.07',endDate:'2026.10',description:'保留用户原文'}};
  const old = { personal:{},entries:[parent] };
  const model = {internships:[{...parent.values,role:'开发实习生',startDate:'2026-07',endDate:'2026-10'}]};
  const full = modelImport(model,body);
  assert.equal(full.entries.filter(entry=>entry.kind==='internship').length,1);
  for (const draft of [missingProjectDraft(old,full),localImport(body,parent),modelImport({values:{description:'不覆盖'}},body,parent),
    localImport('实习项目：工单日志平台\n项目介绍：提供查询功能。',parent)]) {
    const [owner,project] = draft.entries;
    assert.equal(owner.targetId,parent.id);
    assert.equal(project.parentId,owner.id);
    const saved = cleanProfile(acceptImport(old,draft,[],{[owner.id]:{destination:parent.id,accepted:[]},
      [project.id]:{destination:'new',accepted:['name','description']}}));
    assert.deepEqual(saved.entries[0],parent);
    assert.equal(saved.entries[1].parentId,'saved');
    assert.equal(saved.entries[1].values.name,'工单日志平台');
    assert.deepEqual(missingProjectDraft(saved,localImport(body)).entries,[]);
  }
  assert.equal(defaultDestination(full.entries[0],[parent,{...parent,id:'alternative'}]),'');
  assert.equal(defaultDestination(full.entries[0],[{...parent,values:{...parent.values,endDate:'2026-11'}}]),'');
  const lost = cleanProfile({entries:[{id:'p',parentId:'missing',kind:'project',values:{name:'保留项目'}}]});
  assert.deepEqual(lost.entries,[{id:'p',kind:'project',values:{name:'保留项目'}}]);
});

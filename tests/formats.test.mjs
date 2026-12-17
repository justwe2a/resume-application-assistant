import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateMask, formatDate, phonePrefix, yearMonthDay } from '../src/formats.ts';
import { makeFillPlan, matchingOption } from '../src/fill.ts';

function field(id, label, options = {}) {
  return { id, label, name: '', type: 'text', autocomplete: '', context: '教育经历', kind: 'education',
    current: '', required: true, blocked: false, maxLength: -1, formId: 'f', groupId: 'g', ...options };
}
const plan = (fields, values, firstDay = false, host = 'jobs.example.org') =>
  makeFillPlan({ fields, host, pageHint: true }, { personal: {}, entries: [{ id: 'e1', kind: 'education', values }] }, new Date(), undefined, firstDay);
const date = { widget: 'aui-date' };
const site = 'career.huawei.com';

test('read Chinese and numeric resume dates strictly and honor website formatting and precision', () => {
  for (const value of ['２０２５.９', '2025-09', '2025 / 9', '2025年9月', '202509']) {
    assert.deepEqual(yearMonthDay(value), { year: 2025, month: 9, day: null });
  }
  for (const invalid of ['2023-02-29','2024-02-30','2025.13','2024-00-03','2025.09至2026.08','至今','2025-07-00']) {
    assert.equal(yearMonthDay(invalid), undefined);
  }
  for (const [mask, value] of [
    ['YYYY-MM','2024-02'], ['MM/YYYY','02/2024'], ['YYYY.M','2024.2'], ['YYYY/MM/DD','2024/02/29'],
    ['YYYY年MM月DD日','2024年02月29日'], ['MM/DD/YYYY','02/29/2024'], ['DD/MM/YYYY','29/02/2024'], ['YYYYMMDD','20240229'],
  ]) {
    assert.equal(dateMask('请输入 ' + mask), mask);
    assert.equal(formatDate('2024.2.29', { type: 'text', mask, maxLength: -1 }), value);
  }
  assert.equal(formatDate('2025.11.5', {type: 'month'}), '2025-11');
  assert.equal(formatDate('2025.11', {type: 'date'}), undefined);
  assert.equal(formatDate('2025.11.5', {type: 'date', mask: 'MM/DD/YYYY'}), '2025-11-05');
});

test('day completion is explicit, marked and local to the plan, never changes birthdays or original data', () => {
  const inputs = [field('start', '入学时间', date), field('end', '毕业或预计毕业时间', date)];
  const data = { school: '远山大学', startDate: '2025.09', endDate: '2028.6' };
  assert.deepEqual(plan(inputs, data).actions.map(a => a.value), ['2025-09','2028-06']);
  assert.equal(plan(inputs, data, false, site).actions.length, 0);
  const result = plan(inputs, data, true, site);
  assert.deepEqual(result.actions.map(a => a.value), ['2025-09-01','2028-06-01']);
  assert.ok(result.items.every(item => item.reviewDate && /补齐/.test(item.preview)));
  assert.equal(data.endDate, '2028.6');
  const varied = [field('start', '入学时间', {type: 'month'}), field('end', '毕业日期', {mask:'DD/MM/YYYY'})];
  assert.deepEqual(plan(varied, data, true).actions.map(a => a.value), ['2025-09', '01/06/2028']);
  assert.equal(plan(inputs, { ...data, endDate: '至今', startDate: '2025-02-30' }, true, site).actions.length, 0);
  const birth = field('birth', '出生日期', { kind: undefined, context: '', type:'date' });
  assert.equal(makeFillPlan({ fields: [birth], pageHint: true }, { personal: { birthDate: '2002-09' }, entries: [] }, new Date(), undefined, true).actions.length, 0);
});

test('rechecking a localized start date matches the same row and retains the first-day warning', () => {
  const data = { school: '远山大学', startDate: '2025.09', endDate: '2028.6' };
  const recheck = (mask, current) => plan([
    field('start','入学时间',{ mask, current }), field('end','毕业日期',{ type: 'month' }),
  ], data, true);
  for (const [mask, display] of [['DD/MM/YYYY','01/09/2025'],['MM/DD/YYYY','09/01/2025'],['MM.YYYY','09.2025']]) {
    const result = recheck(mask, display);
    assert.deepEqual(result.actions, [{ id: 'end', value: '2028-06' }]);
    assert.equal(!!result.items[0].reviewDate, mask.includes('D'));
  }
  assert.equal(recheck('MM/DD/YYYY', '01/09/2025').actions.length, 0);
  assert.equal(recheck(undefined, '01/09/2025').actions.length, 0);
});

test('issuer matches China or mainland China in either direction, but prefers the archive spelling', () => {
  const menu = (...labels) => labels.map((label,i) => ({ label, value: '@row:' + i }));
  const others = ['中国香港','中国台湾','中国澳门'];
  for (const [archive, web] of [['中国','中国大陆'], ['中国大陆','中国']]) {
    assert.equal(matchingOption(menu(...others, web), archive, 'idCountry').label, web);
    assert.equal(matchingOption(menu(web, archive), archive, 'idCountry').label, archive);
    assert.equal(matchingOption(menu(web, web), archive, 'idCountry'), undefined);
    assert.equal(matchingOption(menu(...others), archive, 'idCountry'), undefined);
    assert.equal(matchingOption(menu(web), archive, 'schoolCountry'), undefined);
    const input = field('issuer', '证件签发地区', {kind:undefined, context:'', options:menu(web)});
    const planIssuer = current => makeFillPlan({fields:[{...input,current}],pageHint:true}, {personal:{idCountry:archive}, entries:[]});
    assert.equal(planIssuer('').actions[0].value, '@row:0');
    assert.equal(planIssuer('@row:0').items[0].status, 'existing');
    assert.equal(planIssuer('@row:0').actions.length, 0);
  }
  assert.equal(matchingOption([{label:'中国澳门',value:'中国'}], '中国', 'idCountry'), undefined);
});

test('choose by the actual meaning of 学制 and unique rank options without changing the percentile', () => {
  const data = { school: '远山大学', level: '硕士研究生', duration: '硕士研究生', studyMode: '全日制', rank: '前20%' };
  const menu = labels => labels.map((label,i) => ({ label, value: '@row:' + i }));
  const items = [field('type', '学制', { widget: 'aui-select' }), field('rank','成绩排名',{ options: menu(['TOP5%', 'TOP10%', 'TOP20%', 'TOP25%']) })];
  assert.deepEqual(plan(items, data, true, site).actions.map(a=>a.value), ['全日制','@row:2']);
  assert.equal(plan(items, { ...data, studyMode: '' }, true, site).items[0].edit.key, 'studyMode');
  assert.equal(plan(items, { ...data, studyMode: '' }, true, site).actions.length, 1);
  const select = labels => field('type','学制',{options: menu(labels)});
  assert.equal(plan([select(['非全日制','全日制'])], data).actions[0].value, '@row:1');
  assert.equal(plan([select(['三年制','四年'])], { ...data, duration:'3 年' }).actions[0].value, '@row:0');
  assert.equal(matchingOption(menu(['TOP10%','TOP25%','10%-20%']), '前20%', 'rank'), undefined);
  assert.equal(matchingOption(menu(['TOP20%','前20%']), '前20%', 'rank'), undefined);
  assert.equal(phonePrefix('+86 13800000000'), '+86');
  assert.equal(phonePrefix('13800000000'), undefined);
  assert.equal(matchingOption(menu(['中国（+86）','日本（+81）']), '+86', 'phoneCode').value, '@row:0');
});

test('use the smallest eligible TOP tier, report the conversion and keep the original rank', () => {
  const menu = (...labels) => labels.map((label,i) => ({ label, value: '@row:' + i }));
  const options = menu('TOP50%', 'TOP5%', 'TOP25%', 'TOP20%', 'TOP10%', '其他');
  const rank = field('rank','学习成绩排名',{options});
  const data = { school:'示例大学', rank:'前15%' };
  const school = field('school','毕业院校',{current:data.school});
  const result = plan([rank], data);
  assert.equal(result.actions[0].value, '@row:3');
  assert.match(result.items[0].rankNote, /前15%.*TOP20%/);
  assert.equal(data.rank, '前15%');
  assert.equal(plan([{ ...rank, current:'@row:3' },school], data).items[0].status, 'existing');
  assert.equal(plan([{ ...rank, current:'@row:4' },school], data).items[0].status, 'pending');
  assert.equal(matchingOption(options, '排名前５．５％', 'rank').label, 'TOP10%');
  for (const text of ['前60%','第15名','前0%','10%-20%']) assert.equal(matchingOption(options,text,'rank'),undefined);
  assert.equal(matchingOption(menu('TOP5%','TOP20%','前20%'),'前15%','rank'),undefined);
  assert.equal(matchingOption(options, '前15%', 'score'), undefined);
});

test('a project title split across role and name requires an exact combined match', () => {
  const record = { id:'p', kind:'project', values: { name:'Demo-Tool：日志管理平台', startDate:'2026.8', endDate:'2026.11' } };
  const project = (id, label, current) => field(id,label,{kind:'project',context:'项目经历',current});
  const inputs = [project('title','项目名称','日志管理平台'), project('role','项目角色','Demo-Tool'),
    project('start','开始时间','2026-08-01'), project('end','结束时间','')];
  const run = () => makeFillPlan({ fields: inputs, pageHint:true }, {personal:{}, entries:[record]});
  assert.deepEqual(run().actions, [{id:'end', value:'2026-11'}]);
  inputs[1].current = '另一个项目';
  assert.equal(run().actions.length, 0);
});

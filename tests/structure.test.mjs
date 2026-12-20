import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parsePath} from '../src/structure.ts';
import {makeFillPlan} from '../src/fill.ts';
import {cleanProfile} from '../src/profile.ts';

const field=(label,extra={})=>({id:label,label,name:'',formId:'f',groupId:'g',context:'',current:'',required:true,blocked:false,type:'text',autocomplete:'',maxLength:-1,...extra});
const scan=fields=>({pageHint:true,origin:'https://apply.example.org',host:'apply.example.org',fields});

test('paths use row indices and sections, never array order or unrelated fields',()=>{
  const a=parsePath('education[1].school');
  assert.equal(a.group,parsePath('education.1.education_type').group);
  assert.notEqual(a.group,parsePath('education[0].degree').group);
  assert.equal(parsePath('education[0][fieldOfStudy]').label,'专业');
  assert.equal(parsePath('application.projects.0.role').label,'项目角色');
  assert.equal(parsePath('internship[2].title').label,'职位名称');
  assert.equal(parsePath('campus[1].name').kind,'campus');
  assert.equal(parsePath('emergency[1].name'),undefined);
});

test('project title with appended URL requires both fields, keeps path case outside GitHub',()=>{
  const values={name:'智能工具 (Lab)',link:'https://example.org/Lab',role:'设计'};
  const profile={personal:{},entries:[{kind:'project',id:'a',values}]};
  const run=name=>makeFillPlan(scan([field('项目名称',{kind:'project',current:name}),field('项目角色',{kind:'project'})]),profile);
  assert.equal(run('智能工具（Lab）| GitHub:https://example.org/Lab').actions.length,1);
  for(const title of ['智能工具（Lab）| GitHub:https://example.org/lab','其他 | https://example.org/Lab','智能工具 (Lab) | https://other.example.org/Lab'])
    assert.equal(run(title).actions.length,0);
  assert.equal(run('智能工具（Lab）| GitHub:https://example.org/Lab').replacements.size,0);
});

test('attendance mode alone does not infer admission, nationality, hometown or work location',()=>{
  const values={school:'A大学',studyMode:'全日制'};
  const profile={personal:{idCountry:'中国',nativePlace:'江苏',city:'南京'},entries:[{id:'s',kind:'education',values}]};
  const fields=[field('学校名称',{kind:'education',current:'A大学'}),field('学历类型',{kind:'education',options:[{label:'统招全日制',value:'1'},{label:'自考',value:'2'}]}),
    field('国籍（地区）'),field('家乡'),field('期望工作地点')];
  assert.deepEqual(makeFillPlan(scan(fields),profile).actions,[]);
  values.educationType='统招全日制';
  Object.assign(profile.personal,{nationality:'中国',hometown:'苏州',targetCity:'上海'});
  assert.deepEqual(makeFillPlan(scan(fields),cleanProfile(profile)).actions.map(a=>a.value),['1','中国','苏州','上海']);
});

test('composite identity number requires exactly one confirmed type and an HTTPS application',()=>{
  const profile={personal:{idNumber:'00000000000000000X'},entries:[]};
  const run=(current,origin)=>makeFillPlan({...scan([field('证件类型',{current,widget:'choice',type:'combobox'}),field('证件号码')]),origin},profile);
  assert.equal(run('中国 - 居民身份证','https://jobs.example.org').actions.length,1);
  assert.equal(run('中国 - 护照','https://jobs.example.org').actions.length,0);
  assert.equal(run('中国 - 居民身份证','http://jobs.example.org').actions.length,0);
});

test('only a verified empty section on a recruitment page can initiate a first addition',()=>{
  const profile={personal:{},entries:[{id:'p',kind:'project',values:{name:'项目甲'}}]};
  const run=props=>makeFillPlan({...scan([]),adders:{project:'add'},...props},profile).additions;
  assert.equal(run({}).length,0);
  assert.equal(run({emptySections:['project'],pageHint:false}).length,0);
  assert.equal(run({emptySections:['project']}).length,1);
  assert.equal(run({emptySections:['project'],fields:[field('项目名称',{kind:'project',current:'其他项目'})]}).length,0);
});

test('a work opt-out cannot suppress an independent empty internship or override an internship opt-out',()=>{
  const profile={personal:{},entries:[{id:'work',kind:'internship',values:{company:'样例科技'}}]};
  const check=(label,verified=true)=>{
    const toggle=field(label,{kind:'internship',type:'checkbox',current:'on'});
    return makeFillPlan({...scan([toggle]),adders:{internship:'add'},emptySections:verified?['internship']:[]},profile);
  };
  assert.equal(check('没有工作经历').additions[0].entryId,'work');
  assert.deepEqual(check('没有工作经历').actions,[]);
  assert.deepEqual(check('没有实习经历').additions,[]);
  assert.deepEqual(check('没有工作经历',false).additions,[]);
});

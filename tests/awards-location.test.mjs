import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeFillPlan,matchingOption} from '../src/fill.ts';
import {placePath,samePlace} from '../src/locations.ts';
import {generalAward} from '../src/repeat.ts';

const records=[
  {kind:'scholarship',id:'s1',values:{name:'入学奖学金',awardDate:'2024.10'}},
  {kind:'scholarship',id:'s2',values:{name:'学业奖学金',awardDate:'2025.10'}},
  {kind:'competition',id:'c',values:{name:'数学竞赛'}},
];
const shared={host:'example.org',pageHint:true,combinedAwards:true,fields:[],adders:{competition:'add'},emptySections:['competition']};
const plan=(scan,entries=records)=>makeFillPlan(scan,{personal:{},entries});
const title=(current,groupId='group')=>({kind:'competition',type:'text',name:'',context:'获奖',label:'获奖名称',current,formId:'f',groupId,
  id:groupId,required:true,maxLength:-1,blocked:false,autocomplete:''});

test('a general awards section covers competitions and scholarships, but dedicated sections are independent',()=>{
  for (const heading of ['获奖','获奖经历','Awards','Honors and Awards']) assert.equal(generalAward(heading),true);
  assert.equal(generalAward('竞赛经历'),false);
  assert.equal(plan(shared).additions[0].count,3);
  assert.equal(plan({...shared,combinedAwards:false}).additions[0].count,1);
  const separate=plan({...shared,emptySections:['competition','scholarship'],adders:{competition:'a',scholarship:'b'}});
  assert.deepEqual(separate.additions.map(a=>[a.kind,a.count]),[['competition',1],['scholarship',2]]);
  assert.equal(plan({...shared,fields:[{...title(''),label:'比赛名称'}]}).actions[0].value,'数学竞赛');
});

test('a shared section reuses the second row and never duplicates a matched or uncertain award',()=>{
  const existing=title('学业奖学金');
  const rows=plan({...shared,fields:[existing,title('','blank')]});
  assert.equal(rows.actions[0].value,'入学奖学金');
  assert.equal(rows.items.find(i=>i.id==='blank').edit.kind,'scholarship');
  assert.equal(rows.additions[0].entryId,'c');
  assert.equal(plan({...shared,fields:[title('手写记录')]}).additions.length,0);
  assert.equal(plan(shared,[records[0],{...records[0],id:'copy'}]).additions.length,0);
});

test('provincial and city components support equivalent names but require an unambiguous leaf',()=>{
  assert.deepEqual(placePath('江苏省南京市'),['江苏','南京']);
  assert.equal(samePlace('南京','中国大陆 / 江苏省 / 南京市'),true);
  assert.equal(samePlace('江苏省南京市','江苏省'),false);
  assert.equal(samePlace('吉林省吉林市','辽宁省吉林市'),false);
  const list=['甲省/新城市','乙省/新城市'].map((label,i)=>({label,value:String(i)}));
  assert.equal(matchingOption(list,'新城市','hometown'),undefined);
  assert.equal(matchingOption(list,'甲省-新城市','hometown').value,'0');
});

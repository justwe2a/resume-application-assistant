import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { makeFillPlan } from '../src/fill.ts';

const script = await build({ entryPoints:['src/content.ts'], bundle:true,write:false,format:'iife' });
const browser=await chromium.launch({executablePath:chromium.executablePath(),headless:true});
const profile={personal:{gender:'女',targetCity:'上海'},entries:[
  {kind:'education',id:'a',values:{school:'甲大学',level:'硕士',major:'材料',studyMode:'全日制',startDate:'2025.09',endDate:'2028.6'}},
  {kind:'education',id:'b',values:{school:'乙大学',level:'本科',major:'历史',studyMode:'非全日制',startDate:'2021.09',endDate:'2025.06'}},
  {kind:'project',id:'p',values:{name:'研究平台（Lab）',link:'https://github.com/example/Lab',role:'开发'}},
  {kind:'scholarship',id:'s',values:{name:'入学奖学金'}},
]};
const combo=(id,label,current,options)=>'<div><label>'+label+' *</label><div id="'+id+'"><div tabindex="0" role="combobox" aria-expanded="false" data-options="'+options+'">'+current+'</div></div></div>';
const education=(i,school,major,level,start,end)=>
  '<article>'+combo('education['+i+'].school','学校名称',school,'')+combo('education['+i+'].degree','学历',level,'')+
  '<label>专业<input id="education['+i+'].fieldOfStudy" value="'+major+'"></label>'+
  '<div><label>起止时间 *</label><div><div class="part">'+start+'</div><div class="part">'+end+'</div><input style="width:0;opacity:0"></div></div>'+
  combo('education['+i+'].education_type','学历类型','','全日制,非全日制')+'</article>';
try {
  const page=await browser.newPage();
  await page.route('http://localhost/**',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:'<title>投递简历</title><form>'+
    combo('gender','性别','','男,女')+
    combo('','期望工作地点','<input aria-label="filter select">','上海,南京')+
    education(0,'乙大学','历史','本科','2021 - 09','2025 - 06')+
    education(1,'甲大学','材料','硕士','2025 - 09','YYYY - MM')+
    '<label>项目名称<input id="project[0].name" value="研究平台(lab) | GitHub:https://github.com/example/lab"></label>'+
    '<label>项目链接<input id="project[0].link"></label><label>项目角色<input id="project[0].role"></label>'+
    '<section><h3>奖学金</h3><button type="button" id="new">添加</button></section>'+
    '<button type="submit">添加</button><button>保存</button><button>提交</button></form>'}));
  await page.goto('http://localhost/apply');
  await page.evaluate(()=>{
    window.chrome={runtime:{id:'test',onMessage:{addListener(fn){window.listen=fn}}}};
    document.querySelector('form').onsubmit=e=>{e.preventDefault();window.submitted=true};
    document.querySelector('#new').onclick=e=>e.currentTarget.insertAdjacentHTML('beforebegin','<label>奖学金名称<input id="scholarship[0].name"></label>');
    for(const node of document.querySelectorAll('[role=combobox]')) node.onclick=()=>{
      node.setAttribute('aria-expanded','true');
      const menu=document.createElement('div');
      menu.setAttribute('role','listbox');
      for(const option of node.dataset.options.split(',')){
        const item=document.createElement('div');
        item.setAttribute('role','option');item.textContent=option;
        item.onclick=()=>{node.textContent=option;node.setAttribute('aria-expanded','false');menu.remove()};
        menu.append(item);
      }
      setTimeout(()=>document.body.append(menu),10);
    };
    for(const part of document.querySelectorAll('.part')) part.onclick=()=>{
      const menu=document.createElement('div');
      for(const count of [20,12]){
        const list=document.createElement('div');
        list.innerHTML='<div></div>';
        for(let i=1;i<=count;i++){
          const opt=document.createElement('div');opt.textContent=count===20?String(2015+i):String(i).padStart(2,'0');
          opt.onclick=()=>{part.textContent=part.textContent.replace(count===20?'YYYY':'MM',opt.textContent);if(count===12)menu.remove()};
          list.append(opt);
        }
        list.insertAdjacentHTML('beforeend','<div>至今</div>');
        menu.append(list);
      }
      document.body.append(menu);
    };
  });
  await page.addScriptTag({content:script.outputFiles[0].text});
  const send=message=>page.evaluate(msg=>new Promise(resolve=>window.listen(msg,{id:'test'},resolve)),message);
  const first=await send({type:'scan'});
  const start=makeFillPlan(first,profile);
  assert.deepEqual(start.additions.map(a=>a.entryId),['s']);
  const scan=await send({type:'append',scanId:first.scanId,kind:'scholarship',buttonId:first.adders.scholarship,fields:[]});
  const plan=makeFillPlan(scan,profile);
  const labels=plan.actions.map(a=>[plan.items.find(i=>i.id===a.id).label,a.value]);
  console.log(labels);
  assert.deepEqual(labels.map(a=>a[1]).sort(),['女','上海','非全日制','全日制','2028-06','开发','https://github.com/example/Lab','入学奖学金'].sort());
  assert.ok(labels.some(([label,value])=>label.includes('甲大学')&&value==='2028-06'));
  const result=await send({type:'apply',scanId:scan.scanId,actions:plan.actions});
  assert.ok(Object.values(result).every(value=>value===true),JSON.stringify(result));
  const final=await send({type:'scan'});
  assert.deepEqual(makeFillPlan(final,profile).actions,[]);
  assert.equal(await page.evaluate(()=>!!window.submitted),false);
  assert.equal(await page.locator('.part').last().innerText(),'2028 - 06');
  console.log('Structured controls, reverse order, range, empty section and repeat passed.');
  const awards={personal:{hometown:'江苏省南京市'},entries:[2025,2026].map(year=>({
    id:'s'+year,kind:'scholarship',values:{name:year+'学业奖学金',awardDate:year+'.10',grade:'三等奖',scope:'校级',issuer:'示例大学'}
  }))};
  await page.evaluate(()=>{
    document.body.innerHTML='<form><div><label>家乡</label><div id="hometownCityCode"><div role="combobox"><input></div></div></div>'+
      '<div><div>获奖</div><div><div class="form-add" style="cursor:pointer">＋ 添加</div></div></div>'+
      '<input aria-label="姓名" value="保留姓名"><button>提交</button></form>';
    document.querySelector('form').onsubmit=e=>{window.submitted=true;e.preventDefault()};
    const trigger=document.querySelector('[role=combobox]');
    trigger.onclick=()=>{
      const tree=document.createElement('div');tree.setAttribute('role','tree');
      tree.innerHTML='<div role="treeitem">中国大陆</div>';
      document.body.append(tree);
      trigger.querySelector('input').oninput=e=>{
        if(e.target.value!=='南京') return;
        setTimeout(()=>{
          tree.innerHTML='<div role="treeitem">江苏省<div role="group"><div role="treeitem"><span>南京市</span></div></div></div>';
          tree.querySelector('span').onclick=()=>setTimeout(()=>{trigger.textContent='南京市';tree.remove()},110);
        },35);
      };
    };
    window.addCalls=0;
    document.querySelector('.form-add').onclick=e=>{
      const i=window.addCalls++;
      e.currentTarget.insertAdjacentHTML('beforebegin','<div><label>获奖名称<input id="award['+i+'].name"></label>'+
        (i===0 ? '<label>获奖时间<input type=month id="award['+i+'].time"></label>' :
          '<div><div>获奖时间</div><div><input readonly placeholder="YYYY"></div></div>')+
        '<label>描述<textarea id="award['+i+'].desc"></textarea></label></div>');
      if (i===1) {
        const input=document.querySelector('[placeholder=YYYY]');
        let firstOpen=true;
        input.onclick=()=>{
          const grid=document.createElement('div');
          grid.innerHTML='<div>2018 - 2026</div><div>'+Array.from({length:9},(_,j)=>'<div><span>'+(2018+j)+'</span></div>').join('')+'</div>';
          grid.lastElementChild.onclick=e=>{
            if (!firstOpen) input.value=e.target.textContent;
            firstOpen=false;
            grid.remove();
          };
          document.body.append(grid);
        };
      }
    };
  });
  let current=await send({type:'scan'});
  let proposed=makeFillPlan(current,awards);
  assert.equal(proposed.additions[0]?.count,2);
  assert.equal(proposed.additions[0].combinedAwards,true);
  for (let i=0;i<2;i++) {
    current=await send({type:'append',scanId:current.scanId,kind:'competition',buttonId:current.adders.competition,
      fields:current.fields.filter(f=>f.kind==='competition')});
    proposed=makeFillPlan(current,awards);
    const updated=await send({type:'apply',scanId:current.scanId,actions:proposed.actions});
    assert.ok(Object.values(updated).every(v=>v===true),JSON.stringify(updated));
    current=await send({type:'scan'});
  }
  assert.equal(await page.locator('[role=combobox]').innerText(),'南京市');
  assert.deepEqual(await page.locator('.form-add').evaluate(()=>[window.addCalls,!!window.submitted]),[2,false]);
  assert.deepEqual(await page.locator('input,textarea').evaluateAll(nodes=>nodes.map(n=>n.value)),
    ['2025学业奖学金','2025-10','示例大学 · 校级 · 三等奖','2026学业奖学金','2026','示例大学 · 校级 · 三等奖 · 2026.10','保留姓名']);
  assert.deepEqual(makeFillPlan(current,awards).additions,[]);
  assert.deepEqual(makeFillPlan(current,awards).actions,[]);
  console.log('Searchable location tree, two scholarships in a shared awards section, and duplicate prevention passed.');
} finally {await browser.close()}

import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { makeFillPlan } from '../src/fill.ts';

const profile={personal:{idType:'居民身份证',idNumber:'0'.repeat(18),city:'南京'},entries:[
  {id:'a',kind:'education',values:{school:'甲大学',department:'甲学院',studyMode:'全日制',advisor:'甲导师',researchDirection:'控制',endDate:'2028.06',keyLab:'否'}},
  {id:'b',kind:'education',values:{school:'乙大学',department:'乙学院',studyMode:'非全日制',advisor:'无',researchDirection:'数学',endDate:'2023.06',labName:'无'}},
  {id:'work',kind:'internship',values:{company:'甲公司',department:'研发部'}},
  {id:'one',kind:'project',values:{name:'工程一',role:'开发',link:'https://example.org/one'}},
  {id:'two',kind:'project',values:{name:'工程二',role:'测试',startDate:'2024-07',endDate:'2024-10'}},
  {id:'en',kind:'language',values:{language:'英语',proficiency:'熟练'}},
  {id:'ja',kind:'language',values:{language:'日语',proficiency:'熟练'}},
  {id:'prize',kind:'scholarship',values:{name:'学业奖学金',awardDate:'2025-10',scope:'校级',grade:'三等奖'}},
  {id:'paper',kind:'publication',values:{title:'论文甲',contributor:'第一作者',venue:'期刊乙',doi:'10.1234/test'}},
]};
const button=(value='',options='')=>'<div role="button" data-options="'+options+'"><span>'+(value||'请选择')+'</span><input><i>&#xe040;</i></div>';
const field=(label,value='',hint=label)=>'<div><span>'+label+' *</span><div><input placeholder="请输入'+hint+'" value="'+value+'"></div></div>';
const select=(label,value='',options='')=>'<div><span>'+label+' *</span>'+button(value,options)+'</div>';
const dates=(from,to,start='开始时间',end='结束时间')=>'<div><span>时间 *</span><div><input readonly placeholder="'+start+'" value="'+from+'"><input readonly placeholder="'+end+'" value="'+to+'"></div></div>';
const school=(s,end)=>'<div>'+select('学校名称',s)+select('学院名称','','甲学院,乙学院')+
  select('是否全日制','','是,否')+dates('2020/09',end,'入学时间','毕业时间')+
  '<div><span>实验室 *</span><div><div>'+button('','国家级,校级,无')+'</div><div><input aria-label="实验室"></div></div></div>'+
  '<div><span>导师 *</span><div><input placeholder="如无导师可填写无"></div></div>'+field('研究方向')+'</div>';
const project=(title,period='')=>'<div>'+field('项目名称',title)+field('项目角色')+period+field('项目链接')+'</div>';
const block=t=>'<div><div>'+t+'</div><div><span style="cursor:pointer">添加'+t+'</span></div></div>';
const html='<form><div>基础信息</div><div><span>证件号码 *</span>'+button('请选择证件类型','身份证,护照')+
  '<input placeholder="请输入证件号码"></div>'+select('居住城市','南京市')+
  '<div><div><span>教育经历</span><span>请填写大学经历</span></div>'+school('乙大学','2023/06')+school('甲大学','')+'</div>'+
  '<div><div>'+select('公司名称','甲公司')+field('部门名称')+'</div></div>'+
  '<div>'+project('工程二',dates('2024/08','2024/10'))+project('工程一')+'</div>'+
  ['语言水平','荣誉','竞赛','论文'].map(block).join('')+
  '<button>保存</button><button>提交</button></form><ul><li role="tab">是</li></ul>';
const script=await build({entryPoints:['src/content.ts'],bundle:true,write:false,format:'iife'});
const browser=await chromium.launch({executablePath:chromium.executablePath(),headless:true});
try {
  const page=await browser.newPage();
  await page.route('https://jobs.example.invalid/**',r=>r.fulfill({contentType:'text/html;charset=utf-8',body:'<title>校园招聘</title>'+html}));
  await page.goto('https://jobs.example.invalid/application');
  await page.evaluate(()=>{
    window.chrome={runtime:{id:'test',onMessage:{addListener(fn){window.listen=fn}}}};
    document.querySelector('form').onsubmit=e=>{e.preventDefault();window.submitted=true};
    document.querySelector('ul').onclick=()=>window.wrongMenu=true;
    document.addEventListener('click',e=>{
      const node=e.target.closest('[role=button]');
      if (node) {
        if (document.activeElement!==node.querySelector('input')) return;
        const list=document.createElement('div');
        list.setAttribute('role','list');
        for(const text of node.dataset.options.split(',')){
          const item=document.createElement('div');
          item.setAttribute('role','tab');item.textContent=text;
          item.onclick=()=>{node.querySelector('span').textContent=text;list.remove()};
          list.append(item);
        }
        document.body.append(list);
      }
      if(e.target.matches('input[readonly]')) {
        const box=document.createElement('div');
        let year=2026;
        const render=()=>{
          box.innerHTML='<div><button>«</button><button>'+year+'年</button><button>»</button></div>';
          box.querySelector('button:last-child').onclick=()=>{year++;render()};
          box.querySelector('button:first-child').onclick=()=>{year--;render()};
          for(let m=1;m<=12;m++){
            const b=document.createElement('button');b.textContent=m+'月';
            b.onclick=()=>{e.target.value=year+'/'+String(m).padStart(2,'0');box.remove()};
            box.append(b);
          }
        };
        render();document.body.append(box);
      }
      const row={'添加荣誉':'<div><span>荣誉名称</span><input placeholder="请输入荣誉名称"><textarea placeholder="请输入荣誉描述"></textarea></div>',
        '添加语言水平':'<div><div><span>语言类型 *</span><div role="button" data-options="英语,日语"><span>请输入</span><input></div></div><div><span>语言水平 *</span><div role="button" data-options="母语／双语,无障碍商务沟通,商务会话,日常会话,入门"><span>请输入</span><input></div></div></div>',
        '添加论文':'<div><span>论文名称</span><input placeholder="请输入论文名称"><div><span>作者顺序</span><div role="button" data-options="一作,二作,三作"><span>请选择</span><input></div></div><div><span>发表渠道</span><div role="button" data-options="期刊甲,期刊乙"><span>请选择</span><input></div></div><div><span>论文链接</span><input placeholder="请选择"></div></div>'}[e.target.textContent];
      if(row) e.target.parentElement.insertAdjacentHTML('beforebegin',row);
    });
  });
  await page.addScriptTag({content:script.outputFiles[0].text});
  const send=message=>page.evaluate(msg=>new Promise(resolve=>window.listen(msg,{id:'test'},resolve)),message);
  let scan=await send({type:'scan'});
  let plan=makeFillPlan(scan,profile);
  const skipPapers={ids:['paper'],skipPublications:true,allowGeneric:true};
  assert.ok(!makeFillPlan(scan,profile,new Date(),skipPapers).additions.some(a=>a.kind==='publication'));
  assert.deepEqual(plan.additions.map(a=>a.kind).sort(),['language','publication','scholarship']);
  for(const kind of ['language','language','publication','scholarship']){
    assert.ok(scan.adders[kind],kind+' has no add button');
    scan=await send({type:'append',kind,scanId:scan.scanId,buttonId:scan.adders[kind],fields:scan.fields.filter(f=>f.kind===kind)});
    assert.ok(scan,kind+' row missing');
    plan=makeFillPlan(scan,profile);
  }
  assert.ok(plan.afterIdType);
  const skipped=makeFillPlan(scan,profile,new Date(),skipPapers);
  const paperIds=new Set(scan.fields.filter(f=>f.kind==='publication').map(f=>f.id));
  assert.ok(paperIds.size && !skipped.items.some(i=>paperIds.has(i.id)));
  assert.ok(!skipped.actions.some(a=>paperIds.has(a.id)));
  assert.deepEqual(plan.actions.map(a=>a.value).sort(),['居民身份证','甲学院','乙学院','甲导师','无','是','否','数学','控制','无',
    '2028-06','研发部','测试','开发','https://example.org/one','英语','日语','熟练','熟练','论文甲','第一作者','期刊乙','https://doi.org/10.1234/test','学业奖学金','校级 · 三等奖 · 2025-10'].sort());
  const results=await send({type:'apply',scanId:scan.scanId,actions:plan.actions});
  assert.equal(Object.keys(results).length,plan.actions.length);
  assert.ok(Object.values(results).every(v=>v===true),JSON.stringify(results));
  assert.deepEqual(await page.locator('[data-options*="日常会话"] span').allTextContents(),['日常会话','日常会话']);
  assert.deepEqual(await page.locator('[placeholder=请输入项目角色]').evaluateAll(els=>els.map(e=>e.value)),['测试','开发']);
  assert.deepEqual(await page.locator('[placeholder=毕业时间]').evaluateAll(els=>els.map(e=>e.value)),['2023/06','2028/06']);
  assert.equal(await page.locator('[placeholder=开始时间]').inputValue(),'2024/08');
  assert.equal(await page.evaluate(()=>!!(window.submitted||window.wrongMenu)),false);
  const after=makeFillPlan(await send({type:'scan'}),profile);
  assert.deepEqual(after.additions,[]);
  assert.deepEqual(after.actions.map(a=>a.value),[profile.personal.idNumber]);
  await page.locator('input[aria-label=实验室]').evaluateAll(inputs=>inputs.forEach(input=>input.disabled=true));
  const labScan=await send({type:'scan'});
  const levels=labScan.fields.filter(f=>f.label==='实验室级别');
  assert.equal(levels.length,2);
  assert.ok(!labScan.fields.some(f=>f.label==='实验室'));
  assert.equal(makeFillPlan(labScan,profile).items.find(i=>i.id===levels.find(f=>f.current==='无').id).status,'existing');
  // A Chrome side panel can own window focus. The page still updates
  // activeElement without sending focus/focusin to the searchable dropdown.
  await page.evaluate(()=>{
    document.querySelector('form').innerHTML='<div>教育经历</div><div>'+
      '<div>学校名称<div role="button"><span>甲大学</span><input></div></div>'+
      ['学院名称','是否全日制','专业名称'].map(label=>'<div><span>'+label+' *</span><div role="button" data-focus="'+label+'"><span>'+(label==='专业名称'?'原专业':'请选择')+'</span><input></div></div>').join('')+'</div>';
    Object.defineProperty(document,'hasFocus',{value:()=>false,configurable:true});
    const close=()=>document.querySelector('.select-popup')?.remove();
    document.body.addEventListener('mousedown',e=>{if(e.target===document.body)close()});
    window.focusEvents=[];
    window.inputs=[];
    for (const event of ['focus','focusin']) document.addEventListener(event,e=>{
      const button=e.target.closest('[data-focus]');
      if (!button) return;
      if(e.isTrusted){e.stopImmediatePropagation();return}
      window.focusEvents.push(event);
      if(event==='focus') return;
      close();
      const menu=document.createElement('div');
      menu.className='select-popup';
      menu.innerHTML='<ul></ul>';
      const ul=menu.firstChild;
      const render=values=>{
        if(!menu.isConnected)return;
        ul.replaceChildren();
        for (const v of values) {
          const item=document.createElement('li');
          item.setAttribute('role','tab');
          item.textContent=v;
          item.onclick=()=>{
            button.querySelector('span').textContent=v;e.target.value='';close();
            if(v==='甲学院')document.querySelector('[data-focus=专业名称] span').textContent='请选择';
          };
          ul.append(item);
        }
      };
      document.body.append(menu);
      if(button.dataset.focus==='学院名称') {
        render(['其他学院']);
        e.target.oninput=()=>{window.inputs.push(e.target.value);setTimeout(()=>render(['甲学院']),30)};
      } else if(button.dataset.focus==='专业名称') render(['原专业','相邻专业']);
      else setTimeout(()=>render(['否','是']),65);
      button.onclick=click=>{click.stopPropagation();close();window.extraClick=true};
    },true);
  });
  const focusScan=await send({type:'scan'});
  const focusProfile=structuredClone(profile);
  focusProfile.entries[0].values.major='原专业';
  const focusPlan=makeFillPlan(focusScan,focusProfile);
  const actions=focusPlan.actions.filter(a=>['department','studyMode'].includes(a.key));
  assert.deepEqual(actions.map(a=>a.value),['甲学院','是']);
  const checks=await send({type:'inspectMenus',scanId:focusScan.scanId,actions});
  assert.deepEqual(actions.map(a=>checks[a.id].matched),[false,true]);
  assert.deepEqual(await page.locator('[data-focus] span').allTextContents(),['请选择','请选择','原专业']);
  assert.deepEqual(await page.evaluate(()=>window.inputs),[]);
  assert.equal(await page.locator('.select-popup').count(),0);
  const writes=await send({type:'apply',scanId:focusScan.scanId,actions});
  assert.deepEqual(actions.map(a=>writes[a.id]),[true,true]);
  assert.deepEqual(await page.locator('[data-focus] span').allTextContents(),['甲学院','是','原专业']);
  assert.deepEqual(await page.evaluate(()=>window.inputs),['甲学院']);
  assert.equal(await page.evaluate(()=>!!(window.extraClick||window.wrongMenu||window.submitted)),false);
  assert.deepEqual(await page.evaluate(()=>window.focusEvents),Array(5).fill(['focus','focusin']).flat());
  // Different component libraries can coexist in the same unindexed form.
  // The school lives outside an empty search input and dates share one label.
  const wrap=(label,body)=>'<div><div class="ui-field-label">'+label+' *</div><div class="ui-field-control-wrap">'+body+'</div></div>';
  const text=(label,value='')=>wrap(label,'<input placeholder="请输入" value="'+value+'">');
  const range=(a='',b='')=>wrap('起止时间',['开始时间','结束时间'].map((part,i)=>
    '<div class="ui-date-picker"><div><input placeholder="请选择'+part+'" value="'+(i?b:a)+'"></div></div>').join(' ~ '));
  const acad=(i,name,level)=>'<section><div>教育经历-'+i+'</div>'+wrap('学校',
    '<div class="ant-select"><span><input type="search" role="combobox"></span><span class="ant-select-selection-item">'+name+'</span></div>')+
    range()+wrap('学历','<div class="ui-select-mode-single"><div class="ui-select-selection"><div class="ui-select-selection-selected">'+level+'</div></div></div>')+'</section>';
  const proj=(i,name,from,to)=>'<section><div>项目-'+i+'（可填写科研项目）</div>'+text('项目名称',name)+text('项目职务')+range(from,to)+
    wrap('项目描述','<div><textarea></textarea><span>0/500</span></div>')+wrap('项目职责','<textarea></textarea>')+'</section>';
  const mixed=acad(1,'乙大学','本科')+acad(2,'甲大学','硕士研究生')+
    '<section><div>工作经历-1</div>'+text('企业名称','甲公司')+text('所在部门')+'</section>'+
    proj(1,'工程二','2024-07','2024-10')+proj(2,'工程一','','')+proj(3,'期刊片段','','')+
    '<button>提交</button>';
  await page.evaluate(markup=>{
    document.querySelector('form').innerHTML=markup;
    window.commits=[];
    for(const input of document.querySelectorAll('.ui-date-picker input')) {
      input.onfocus=()=>input.dataset.edit='yes';
      input.onblur=()=>{if(!input.dataset.edit)input.value='';else window.commits.push(input.value)};
    }
  },mixed);
  const mixedProfile=structuredClone(profile);
  Object.assign(mixedProfile.entries[0].values,{startDate:'2025.09',level:'硕士'});
  Object.assign(mixedProfile.entries[1].values,{startDate:'2019.09',level:'本科'});
  Object.assign(mixedProfile.entries[4].values,{name:'工程二（DemoLab）',description:'概况',responsibilities:'职责原文'});
  const numbered=await send({type:'scan'});
  const newPlan=makeFillPlan(numbered,mixedProfile);
  const seven=newPlan.actions.filter(a=>['开始时间','结束时间','所在部门','项目职务'].includes(numbered.fields.find(f=>f.id===a.id)?.label));
  assert.deepEqual(seven.map(a=>a.value),['2019-09','2023-06','2025-09','2028-06','研发部','测试','开发']);
  assert.deepEqual(newPlan.actions.filter(a=>!seven.includes(a)).map(a=>a.value),['概况','职责原文']);
  assert.equal(newPlan.items.filter(i=>i.unmatchedProject?.title==='期刊片段').length,5);
  assert.equal(newPlan.items.filter(i=>i.comparison).length,0);
  const different=structuredClone(mixedProfile);
  different.entries[4].values.endDate='2024-11';
  assert.ok(!makeFillPlan(numbered,different).actions.some(a=>a.value==='测试'));
  const doubled=structuredClone(mixedProfile);
  doubled.entries.push({...doubled.entries[4],id:'other'});
  assert.ok(!makeFillPlan(numbered,doubled).actions.some(a=>a.value==='测试'));
  const commits=await send({type:'apply',scanId:numbered.scanId,actions:seven});
  assert.ok(seven.every(a=>commits[a.id]===true));
  assert.deepEqual((await page.evaluate(()=>window.commits)).sort(),['2019-09','2023-06','2025-09','2028-06']);
  const again=makeFillPlan(await send({type:'scan'}),mixedProfile);
  assert.deepEqual(again.actions.map(a=>a.value),['概况','职责原文']);
  // No form, name or ARIA group. The visible question belongs to the
  // field, and the label around each button is only its option caption.
  const radioGroup=(label,options,selected='',disabled='')=>wrap(label,
    '<div class="ui-radio-group ui-inline">'+options.map((title,i)=>
      '<label class="ui-radio"><div class="ui-radio-wrap"><input type="radio" value="'+i+'"'+
      (selected===title?' checked':'')+(disabled===title?' disabled':'')+'></div><span>'+title+'</span></label>').join('')+'</div>');
  const genderScan=async (chosen='',disabled='',options=['男','女','保密'])=>{
    await page.evaluate(markup=>document.body.innerHTML=markup,
      radioGroup('性别',options,chosen,disabled)+radioGroup('是否接受条款',['是','否'],'否'));
    return send({type:'scan'});
  };
  const genderProfile={personal:{gender:'女'},entries:[]};
  const radios=await genderScan();
  const gender=radios.fields.find(f=>f.label==='性别');
  assert.deepEqual(gender?.options?.map(o=>o.label),['男','女','保密']);
  assert.ok(gender.required);
  const pick=makeFillPlan(radios,genderProfile).actions;
  assert.deepEqual(pick.map(a=>[a.id,a.value]),[[gender.id,'@row:1']]);
  assert.equal(makeFillPlan(radios,{personal:{},entries:[]}).actions.length,0);
  const radioResult=await send({type:'apply',scanId:radios.scanId,actions:pick});
  assert.equal(radioResult[gender.id],true);
  assert.deepEqual(await page.locator('label:has(input:checked)').allTextContents(),['女','否']);
  assert.equal(makeFillPlan(await send({type:'scan'}),genderProfile).actions.length,0);
  const manual=makeFillPlan(await genderScan('保密'),genderProfile);
  assert.equal(manual.actions.length,0);
  assert.equal(manual.items.find(i=>i.label==='性别')?.comparison?.web,'保密');
  assert.equal(makeFillPlan(await genderScan('','女'),genderProfile).actions.length,0);
  assert.equal(makeFillPlan(await genderScan('','',['男','女','女']),genderProfile).actions.length,0);
  // Some builders wrap individual fields in separate forms. The only
  // cross-form evidence allowed here is one explicit personal section.
  const profileForms={personal:{name:'测试姓名',phone:'13800000000',email:'test@example.invalid'},entries:[
    {id:'edu',kind:'education',values:{school:'样例大学',startDate:'2022-09',endDate:'2026-06'}}]};
  const formOf=label=>'<form><label>'+label+'<input></label></form>';
  const contacts=['姓名','手机号码','电子邮箱'].map(formOf).join('');
  const contactBlock=html=>'<section><h2>基本信息</h2>'+html+'</section>';
  const rangeBlock=(first,last)=>'<section><h2>教育经历</h2><div class="ant-form-item">'+
    '<label>在校时间</label><div class="ant-picker-range"><input placeholder="'+first+'"><input placeholder="'+last+'"></div></div>'+
    '<label>学校名称<input></label></section>';
  const tryScan=async markup=>{
    await page.evaluate(body=>{document.body.innerHTML=body},markup);
    const snapshot=await send({type:'scan'});
    return {snapshot,...makeFillPlan(snapshot,profileForms)};
  };
  const segmented=await tryScan(contactBlock(contacts)+rangeBlock('开始日期','结束日期'));
  const expectedContact=[...Object.values(profileForms.personal),'2022-09','2026-06','样例大学'];
  assert.deepEqual(segmented.actions.map(a=>a.value),expectedContact);
  assert.deepEqual(await page.locator('input').evaluateAll(list=>list.map(input=>input.value)),Array(6).fill(''));
  const saved=await send({type:'apply',scanId:segmented.snapshot.scanId,actions:segmented.actions});
  assert.ok(segmented.actions.every(a=>saved[a.id]===true));
  assert.deepEqual(await page.locator('input').evaluateAll(list=>list.map(input=>input.value)),expectedContact);
  assert.equal(makeFillPlan(await send({type:'scan'}),profileForms).actions.length,0);
  assert.deepEqual((await tryScan(rangeBlock('结束日期','开始日期'))).actions.map(a=>a.value),['2026-06','2022-09','样例大学']);
  assert.deepEqual((await tryScan(rangeBlock('请选择','请选择'))).actions.map(a=>a.value),['样例大学']);
  for (const body of [contacts,contactBlock(formOf('姓名'))+contactBlock(formOf('电子邮箱')),
    '<section><h2>紧急联系人</h2>'+contactBlock(contacts)+'</section>',
    '<section><h2>注册</h2>'+contactBlock(contacts)+'</section>',contactBlock(formOf('姓名')+contacts),
    contactBlock(formOf('姓名')+'<form><label>手机号码<input></label><input type="password"></form>')]) {
    assert.deepEqual((await tryScan(body)).actions,[]);
  }
  console.log('Separate personal forms, date pair direction, repeat and protected sections passed.');
  // A picker may look like a text input only after its first focus. The
  // application reads the selected cell, not the text in the editing buffer.
  const monthPicker=async (readonly,blocked=false,old='')=>{
    const plan=await tryScan('<form><section><h2>教育信息</h2><label>学校名称<input value="样例大学"></label>'+
      '<div class="ant-form-item"><label class="ant-form-item-required" for="graduation">毕业时间</label>'+
      '<div class="ant-picker"><div class="ant-picker-input"><input id="graduation" placeholder="请选择日期" '+
      (readonly?'readonly ':'')+'value="'+old+'"></div></div></div></section><button>提交</button></form>');
    await page.evaluate(blocked=>{
      const input=document.querySelector('#graduation');
      const row=input.closest('.ant-form-item');
      if (!input.value) row.classList.add('ant-form-item-has-error');
      input.form.onsubmit=e=>{e.preventDefault();window.submitted=true};
      input.onfocus=()=>input.readOnly=false;
      input.onclick=()=>{
        const panel=document.createElement('div');
        panel.className='ant-picker-month-panel';
        input.addEventListener('blur',()=>panel.remove(),{once:true});
        let year=2024;
        function render() {
          panel.innerHTML='<div><button type="button">«</button><div><button type="button">'+year+'年</button></div>'+
            '<button type="button">»</button></div><table><tbody></tbody></table>';
          panel.querySelector('button:last-child:not(:only-child)').onclick=()=>{year++;render()};
          const body=panel.querySelector('tbody');
          for(let m=1;m<=12;m++) {
            if (m%3===1) body.insertRow();
            const cell=body.lastChild.insertCell();
            cell.title=year+'-'+String(m).padStart(2,'0');
            cell.innerHTML='<div class="ant-picker-cell-inner">'+m+'月</div>';
            if(blocked && m===6) cell.className='ant-picker-cell-disabled';
            cell.onclick=()=>{
              input.dataset.committed=cell.title;
              input.value=cell.title;
              row.classList.remove('ant-form-item-has-error');
              panel.remove();
            };
          }
        }
        render();
        document.body.append(panel);
      };
      input.onblur=()=>input.value=input.dataset.committed || '';
    },blocked);
    return plan;
  };
  for(const readonly of [true,false]) {
    const p=await monthPicker(readonly);
    assert.deepEqual(p.actions.map(a=>a.value),['2026-06']);
    if (!readonly) {
      const inspection=await send({type:'inspectMenus',scanId:p.snapshot.scanId,actions:p.actions});
      assert.equal(inspection[p.actions[0].id].matched,true);
      assert.equal(await page.locator('#graduation').inputValue(),'');
      assert.equal(await page.locator('#graduation').getAttribute('data-committed'),null);
    }
    const result=await send({type:'apply',scanId:p.snapshot.scanId,actions:p.actions});
    assert.equal(result[p.actions[0].id],true);
    assert.equal(await page.locator('#graduation').getAttribute('data-committed'),'2026-06');
    assert.equal(makeFillPlan(await send({type:'scan'}),profileForms).actions.length,0);
  }
  const limited=await monthPicker(true,true);
  const blockedCheck=await send({type:'inspectMenus',scanId:limited.snapshot.scanId,actions:limited.actions});
  assert.equal(blockedCheck[limited.actions[0].id].matched,false);
  assert.match(blockedCheck[limited.actions[0].id].detail,/未开放/);
  const refused=await send({type:'apply',scanId:limited.snapshot.scanId,actions:limited.actions});
  assert.notEqual(refused[limited.actions[0].id],true);
  assert.equal(await page.locator('#graduation').inputValue(),'');
  assert.equal((await monthPicker(false,false,'2027-07')).actions.length,0);
  assert.equal(await page.locator('#graduation').inputValue(),'2027-07');
  const reverted=await monthPicker(false);
  await page.locator('#graduation').evaluate(input=>{input.onblur=()=>{input.value=''}});
  const rejected=await send({type:'apply',scanId:reverted.snapshot.scanId,actions:reverted.actions});
  assert.notEqual(rejected[reverted.actions[0].id],true);
  assert.equal(await page.locator('#graduation').inputValue(),'');
  console.log('Graduation month grid, editable and initially readonly states, disabled month and original value passed.');
  assert.equal(await page.evaluate(()=>!!window.submitted),false);
  console.log('Card matching, compound controls, independent menus, dates, additions and original values passed.');
} finally {await browser.close()}

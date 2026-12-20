import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const flags = process.argv.slice(2);
const browserPath = flags.find(arg => arg.startsWith('--executable='))?.slice('--executable='.length);
const shots = flags.find(arg => arg.startsWith('--screenshots='))?.slice('--screenshots='.length);
const root = await mkdtemp(join(tmpdir(), 'resume-assistant-'));
const extension = join(root, 'extension');
const resumeFile = new URL('../examples/试用简历.txt', import.meta.url);
const [resume, html, auiForm, majorForm] = await Promise.all([
  readFile(resumeFile, 'utf8'), readFile(new URL('../examples/试用网申表.html', import.meta.url)),
  readFile(new URL('./fixtures/aui-education.html', import.meta.url)),
  readFile(new URL('./fixtures/major-search.html', import.meta.url)),
]);
const combinedForm = '<!doctype html><meta charset="utf-8"><title>测试网申合并栏</title><form><label>论文与技能 <textarea id="combined"></textarea></label><label>补充说明 <textarea id="generic"></textarea></label></form>';
const skillRows = '<!doctype html><meta charset="utf-8"><title>测试网申技能行</title><form><section><h2>技能</h2>'
  + '<fieldset class="skill-item"><label>技能名称 <input id="skill-1" value="C++"></label><label>熟练程度 <input id="proficiency-1"></label></fieldset>'
  + '<fieldset class="skill-item"><label>技能名称 <input id="skill-2"></label><label>熟练程度 <input id="proficiency-2"></label></fieldset>'
  + '</section></form>';
const otherSite = `<!doctype html><meta charset="utf-8"><title>其他网申系统</title>
  <form><fieldset><legend>教育经历</legend>
    <label>院校<input value="远山大学"></label>
    <fieldset><legend>是否学生干部</legend>
      <label><input type="radio" name="role" value="1">是</label>
      <label><input type="radio" name="role" value="0">否</label>
    </fieldset>
    <div class="el-form-item"><label class="el-form-item__label">学历</label>
      <div class="el-select"><div class="el-input"><input aria-controls="opt" readonly id="level"></div></div>
    </div>
  </fieldset></form>
  <form><div class="ant-form-item"><div class="ant-form-item-label"><label>性别</label></div>
    <div class="ant-select"><div class="ant-select-selector"><input id="gender" aria-controls="choices" role="combobox" readonly></div></div>
  </div><label>职业期望之外的问题<input id="other"></label></form>
  <div class="el-select-dropdown" id="opt" hidden><div class="el-select-dropdown__item">大学本科</div><div class="el-select-dropdown__item">硕士</div></div>
  <div class="ant-select-dropdown" id="choices" hidden><div class="ant-select-item-option">男</div><div class="ant-select-item-option">女</div></div>
  <script>
    const opt = document.getElementById('opt'), choices = document.getElementById('choices');
    document.querySelector('.el-input').onclick = () => opt.hidden = false;
    document.querySelector('.ant-select-selector').onmousedown = () => choices.hidden = false;
    opt.onclick = e => { document.querySelector('#level').value = e.target.textContent; opt.hidden = true; };
    choices.onclick = e => {
      const item = document.createElement('span');
      item.className = 'ant-select-selection-item';
      item.innerText = e.target.textContent;
      document.querySelector('.ant-select-selector').append(item);
      choices.hidden = true;
    };
  </script>`;
const sample = createServer((request, response) => {
  const page = request.url.startsWith('/major-search') ? majorForm : request.url === '/another-site' ? otherSite : request.url.startsWith('/aui-education') ? auiForm : request.url === '/combined' ? combinedForm : request.url === '/skill-rows' ? skillRows : html;
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
});
const upstreamCalls = [];
let browser;
let connection;
let child;
let command;
let ready = false;

function chromePipe(process) {
  let nextId = 0;
  let pending = '';
  const requests = new Map();
  process.stdio[4].setEncoding('utf8').on('data', chunk => {
    const messages = (pending + chunk).split('\0');
    pending = messages.pop();
    for (const message of messages) {
      const { id, result, error } = JSON.parse(message);
      const request = requests.get(id);
      if (!request) continue;
      requests.delete(id);
      clearTimeout(request.timer);
      if (error) request.reject(new Error(error.message));
      else request.resolve(result);
    }
  });
  return (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { requests.delete(id); reject(new Error(`${method} timed out`)); }, 8000);
    timer.unref();
    requests.set(id, { resolve, reject, timer });
    process.stdio[3].write(`${JSON.stringify({ id, method, params })}\0`);
  });
}

function pdfFixture() {
  const stream = 'BT /F1 12 Tf 72 700 Td (Name: Lin Tester) Tj 0 -18 Td (tester@example.com) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let source = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = source.length;
    source += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  const at = source.length;
  source += `xref\n0 6\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`;
  return Buffer.from(source);
}

try {
  await new Promise(resolve => sample.listen(0, '127.0.0.1', resolve));
  await cp(new URL(flags.includes('--preview') ? '../release/preview/extension/' : '../dist/', import.meta.url), extension, { recursive: true });
  const manifestFile = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
  assert.ok(manifest.permissions.includes('nativeMessaging'));
  assert.equal(manifest.optional_host_permissions, undefined);
  const profileDirectory = join(root, 'profile');
  child = spawn(browserPath || chromium.executablePath(), [
    ...(flags.includes('--headed') ? [] : ['--headless=new']), '--no-first-run', '--disable-background-networking', '--disable-sync',
    '--enable-unsafe-extension-debugging', '--remote-debugging-pipe', '--remote-debugging-port=0', `--user-data-dir=${profileDirectory}`, 'about:blank',
  ], { windowsHide: !flags.includes('--headed'), stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  command = chromePipe(child);
  let port;
  for (let attempt = 0; attempt < 60; attempt++) {
    try { port = (await readFile(join(profileDirectory, 'DevToolsActivePort'), 'utf8')).split('\n')[0]; break; }
    catch { await delay(100); }
  }
  assert.ok(port, 'Chrome started and exposed its test debugging endpoint');
  const installed = await command('Extensions.loadUnpacked', { path: extension });
  const base = `chrome-extension://${installed.id}`;
  connection = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 10_000 });
  browser = connection.contexts()[0];
  console.log('Chrome loaded the unpacked extension.');
  const archive = browser.pages()[0];
  await archive.setViewportSize({ width: 1340, height: 900 });
  await archive.exposeFunction('mockNative', (host, message) => {
    assert.equal(host, 'cn.resume_assistant.ai');
    if (message.type === 'check') {
      assert.deepEqual(Object.keys(message).sort(), ['provider', 'type']);
      if (message.provider === 'qwen') return { error: '请设置 DASHSCOPE_API_KEY' };
      return { destination: message.provider === 'deepseek' ? 'https://api.deepseek.com' : 'https://example.com' };
    }
    assert.equal(message.type, 'extract');
    assert.equal(message.model, 'deepseek-flash');
    assert.equal(message.provider, 'deepseek');
    assert.equal(message.destination, 'https://api.deepseek.com');
    if (message.text.startsWith('实习经历\n青岚科技有限公司：')) {
      upstreamCalls.push(message.text);
      return { content: JSON.stringify({
        internships: [{ company: '青岚科技有限公司', startDate: '2026.07' }],
        projects: [{ name: '工单分派平台' }, { name: '服务台' }, { name: '统计工具' }],
      }) };
    }
    assert.match(message.system, /current project/);
    upstreamCalls.push(message.text);
    return { content: JSON.stringify({ values: { version: 'v3', description: '新增桌面通知。' } }) };
  });
  await archive.addInitScript(() => {
    chrome.runtime.sendNativeMessage = (host, payload) => window.mockNative(host, payload);
  });
  archive.on('pageerror', error => console.error(`Archive error: ${error.message}`));
  await archive.goto(`${base}/archive.html`);
  await archive.getByRole('heading', { name: '个人信息', exact: true }).waitFor();

  await archive.getByRole('button', { name: '导入简历', exact: true }).click();
  await archive.getByLabel('选择文件').setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: pdfFixture() });
  await archive.getByText('sample.pdf', { exact: true }).waitFor();
  assert.match(await archive.getByLabel('简历或补充文字').inputValue(), /tester@example.com/);
  await archive.getByRole('button', { name: '关闭', exact: true }).click();
  await archive.getByRole('button', { name: '导入简历', exact: true }).click();
  await archive.getByLabel('选择文件').setInputFiles(fileURLToPath(new URL('./fixtures/sample.docx', import.meta.url)));
  await archive.getByText('sample.docx', { exact: true }).waitFor();
  assert.match(await archive.getByLabel('简历或补充文字').inputValue(), /docx@example.com/);
  await archive.getByRole('button', { name: '关闭', exact: true }).click();
  await archive.getByRole('button', { name: '导入简历', exact: true }).click();
  await archive.getByLabel('选择文件').setInputFiles({ name: '试用简历.txt', mimeType: 'text/plain', buffer: Buffer.from(resume) });
  await archive.getByRole('button', { name: '本地解析', exact: true }).click();
  await archive.getByRole('button', { name: '保存已选变更', exact: true }).click();
  await archive.getByText('导入变更已保存。', { exact: true }).waitFor();
  assert.equal(await archive.getByLabel('姓名', { exact: true }).inputValue(), '林予舟');
  if (shots) await archive.screenshot({ path: join(shots, '档案.png') });

  const read = () => archive.evaluate(() => chrome.runtime.sendMessage({ type: 'archive' }).then(response => response.value.profile));
  const first = await read();
  const id = first.entries.find(entry => entry.kind === 'project').id;
  await archive.getByRole('navigation').getByRole('button', { name: '项目经历', exact: true }).click();
  await archive.getByRole('button', { name: '导入补充', exact: true }).click();
  await archive.getByLabel('简历或补充文字').fill('v2 新增移动端提醒。');
  await archive.getByRole('button', { name: '本地解析', exact: true }).click();
  if (shots) await archive.screenshot({ path: join(shots, '审核.png') });
  await archive.getByRole('button', { name: '保存已选变更', exact: true }).click();
  await archive.getByText('导入变更已保存。', { exact: true }).waitFor();
  const second = await read();
  assert.equal(second.entries.find(entry => entry.kind === 'project').id, id);
  assert.equal(second.entries.find(entry => entry.id === id).values.version, 'v2');
  assert.match(second.entries.find(entry => entry.id === id).values.description, /支持从课表生成提醒。\n新增移动端提醒。/);
  await archive.getByRole('button', { name: '导入简历', exact: true }).click();
  await archive.getByLabel('简历或补充文字').fill(resume);
  await archive.getByRole('button', { name: '本地解析', exact: true }).click();
  assert.equal(await archive.getByRole('button', { name: '保存已选变更', exact: true }).isEnabled(), false);
  await archive.getByRole('button', { name: '关闭', exact: true }).click();

  await archive.getByRole('navigation').getByRole('button', { name: '实习经历', exact: true }).click();
  await archive.getByRole('button', { name: '添加项目', exact: true }).click();
  await archive.getByLabel('项目名称', { exact: true }).fill('实习内项目');
  await archive.getByLabel('项目描述与成果', { exact: true }).fill('保留的要点。\n将删除的要点。');
  await archive.getByRole('button', { name: '保存记录', exact: true }).click();
  const childRecord = archive.locator('.child-record');
  await childRecord.getByRole('heading', { name: '实习内项目' }).waitFor();
  await childRecord.getByRole('button', { name: '编辑', exact: true }).click();
  await archive.getByLabel('项目描述与成果', { exact: true }).fill('保留的要点。');
  await archive.getByRole('button', { name: '保存记录', exact: true }).click();
  await archive.getByText('记录已保存。', { exact: true }).waitFor();
  assert.equal((await read()).entries.find(entry => entry.parentId).values.description, '保留的要点。');
  await childRecord.getByRole('button', { name: '删除', exact: true }).click();
  await archive.getByRole('button', { name: '确认删除', exact: true }).click();
  await archive.getByText('记录已删除。', { exact: true }).waitFor();
  assert.equal((await read()).entries.filter(entry => entry.parentId).length, 0);
  await archive.getByRole('button', { name: '导入补充', exact: true }).click();
  await archive.getByLabel('简历或补充文字').fill('实习项目：服务记录工具\n项目背景：整合数据。');
  await archive.getByRole('button', { name: '本地解析', exact: true }).click();
  await archive.getByRole('button', { name: '保存已选变更' }).click();
  await childRecord.getByRole('heading', { name: '服务记录工具' }).waitFor();
  const storedChild = (await read()).entries.find(entry => entry.parentId);
  await archive.reload();
  await archive.getByRole('navigation').getByRole('button', { name: '实习经历', exact: true }).click();
  await childRecord.getByRole('heading', { name: '服务记录工具' }).waitFor();
  await childRecord.getByRole('button', { name: '编辑', exact: true }).click();
  await archive.getByLabel('所属实习').selectOption('');
  await archive.getByRole('button', { name: '保存记录' }).click();
  await childRecord.waitFor({ state:'detached' });
  assert.equal((await read()).entries.find(entry => entry.id === storedChild.id).parentId, undefined);
  await archive.getByRole('navigation').getByRole('button', { name:'项目经历',exact:true }).click();
  const detached = archive.locator('.record').filter({ hasText:'服务记录工具' });
  await detached.getByRole('button', { name:'编辑',exact:true }).click();
  await archive.getByLabel('所属实习').selectOption(storedChild.parentId);
  await archive.getByRole('button', { name:'保存记录' }).click();
  await archive.locator('dialog').waitFor({state:'detached'});
  assert.deepEqual((await read()).entries.find(entry => entry.id === storedChild.id), storedChild);
  await detached.getByRole('button', { name:'删除',exact:true }).click();
  await archive.getByRole('button', { name:'确认删除' }).click();
  await detached.waitFor({state:'detached'});
  await archive.getByRole('navigation').getByRole('button', { name:'实习经历',exact:true }).click();

  const openSettings = () => archive.getByRole('navigation').getByRole('button', { name: 'AI 设置', exact: true }).click();
  await openSettings();
  await archive.getByText('已检测到密钥 · https://api.deepseek.com', { exact: true }).waitFor();
  const provider = archive.getByLabel('服务商', { exact: true });
  const model = archive.getByLabel('模型', { exact: true });
  const saveSettings = archive.getByRole('button', { name: '保存设置', exact: true });
  assert.equal(await model.inputValue(), 'deepseek-flash');
  assert.equal(await archive.getByLabel('连接码').count(), 0);
  await provider.selectOption('qwen');
  await archive.getByText('请设置 DASHSCOPE_API_KEY', { exact: true }).waitFor();
  assert.equal(await saveSettings.isEnabled(), false);
  await provider.selectOption('compatible');
  await model.fill('example-model');
  await saveSettings.click();
  await archive.getByText('已保存，下次打开自动使用。').waitFor();
  await archive.reload();
  await openSettings();
  assert.equal(await provider.inputValue(), 'compatible');
  assert.equal(await model.inputValue(), 'example-model');
  await archive.getByRole('button', { name: '导入简历', exact: true }).click();
  await archive.getByLabel('简历或补充文字').fill('项目 A 123456789012345678');
  await archive.getByRole('button', { name: '使用 其他 OpenAI 兼容服务 解析', exact: true }).click();
  await archive.getByRole('dialog').getByText('https://example.com', { exact: true }).waitFor();
  assert.equal(await archive.getByLabel('发送内容').inputValue(), '项目 A [证件号已移除]');
  await archive.getByRole('button', { name: '关闭', exact: true }).click();
  await provider.selectOption('deepseek');
  await saveSettings.click();
  await archive.getByText('已保存，下次打开自动使用。').waitFor();
  const prefs = await archive.evaluate(() => chrome.storage.local.get('resumeAiPreferences'));
  assert.deepEqual(prefs.resumeAiPreferences, { provider: 'deepseek', models: { deepseek: 'deepseek-flash', compatible: 'example-model' } });
  await archive.getByRole('navigation').getByRole('button', { name: '项目经历', exact: true }).click();
  await archive.getByRole('button', { name: '导入补充', exact: true }).click();
  await archive.getByLabel('简历或补充文字').fill('v3 新增桌面通知。');
  await archive.getByRole('button', { name: '使用 DeepSeek 解析', exact: true }).click();
  assert.equal(upstreamCalls.length, 0);
  await archive.getByRole('button', { name: '发送并解析', exact: true }).click();
  await archive.getByRole('button', { name: '保存已选变更', exact: true }).click();
  await archive.getByText('导入变更已保存。', { exact: true }).waitFor();
  assert.deepEqual(upstreamCalls, ['v3 新增桌面通知。']);
  console.log('Import, original-record edits, deletion, and the DeepSeek import path passed.');

  const panel = await browser.newPage();
  await panel.setViewportSize({ width: 380, height: 790 });
  await panel.goto(`${base}/panel.html`);
  const website = await browser.newPage();
  await website.goto(`http://localhost:${sample.address().port}/apply`);
  await website.bringToFront();
  const { targetInfos } = await command('Target.getTargets', { filter: [{ type: 'tab' }] });
  const target = targetInfos.find(item => item.url === website.url());
  assert.ok(target, 'Sample form has an open Chrome tab target');
  await command('Extensions.triggerAction', { id: installed.id, targetId: target.targetId });
  await panel.reload();
  await website.bringToFront();
  await panel.getByText('试用网申表 · 简历助手', { exact: true }).waitFor();
  await panel.getByRole('button', { name: '填写本页', exact: true }).evaluate(button => button.click());
  await panel.getByRole('heading', { name: '填写结果', exact: true }).waitFor();
  assert.equal(await website.locator('#name').inputValue(), '林予舟');
  assert.equal(await website.locator('#education-level').inputValue(), 'ba');
  assert.equal(await website.locator('#school').getAttribute('data-selected'), '远山大学');
  assert.equal(await website.locator('#school-2').inputValue(), '海湾理工大学');
  assert.equal(await website.locator('#major-2').inputValue(), '软件工程');
  assert.equal(await website.locator('#edu-end-2').inputValue(), '2029-06');
  assert.equal(await website.locator('#company').inputValue(), '青岚科技');
  assert.equal(await website.locator('#description').inputValue(), '支持从课表生成提醒。\n新增移动端提醒。\n新增桌面通知。');
  assert.equal(await website.locator('#agreement').isChecked(), false);
  assert.equal(await website.locator('#emergency').inputValue(), '');
  assert.equal(await website.locator('#paper-1').inputValue(), 'Learning from Campus Service Tickets');
  assert.equal(await website.locator('#venue-1').inputValue(), '软件工程实践研讨会');
  assert.equal(await website.locator('#status-1').inputValue(), '在审');
  assert.equal(await website.locator('#paper-2').inputValue(), '校园设施报修的文本分类');
  assert.match(await website.locator('#skills').inputValue(), /Python（熟悉）[\s\S]+C\+\+（掌握）/);
  assert.equal(upstreamCalls.length, 1);
  const cold = await panel.locator('.panel-results-head span').textContent();
  if (shots) await panel.screenshot({ path: join(shots, '填表侧栏.png') });
  await panel.getByRole('button', { name: '填写本页', exact: true }).evaluate(button => button.click());
  await panel.getByRole('heading', { name: '填写结果', exact: true }).waitFor();
  const warm = await panel.locator('.panel-results-head span').textContent();
  assert.equal(upstreamCalls.length, 1);
  console.log(`Chromium UI flow passed. Fixture fill ${cold}, repeat ${warm}.`);

  await website.goto(`http://localhost:${sample.address().port}/aui-education`);
  await panel.getByText('测试网申教育经历', { exact: true }).waitFor();
  await panel.getByRole('button', { name: '填写本页', exact: true }).evaluate(button => button.click());
  await panel.getByText('网页已有值与档案不同，请核对', { exact: true }).waitFor();
  assert.equal(await website.locator('#start-2').inputValue(), '2022-09');
  assert.equal(await website.locator('#end-2').getAttribute('data-committed'), '2029-06');
  assert.equal(await website.locator('#level-2').getAttribute('data-committed'), '硕士');
  assert.equal(await panel.getByText('联动下拉需补录国家/地区、省份、城市', { exact: true }).count(), 2);
  assert.equal(await website.locator('input[name="cadre"]:checked').count(), 0);
  assert.equal(await website.evaluate(() => window.submissions), 0);
  console.log('AUI form labels, date entry, readonly select, and record conflicts passed.');

  await website.goto('http://localhost:' + sample.address().port + '/combined');
  await panel.getByText('测试网申合并栏', { exact: true }).waitFor();
  await panel.locator('.panel-selection > summary').evaluate(summary => summary.click());
  await panel.getByRole('checkbox', { name: /Docker/ }).evaluate(box => box.click());
  await panel.getByRole('button', { name: '填写本页', exact: true }).evaluate(button => button.click());
  await panel.getByRole('heading', { name: '填写结果', exact: true }).waitFor();
  const combined = await website.locator('#combined').inputValue();
  assert.match(combined, /论文成果\nLearning from Campus Service Tickets[\s\S]+校园设施报修的文本分类/);
  assert.match(combined, /专业技能\n[\s\S]+Git/);
  assert.doesNotMatch(combined, /Docker/);
  assert.equal(await website.locator('#generic').inputValue(), '');

  await website.goto('http://localhost:' + sample.address().port + '/skill-rows');
  await panel.getByText('测试网申技能行', { exact: true }).waitFor();
  await panel.getByRole('button', { name: '填写本页', exact: true }).evaluate(button => button.click());
  await panel.getByRole('heading', { name: '填写结果', exact: true }).waitFor();
  assert.equal(await website.locator('#skill-1').inputValue(), 'C++');
  assert.equal(await website.locator('#proficiency-1').inputValue(), '掌握');
  assert.equal(await website.locator('#skill-2').inputValue(), 'Python');
  assert.equal(await website.locator('#proficiency-2').inputValue(), '熟悉');

  await archive.bringToFront();
  await archive.getByRole('button', { name: '编辑', exact: true }).click();
  const badDescription = '原始项目说明。\n实习简历\n公司：示例测试实验室\n实习项目：归档工具\n项目描述：整理案例。\n科研成果\n论文题目：存放文档的研究\n论文题目：恢复文档的研究\n专业技能\n类型检查。';
  await archive.getByLabel('项目描述与成果', { exact: true }).fill(badDescription);
  await archive.getByRole('button', { name: '保存记录', exact: true }).click();
  await archive.getByRole('button', { name: '查看拆分', exact: true }).click();
  await archive.getByRole('button', { name: '确认拆分', exact: true }).click();
  await archive.getByText('已拆分项目后面的简历章节。', { exact: true }).waitFor();
  let repaired = await read();
  assert.equal(repaired.entries.find(entry => entry.id === id).values.description, '原始项目说明。');
  assert.equal(repaired.entries.find(entry => entry.values.name === '归档工具').parentId, repaired.entries.find(entry => entry.values.company === '示例测试实验室').id);
  assert.equal(repaired.personal.research, '论文题目：存放文档的研究\n论文题目：恢复文档的研究');
  assert.equal(repaired.personal.skills, '类型检查。');
  await archive.reload();
  await archive.getByRole('button', { name: '撤销拆分', exact: true }).click();
  await archive.getByText('已撤销这次拆分。', { exact: true }).waitFor();
  repaired = await read();
  assert.equal(repaired.entries.find(entry => entry.id === id).values.description, badDescription);
  assert.equal(repaired.entries.some(entry => entry.values.name === '归档工具'), false);
  console.log('Saved archive repair and undo passed.');

  await archive.getByRole('button', { name: '查看拆分', exact: true }).click();
  await archive.getByRole('button', { name: '确认拆分', exact: true }).click();
  await archive.getByRole('navigation').getByRole('button', { name: '论文成果', exact: true }).click();
  await archive.getByRole('button', { name: '拆分并审核', exact: true }).click();
  await archive.getByRole('checkbox', { name: '恢复文档的研究 论文成果', exact: true }).uncheck();
  await archive.getByRole('button', { name: '保存已选变更', exact: true }).click();
  await archive.getByText('已保存审核通过的条目。', { exact: true }).waitFor();
  await archive.getByRole('heading', { name: '存放文档的研究', exact: true }).waitFor();
  await archive.getByRole('button', { name: '拆分并审核', exact: true }).click();
  assert.equal(await archive.getByRole('checkbox', { name: '存放文档的研究 论文成果', exact: true }).count(), 0);
  await archive.getByRole('checkbox', { name: '恢复文档的研究 论文成果', exact: true }).waitFor();
  await archive.getByRole('button', { name: '关闭', exact: true }).first().click();
  await archive.getByRole('navigation').getByRole('button', { name: '技能', exact: true }).click();
  await archive.getByRole('button', { name: '拆分并审核', exact: true }).click();
  await archive.getByRole('checkbox', { name: '类型检查 技能', exact: true }).waitFor();
  await archive.getByRole('button', { name: '保存已选变更', exact: true }).click();
  await archive.getByRole('heading', { name: '类型检查', exact: true }).waitFor();
  assert.equal(upstreamCalls.length, 1);
  console.log('Legacy review, repeated publication rows, selected skill text, and combined fields passed.');
  // Fresh synthetic archive in this isolated browser profile. Simulate a flat provider response.
  const saved = { personal: { name: '示例' }, entries: [
    { id: 'prior', kind: 'internship', values: { company: '青岚科技有限公司', startDate: '2026.07', description: '保留原职责' } },
    { id: 'prior-project', kind: 'project', values: { name: '服务台', link: 'https://example.com/desk', description: '保留原成果' } },
  ] };
  await archive.evaluate(profile => chrome.storage.local.set({ resumeArchive: { revision: 1, profile } }), saved);
  await archive.reload();
  const projectText = [
    '实习经历', '青岚科技有限公司：软件开发实习生 2026.07 - 2026.10', '工作内容：客服业务。',
    '工单分派平台', '项目背景：减少重复派单。', '项目经历',
    '服务台 | GitHub：https://example.com/desk 2026.06 - 2026.10', '项目介绍：改进服务。',
    '统计工具：工单分析 2026.08', '远山大学实验室 | 编程挑战赛 | GitHub：https://example.com/stats', '项目背景：工单分析。',
  ].join('\n');
  await archive.getByRole('button', { name: '导入简历', exact: true }).click();
  await archive.getByLabel('简历或补充文字').fill(projectText);
  await archive.getByRole('button', { name: '使用 DeepSeek 解析' }).click();
  await archive.getByRole('button', { name: '发送并解析' }).click();
  await archive.getByLabel('只补录新项目（2）').check();
  await archive.getByText('实习项目 · 青岚科技有限公司', { exact: true }).waitFor();
  assert.equal(await archive.getByLabel('项目经历的保存位置', { exact: true }).count(), 2);
  await archive.getByRole('button', { name: '保存已选变更', exact: true }).click();
  await archive.getByText('导入变更已保存。', { exact: true }).waitFor();
  const supplemented = await read();
  assert.deepEqual(supplemented.entries.slice(0, 2), saved.entries);
  assert.equal(supplemented.entries.length, 4);
  assert.equal(supplemented.entries.find(item => item.values.name === '工单分派平台').parentId, 'prior');
  assert.equal(supplemented.entries.find(item => item.values.name === '统计工具：工单分析').parentId, undefined);
  await archive.getByRole('button', { name: '导入简历', exact: true }).click();
  await archive.getByLabel('简历或补充文字').fill(projectText);
  await archive.getByRole('button', { name: '本地解析', exact: true }).click();
  await archive.getByText('返回原文').waitFor();
  assert.equal(await archive.getByText(/只补录新项目/).count(), 0);
  assert.equal(upstreamCalls.length, 2);
  console.log('Project-only recovery, internship linking and re-import passed.');
  const campusProfile = { personal: { name: '测试姓名', gender: '女', idCountry: '中国', idType: '身份证', phoneCode: '+86', phone: '13800000000', summary: '喜欢拆解问题' }, entries: [
    { id: 'e1', kind: 'education', values: { school: '远山大学', major: '计算机科学与技术', level: '本科', schoolCountry: '中国', schoolProvince: '广东', schoolCity: '深圳', rank: '10%-20%', cadre: '否', keyLab: '是' } },
    { id: 'e2', kind: 'education', values: { school: '海湾理工大学', major: '软件工程', schoolCountry: '中国', schoolProvince: '广东', schoolCity: '广州' } },
    { id: 'i', kind: 'internship', values: { company: '示例公司', role: '实习生', department: '研发组', description: '实习说明' } },
    { id: 'p', kind: 'project', values: { name: '演示工具', role: '开发', description: '项目说明' } },
    { id: 'l', kind: 'language', values: { language: '英语', proficiency: '良好', certificate: 'CET-6', score: '550' } },
    { id: 'a', kind: 'competition', values: { name: '程序设计赛', scope: '省级', grade: '二等奖', awardDate: '2024-11', description: '编写工具' } },
    { id: 's', kind: 'scholarship', values: { name: '学业奖学金', scope: '校级', grade: '一等奖', awardDate: '2025-10' } },
  ] };
  await archive.evaluate(profile => chrome.storage.local.set({ resumeArchive: { revision: 7, profile } }), campusProfile);
  await website.goto('http://localhost:' + sample.address().port + '/aui-education?full');
  await website.bringToFront();
  await panel.getByText('校招简历全表', { exact: true }).waitFor();
  const runPanel = async (buttonName, heading) => {
    await panel.getByRole('button', { name: buttonName, exact: true }).evaluate(button => button.click());
    await panel.getByRole('heading', { name: heading, exact: true }).waitFor({ timeout: 8000 });
  };
  await runPanel('检查本页', '检查结果');
  assert.equal(await website.evaluate(() => window.changes), 0);
  const getCounts = () => panel.locator('.status-tabs strong').allTextContents();
  if (shots) await panel.screenshot({ path: join(shots, '检查本页.png') });
  const previewCounts = await getCounts();
  assert.ok(Number(previewCounts[1]) >= 25, 'Expected local candidates, got ' + previewCounts);
  assert.equal(await website.locator('#summary').inputValue(), '');
  const customPage = browser.waitForEvent('page');
  await panel.getByRole('button', { name: '补录 擅长的工具组合', exact: true }).evaluate(button => button.click());
  const editor = await customPage;
  await editor.setViewportSize({ width: 1200, height: 810 });
  await editor.getByLabel('网站域名', { exact: true }).waitFor({ timeout: 5000 });
  assert.equal(await editor.getByLabel('网站域名', { exact: true }).inputValue(), 'localhost');
  assert.equal(await editor.getByLabel('网页字段名称', { exact: true }).inputValue(), '擅长的工具组合');
  await editor.getByLabel('填写内容', { exact: true }).fill('编辑器和调试工具');
  await editor.getByRole('button', { name: '保存记录' }).click();
  await editor.getByText('记录已保存。').waitFor();
  await editor.getByRole('navigation').getByRole('button', { name: '语言、奖项与更多' }).click();
  await editor.getByRole('heading', { name: '英语', exact: true }).waitFor();
  await editor.getByRole('article').filter({has:editor.getByRole('heading',{name:'英语',exact:true})}).getByRole('button',{name:'编辑',exact:true}).click();
  const languageDialog=editor.getByRole('dialog');
  const proficiencyInput=languageDialog.getByLabel('熟练程度',{exact:true});
  assert.equal(await proficiencyInput.inputValue(),'良好');
  for(const level of ['日常会话','熟练']){
    await languageDialog.getByRole('button',{name:level,exact:true}).click();
    assert.equal(await proficiencyInput.inputValue(),level);
  }
  await languageDialog.getByRole('button',{name:'取消',exact:true}).click();
  if (shots) await editor.screenshot({ path: join(shots, '语言与奖项.png') });
  await editor.getByRole('button', { name: /奖学金 1/ }).click();
  await editor.getByRole('heading', { name: '学业奖学金' }).waitFor();
  await editor.close();
  await website.bringToFront();
  await panel.getByText('校招简历全表', { exact: true }).waitFor();
  await runPanel('填写本页', '填写结果');
  const fillCounts = await getCounts();
  console.log('Campus form counts [pending, ready/filled, existing]', previewCounts, fillCounts);
  for (const [id, expected] of Object.entries({
    'country-1': '中国', 'region-1': '广东省', 'city-1': '深圳市', 'country-2': '法国', 'region-2': '', 'rank-1': '10%~20%',
    savedName: '已有姓名', gender: '女', issuer: '中国', 'id-type': '身份证', 'private-id': '', code: '+86', mobile: '13800000000',
    summary: '喜欢拆解问题', tools: '编辑器和调试工具', employer: '示例公司', dept: '研发组', 'work-role': '实习生', 'work-notes': '实习说明',
    project: '演示工具', role: '开发', 'project-notes': '项目说明', language: '英语', proficiency: '良好', certificate: 'CET-6', score: '550',
    scope: '省级', competition: '程序设计赛', grade: '二等奖', 'award-date': '2024-11', description: '编写工具',
    'scholarship-scope': '校级', scholarship: '学业奖学金', 'scholarship-grade': '一等奖', 'scholarship-date': '2025-10',
  })) assert.equal(await website.locator('#' + id).inputValue(), expected, id);
  assert.equal(await website.locator('input[name=cadre]:checked').inputValue(), '0');
  assert.equal(await website.locator('input[name=lab]:checked').inputValue(), '1');
  assert.equal(await website.locator('#consent').isChecked(), false);
  const changed = await website.evaluate(() => window.changes);
  await runPanel('填写本页', '填写结果');
  assert.equal(await website.evaluate(() => window.changes), changed);
  assert.equal(await website.evaluate(() => window.submissions), 0);
  assert.equal(await website.locator('input[type=radio]:checked').count(), 2);
  assert.equal(upstreamCalls.length, 2);
  console.log('Read-only checks, site fields, cascading locations, radio buttons, separate work/project and award rows passed.');
  await panel.getByRole('button', { name: /待处理/ }).evaluate(button => button.click());
  const pending = await panel.locator('.result-row strong').allTextContents();
  console.log('Campus fields remaining after filling', pending);
  assert.ok(pending.every(label => /姓名|证件号码|隐私协议|毕业或预计毕业时间|就读院系|学习成绩排名|是否国家重点实验室|是否学生干部|学历|毕业院校所在国家/.test(label)));
  const addPage = browser.waitForEvent('page');
  await panel.getByRole('button', { name: /补录 远山大学 · 就读院系/ }).evaluate(button => button.click());
  const schoolEditor = await addPage;
  await schoolEditor.setViewportSize({ width: 1200, height: 970 });
  await schoolEditor.getByRole('dialog', { name: /编辑 远山大学/ }).waitFor({ timeout: 5000 });
  await schoolEditor.getByLabel('院系', { exact: true }).fill('测试学院');
  if (shots) await schoolEditor.screenshot({ path: join(shots, '补录教育经历.png') });
  await schoolEditor.getByRole('button', { name: '保存记录', exact: true }).click();
  await schoolEditor.getByText('记录已保存。', { exact: true }).waitFor();
  await schoolEditor.close();
  await website.bringToFront();
  await panel.getByText('校招简历全表', { exact: true }).waitFor();
  await runPanel('填写本页', '填写结果');
  assert.deepEqual(await website.locator('[placeholder="请填写院系完整中文名称"]').evaluateAll(inputs => inputs.map(i => i.value)), ['测试学院', '']);
  const complete = await read();
  Object.assign(complete.entries.find(entry => entry.id === 'e1').values, { endDate: '2026-06' });
  Object.assign(complete.entries.find(entry => entry.id === 'e2').values, {
    endDate: '2025-07', department: '示例院系', level: '硕士', rank: '前10%', keyLab: '否', cadre: '是',
  });
  await archive.evaluate(profile => chrome.storage.local.set({ resumeArchive: { revision: 11, profile } }), complete);
  await website.reload();
  await website.locator('#country-2').evaluate(input => { input.value = ''; });
  await panel.getByText('校招简历全表', { exact: true }).waitFor();
  await runPanel('检查本页', '检查结果');
  assert.equal(await website.evaluate(() => window.changes), 0);
  assert.deepEqual(await getCounts(), ['3', '40', '7']);
  const scanTime = await panel.locator('.panel-results-head span').textContent();
  await runPanel('填写本页', '填写结果');
  const total = await getCounts();
  console.log('Complete campus profile [pending, filled, existing]', total, 'scan', scanTime, 'fill', await panel.locator('.panel-results-head span').textContent());
  assert.deepEqual(total, ['3', '40', '7']);
  assert.equal(await website.locator('#end-1').inputValue(), '2026-06');
  assert.equal(await website.locator('#end-2').inputValue(), '2025-07');
  assert.equal(await website.locator('#city-2').inputValue(), '广州市');
  assert.equal(await website.locator('#level-2').inputValue(), '硕士');
  assert.equal(await website.locator('#rank-2').inputValue(), '前10%');
  assert.deepEqual(await website.locator('input[name=cadre]:checked').evaluateAll(nodes => nodes.map(node => node.value)), ['0', '1']);
  assert.deepEqual(await website.locator('input[name=lab]:checked').evaluateAll(nodes => nodes.map(node => node.value)), ['1', '0']);
  assert.equal(await website.locator('#private-id').inputValue(), '');
  assert.equal(await website.locator('#consent').isChecked(), false);
  assert.equal(await website.evaluate(() => window.submissions), 0);
  if (shots) await panel.screenshot({ path: join(shots, '校招填写结果.png') });
  const successfulMajors = ['closed','open','keyup','delayed','focus','separate','inputOnly','anchored','closing'];
  for (const mode of [...successfulMajors,'rollback','missing','duplicate','edited']) {
    await website.goto('http://localhost:' + sample.address().port + '/major-search?' + mode);
    await website.bringToFront();
    await panel.getByText('专业搜索 · 校招简历测试', { exact: true }).waitFor();
    await runPanel('检查本页', '检查结果');
    assert.equal(await website.locator('#major').inputValue(), '');
    assert.equal(await panel.getByText(/档案专业「计算机科学与技术」/).count(), 1);
    await runPanel('填写本页', '填写结果');
    const accepted = successfulMajors.includes(mode);
    assert.deepEqual(await website.evaluate(() => window.selections), accepted || mode === 'rollback' ? ['计算机科学与技术'] : [], mode);
    assert.equal(await website.locator('#major').inputValue(), accepted ? '计算机科学与技术' : mode === 'edited' ? '手动输入的新专业' : '', mode);
    assert.equal(await website.evaluate(() => window.submissions), 0, mode);
    assert.deepEqual(await getCounts(), accepted ? ['0','1','1'] : ['1','0','1'], mode);
    if (mode === 'duplicate') assert.equal(await panel.getByText(/专业列表有多个/).count(), 1);
    if (mode === 'missing') assert.equal(await panel.getByText(/未找到唯一匹配的专业/).count(), 1);
    if (accepted) {
      await runPanel('填写本页', '填写结果');
      assert.deepEqual(await website.evaluate(() => window.selections), ['计算机科学与技术']);
      assert.deepEqual(await getCounts(), ['0','0','2']);
    }
  }
  console.log('Searchable majors: closed and already-open lists, replaced menu, ambiguity and manual edits passed.');
  await website.goto('http://localhost:' + sample.address().port + '/major-search?single');
  await website.evaluate(() => {
    document.querySelector('fieldset').insertAdjacentHTML('beforeend', '<label>学习成绩排名<input id="ranking"></label>');
  });
  await runPanel('检查本页', '检查结果');
  assert.deepEqual(await getCounts(), ['0','2','1']);
  const justMajor = () => panel.getByRole('button', { name: '只填此项 远山大学 · 专业', exact: true }).evaluate(button => button.click());
  await website.locator('#major').evaluate(node => {node.value = '新填入的值';});
  await justMajor();
  await panel.getByRole('alert').filter({ hasText: '重新检查' }).waitFor();
  assert.equal(await website.locator('#major').inputValue(),'新填入的值');
  await website.locator('#major').evaluate(node => {node.value = '';});
  await runPanel('检查本页', '检查结果');
  await justMajor();
  await panel.getByRole('status').filter({ hasText: '已填写并回读「远山大学 · 专业」' }).waitFor();
  assert.deepEqual(await getCounts(), ['0','1','2']);
  assert.equal(await website.locator('#major').inputValue(), '计算机科学与技术');
  assert.equal(await website.locator('#ranking').inputValue(), '');
  assert.equal(await website.evaluate(() => window.submissions), 0);
  console.log('Single major fill, stale input protection, untouched ranking and no submission passed.');
  for (const mode of ['aria','ant','element']) {
    await website.evaluate(mode => {
      const aria = mode === 'aria';
      const ant = mode === 'ant';
      const owner = aria ? 'control' : ant ? 'ant-select' : 'el-select';
      const popup = aria ? 'choices' : ant ? 'ant-select-dropdown' : 'el-select-dropdown';
      const optionClass = aria ? 'choice' : ant ? 'ant-select-item-option' : 'el-select-dropdown__item';
      document.body.innerHTML = '<form><fieldset><legend>教育经历</legend><label>院校<input value="远山大学"></label>' +
        '<div class="' + owner + '"><input role="combobox" aria-label="专业" aria-controls="matches" id="query"></div>' +
        '</fieldset></form><div class="' + popup + '" id="matches" hidden></div>';
      const input = document.getElementById('query');
      const menu = document.getElementById('matches');
      input.oninput = () => {
        if (document.activeElement !== input || input.value !== '计算机科学与技术') return;
        menu.hidden = false;
        menu.innerHTML = '<div class="' + optionClass + '" role="option">计算机科学与技术</div>';
        menu.firstElementChild.onclick = () => {
          input.dataset.committed = menu.firstElementChild.textContent;
          menu.hidden = true;
        };
      };
      input.onchange = () => { if (!input.dataset.committed) menu.hidden = true; };
      input.onblur = () => { input.value = input.dataset.committed || ''; };
    }, mode);
    await runPanel('填写本页','填写结果');
    assert.equal(await website.locator('#query').getAttribute('data-committed'), '计算机科学与技术', mode);
    assert.deepEqual(await getCounts(), ['0','1','1'], mode);
  }
  await website.goto('http://localhost:' + sample.address().port + '/another-site');
  await panel.getByText('其他网申系统', { exact: true }).waitFor();
  await runPanel('填写本页', '填写结果');
  assert.equal(await website.locator('#level').inputValue(), '大学本科');
  assert.equal(await website.locator('.ant-select-selection-item').textContent({ timeout: 1000 }), '女');
  assert.equal(await website.locator('input[name="role"]:checked').inputValue({ timeout: 1000 }), '0');
  assert.equal(await website.locator('#other').inputValue(), '');
  console.log('In-place education supplementation, native radios, Element and Ant style menus passed.');
  // A second portal uses day, month, text masks, and localized option labels in the same application.
  const mixedProfile = structuredClone(complete);
  Object.assign(mixedProfile.entries[0].values, { startDate: '2024.9', endDate: '2027.06', studyMode:'全日制', rank:'前20%' });
  Object.assign(mixedProfile.entries[1].values, { startDate: '2020年9月', endDate: '2024/6/3' });
  await archive.evaluate(profile => chrome.storage.local.set({ resumeArchive: { revision: 12, profile } }), mixedProfile);
  await website.goto('http://localhost:' + sample.address().port + '/aui-education?masks');
  await website.evaluate(() => {
    document.title = '多格式招聘表单';
    const start = document.getElementById('start-1');
    start.value = '';
    start.dataset.dateFormat = 'yyyy-MM-dd';
    start.addEventListener('blur', () => {
      if (start.dataset.raw?.length === 10) start.value = start.dataset.raw;
    });
    start.addEventListener('input', () => { start.dataset.raw = start.value; });
    const native = (key, type, hint = '') => {
      const old = document.getElementById(key);
      old.closest('.picker').outerHTML = '<input type="' + type + '" id="' + key + '" placeholder="' + hint + '">';
    };
    native('end-1','date');
    native('start-2','month');
    native('end-2','text','DD/MM/YYYY');
    document.querySelector('#rank-1').closest('.aui-select').dataset.options = 'TOP5%|TOP10%|TOP20%|TOP25%';
    document.querySelector('form').insertAdjacentHTML('beforeend',
      '<label>学制<select id="mode"><option value="">请选择</option><option value="f">全日制</option><option value="p">非全日制</option></select></label>');
    document.querySelector('#mode').addEventListener('change', () => requestAnimationFrame(() => { document.querySelector('#end-2').value = ''; }), { once: true });
  });
  await panel.getByText('多格式招聘表单', { exact: true }).waitFor();
  const preference = panel.getByRole('checkbox', { name: /经历日期必须填到日/ });
  await preference.evaluate(input => input.click());
  await panel.waitForFunction(async () => (await chrome.storage.local.get('firstDay')).firstDay === true);
  await runPanel('检查本页', '检查结果');
  await panel.getByText(/2 项日期将按当月/).waitFor({ timeout: 3000 });
  assert.equal(await website.locator('#start-1').inputValue(), '');
  await runPanel('填写本页', '填写结果');
  await panel.getByText(/2 项日期已按当月/).waitFor({ timeout: 3000 });
  assert.equal(await website.locator('#start-1').inputValue(), '2024-09-01');
  assert.equal(await website.locator('#end-1').inputValue(), '2027-06-01');
  assert.equal(await website.locator('#start-2').inputValue(), '2020-09');
  assert.equal(await website.locator('#rank-1').inputValue(), 'TOP20%');
  assert.equal(await website.locator('#mode').inputValue(), 'f');
  assert.equal(await website.locator('#end-2').inputValue(), '');
  assert.ok(await panel.getByText(/网页未保留输入/).count() > 0);
  await panel.getByText(/2 项日期已按当月/).evaluate(btn => btn.click());
  assert.equal(await panel.getByText('日期待核对').count(), 2);
  if (shots) await panel.screenshot({ path: join(shots, '跨网站日期核对.png') });
  await runPanel('填写本页', '填写结果');
  assert.equal(await website.locator('#end-2').inputValue(), '03/06/2024');
  assert.equal(await website.evaluate(() => window.submissions), 0);
  assert.equal((await read()).entries[0].values.startDate, '2024.9');
  // On some sites only the associated label carries a format. Both orders must round-trip.
  await website.evaluate(() => {
    document.body.innerHTML = `<form><fieldset><legend>教育经历</legend>
      <label for="arrival">入学时间 (DD/MM/YYYY) *</label><input id="arrival">
      <label>毕业日期（MM/DD/YYYY）<input id="leaving"></label>
    </fieldset></form>`;
  });
  await runPanel('填写本页', '填写结果');
  assert.deepEqual(await getCounts(), ['0','2','0']);
  assert.equal(await website.locator('#arrival').inputValue(), '01/09/2024');
  assert.equal(await website.locator('#leaving').inputValue(), '06/01/2027');
  await runPanel('检查本页', '检查结果');
  assert.deepEqual(await getCounts(), ['0','0','2']);
  assert.equal(await panel.getByText('日期待核对').count(), 2);
  // Two schools plus one internship, with a municipality whose last cascading choice is still blank.
  const partial = structuredClone(mixedProfile);
  Object.assign(partial.entries[0].values, { schoolCountry:'中华人民共和国', schoolProvince:'上海市', schoolCity:'上海市' });
  Object.assign(partial.entries[1].values, { endDate: '2024.06' });
  Object.assign(partial.entries.find(entry => entry.kind === 'internship').values, { startDate:'2023年7月', endDate:'2023.9' });
  await archive.evaluate(profile => chrome.storage.local.set({ resumeArchive: { revision: 13, profile } }), partial);
  await website.goto('http://localhost:' + sample.address().port + '/aui-education?partial');
  await website.evaluate(() => {
    document.title = '校招补全测试';
    const input = id => document.getElementById(id);
    document.querySelectorAll('.aui-form-item').forEach(row => {
      if (!row.querySelector('.picker,#country-1,#rank-1,#school-1,#school-2')) row.remove();
    });
    input('country-1').value = '中国';
    input('region-1').value = '上海';
    input('city-1').closest('.aui-select').dataset.options = '上海';
    input('rank-1').closest('.aui-select').dataset.options = 'TOP5%|TOP10%|TOP20%|TOP25%';
    for (const node of document.querySelectorAll('.picker input')) {
      const replacement = node.cloneNode();
      replacement.value = '';
      replacement.dataset.format = 'YYYY-MM-DD';
      node.replaceWith(replacement);
    }
    document.querySelector('form').insertAdjacentHTML('beforeend',
      '<label>学制<select id="study"><option value="">请选择</option><option>全日制</option><option>非全日制</option></select></label>');
    document.body.insertAdjacentHTML('beforeend', `<fieldset><legend>工作/实习经历</legend>
      <label>开始时间<input type="date" id="since"></label><label>结束时间<input type="date" id="until"></label>
    </fieldset>`);
  });
  await panel.getByText('校招补全测试', { exact: true }).waitFor();
  await runPanel('检查本页', '检查结果');
  assert.deepEqual(await getCounts(), ['0','9','2']);
  await runPanel('填写本页', '填写结果');
  assert.deepEqual(await getCounts(), ['0','9','2']);
  assert.equal(await panel.getByText('日期待核对').count(), 6);
  if (shots) {
    await website.screenshot({ path: join(shots, '校招九项模拟填写.png'), fullPage: true });
    await panel.screenshot({ path: join(shots, '校招九项回读.png'), fullPage: true });
  }
  assert.deepEqual(await website.evaluate(() => ['start-1','end-1','start-2','end-2','since','until','country-1','region-1','city-1','rank-1','study']
    .map(id => document.getElementById(id).value)), ['2024-09-01','2027-06-01','2020-09-01','2024-06-01','2023-07-01','2023-09-01','中国','上海','上海','TOP20%','全日制']);
  await runPanel('检查本页', '检查结果');
  assert.deepEqual(await getCounts(), ['0','0','11']);
  assert.equal(await website.evaluate(() => window.submissions), 0);
  console.log('Mixed formats, day completion, localized menus and detection of a page resetting filled values passed.');
  await archive.reload();
  await archive.getByText('证件与联系信息', { exact:true }).click();
  await archive.getByLabel('籍贯', {exact:true}).fill('江苏省南京市');
  await archive.getByLabel('民族', {exact:true}).fill('汉族');
  const idField = archive.getByLabel('身份证号', {exact:true});
  assert.equal(await idField.getAttribute('type'), 'password');
  await idField.fill('00000000000000000x');
  await archive.getByRole('button', {name:'保存个人信息'}).click();
  await archive.getByText('个人信息已保存。').waitFor();
  await archive.reload();
  await idField.waitFor({state:'attached'});
  assert.equal(await idField.inputValue(),'00000000000000000x');
  await website.goto('http://localhost:' + sample.address().port + '/aui-education?full');
  await website.evaluate(() => {
    document.title = '证书和个人资料校招测试';
    const language = document.getElementById('language');
    language.disabled = true;
    language.value = '英语';
    document.getElementById('proficiency').value = '良好';
    const menu = document.getElementById('rank-1').closest('.aui-select');
    menu.dataset.options = '英语四级|英语六级|英语专业四级|英语专业八级|雅思|托福';
    menu.querySelector('input').id = 'exam';
    document.getElementById('certificate').replaceWith(menu);
    const section = language.closest('.module-container');
    document.body.replaceChildren(section);
    section.insertAdjacentHTML('afterend', `<form>
      <label>民族<select id="ethnic"><option value="">请选择</option><option>汉</option></select></label>
      <label>籍贯<select id="origin"><option value="">请选择</option><option>北京</option><option>江苏</option></select></label>
      <label>身份证号<input id="identity" name="idNumber"></label>
    </form>`);
  });
  await website.bringToFront();
  await panel.getByText('证书和个人资料校招测试', { exact:true }).waitFor();
  await runPanel('填写本页', '填写结果');
  assert.equal(await website.locator('#exam').inputValue(), '英语六级');
  assert.deepEqual(await getCounts(), ['1','4','2']);
  assert.equal(await website.locator('#ethnic').inputValue(), '汉');
  assert.equal(await website.locator('#origin').inputValue(), '江苏');
  assert.equal(await website.locator('#identity').inputValue(), '');
  await runPanel('检查本页', '检查结果');
  assert.deepEqual(await getCounts(), ['1','0','6']);
  assert.equal(await panel.getByText(/00000000000000000/i).count(), 0);
  console.log('Locked language row, CET-6 option, recheck, personal information and identity masking passed.');
  // Route this synthetic page entirely inside the isolated test browser.
  const secureForm = 'https://jobs.example.invalid/apply';
  await website.route(secureForm, route => route.fulfill({ contentType:'text/html; charset=utf-8',
    body:'<title>测试招聘证件栏</title><form><label>证件类型<input value="中国居民身份证"></label><label>证件号码<input id="number"></label></form>' }));
  await website.goto(secureForm);
  await website.bringToFront();
  await command('Extensions.triggerAction', { id: installed.id, targetId: target.targetId });
  await panel.reload();
  await website.bringToFront();
  await panel.getByText('测试招聘证件栏', {exact:true}).waitFor();
  assert.equal(await panel.getByRole('checkbox', {name:/身份证/}).count(), 0);
  await runPanel('检查本页', '检查结果');
  assert.deepEqual(await getCounts(), ['0','1','1']);
  assert.equal(await website.locator('#number').inputValue(), '');
  await runPanel('填写本页', '填写结果');
  assert.equal(await website.locator('#number').inputValue(), '00000000000000000X');
  assert.equal(await panel.getByText(/00000000000000000/i).count(), 0);
  await runPanel('检查本页', '检查结果');
  assert.deepEqual(await getCounts(), ['0','0','2']);
  console.log('HTTPS one-click ID, read-only preview and repeat protection passed.');
  const comparisonProfile = {
    personal: { gender: '女', name: '沈予安', email: 'demo@example.invalid', idNumber: '00000000000000000X' },
    entries: [
      { id: 'work1', kind: 'internship', values: { company: '青岚科技', description: '负责需求访谈、功能开发和上线验收。\n与团队共同交付工单系统。' } },
      { id: 'child', kind: 'project', parentId: 'work1', values: { name: '工单分派', description: '构建分派模型并进行评估。' } },
    ],
  };
  await archive.evaluate(profile => chrome.storage.local.set({ resumeArchive: { revision: 98, profile } }), comparisonProfile);
  await website.evaluate(() => {
    document.title = '实习申请表 · 示例网申';
    document.body.innerHTML = `<form>
      <fieldset><legend>实习经历</legend>
        <label>公司名称<input id="company" value="青岚科技"></label>
        <label>主要职责与业绩<textarea required id="duties">构建分派模型并进行评估。</textarea></label>
      </fieldset>
      <fieldset><legend>项目经历</legend>
        <label>项目名称<input value="工单分派"></label>
        <label>主要职责与业绩<textarea id="project">构建分派模型并进行评估。</textarea></label>
      </fieldset>
      <label>性别<select id="sex"><option value="m">男</option><option value="f">女</option></select></label>
      <label>姓名<input id="name" value="网页姓名"></label>
      <label>邮箱<input id="mail" type="email"></label>
      <label>身份证号<input id="identity" value="000000000000000012"></label>
      <button>保存</button></form>`;
    window.edits = [];
    document.addEventListener('change', e => window.edits.push(e.target.id));
    document.addEventListener('submit', e => { e.preventDefault(); window.edits.push('submit'); });
  });
  const dutyCard = panel.locator('.difference').filter({ hasText: '青岚科技' });
  const genderCard = panel.locator('.difference').filter({ hasText: '性别' });
  const cardButton = (card, name) => card.getByRole('button', { name, exact: true }).evaluate(button => button.click());
  const replaceCard = card => cardButton(card, '用档案替换');
  const oldDuty = comparisonProfile.entries[1].values.description;
  const newDuty = comparisonProfile.entries[0].values.description;
  await panel.getByText('实习申请表 · 示例网申', {exact:true}).waitFor();
  await runPanel('检查本页', '检查结果');
  assert.deepEqual(await dutyCard.locator('dd').allTextContents(), [oldDuty, newDuty]);
  assert.deepEqual(await genderCard.locator('dd').allTextContents(), ['男', '女']);
  assert.equal(await panel.locator('.difference').count(), 3);
  assert.doesNotMatch(await panel.locator('body').innerText(), /0000000000000000/);
  if (shots) await panel.screenshot({ path: join(shots, '对比替换.png'), fullPage: true });
  await cardButton(dutyCard, '保留网页');
  await panel.getByRole('status').filter({ hasText:'已保留' }).waitFor();
  assert.equal(await website.locator('#duties').inputValue(), oldDuty);
  assert.deepEqual(await website.evaluate(() => window.edits), []);
  await runPanel('填写本页', '填写结果');
  assert.equal(await website.locator('#duties').inputValue(), oldDuty);
  assert.deepEqual(await website.evaluate(() => window.edits), ['mail']);
  assert.deepEqual(await dutyCard.locator('dd').allTextContents(), [oldDuty, newDuty]);
  await website.locator('#duties').evaluate(node => { node.value = '刚刚手改'; });
  await replaceCard(dutyCard);
  await panel.getByRole('alert').filter({ hasText: '重新检查' }).waitFor();
  assert.equal(await website.locator('#duties').inputValue(), '刚刚手改');
  await runPanel('检查本页', '检查结果');
  await website.locator('#duties').evaluate(node => node.replaceWith(node.cloneNode(true)));
  await replaceCard(dutyCard);
  await panel.getByRole('alert').filter({ hasText: '重新检查' }).waitFor();
  assert.equal(await website.locator('#duties').inputValue(), '刚刚手改');
  await website.locator('#mail').evaluate(node => { node.value = ''; });
  await runPanel('检查本页', '检查结果');
  await replaceCard(dutyCard);
  await panel.getByRole('status').filter({ hasText: '已替换并回读「青岚科技' }).waitFor();
  assert.equal(await website.locator('#duties').inputValue(), newDuty);
  assert.equal(await website.locator('#project').inputValue(), oldDuty);
  assert.equal(await website.locator('#mail').inputValue(), '');
  assert.equal(await website.locator('#name').inputValue(), '网页姓名');
  assert.equal(await website.locator('#sex').inputValue(), 'm');
  assert.equal(await dutyCard.count(), 0);
  await replaceCard(genderCard);
  await panel.getByRole('status').filter({ hasText: '已替换并回读「性别' }).waitFor();
  assert.equal(await website.locator('#sex').inputValue(), 'f');
  assert.deepEqual(await website.evaluate(() => window.edits), ['mail', 'duties', 'sex']);
  assert.equal(await website.locator('#identity').inputValue(), '000000000000000012');
  assert.deepEqual((await read()).entries.map(row => row.values.description), [newDuty, oldDuty]);
  await website.evaluate(() => {
    document.querySelector('#name').addEventListener('input', e => { e.target.value = ''; }, { once: true });
  });
  await replaceCard(panel.locator('.difference').filter({ hasText: '网页姓名' }));
  await panel.getByRole('alert').filter({ hasText: '未保留' }).waitFor();
  assert.equal(await website.locator('#name').inputValue(), '网页姓名');
  assert.equal(await website.locator('#mail').inputValue(), '');
  await runPanel('检查本页', '检查结果');
  await archive.evaluate(() => chrome.storage.local.get('resumeArchive').then(({ resumeArchive }) =>
    chrome.storage.local.set({ resumeArchive: { ...resumeArchive, revision: 99 } })));
  await panel.locator('.panel-results').waitFor({state:'detached'});
  assert.equal(await website.locator('#name').inputValue(), '网页姓名');
  console.log('Compare, keep, single-field replacement, stale edits, new controls, readback and non-submission passed.');
  const menuUrl = 'https://jobs.example.invalid/menus';
  const menuHtml = await readFile(new URL('./fixtures/aui-menus.html', import.meta.url), 'utf8');
  const menuProfile = { personal: {gender:'男', idCountry:'中国', idType:'身份证', idNumber:'00000000000000000X'}, entries: [
    {id:'english',kind:'language',values:{language:'英语',certificate:'CET-6'}},
    {id:'study',kind:'education',values:{school:'示例大学',schoolCountry:'中国',schoolProvince:'江苏',schoolCity:'南京',studyMode:'全日制',rank:'前15%'}},
    {id:'new',kind:'scholarship',values:{name:'2025远山硕士新生奖学金',scope:'校级',grade:'三等奖',awardDate:'2025-10'}},
    {id:'studyAward',kind:'scholarship',values:{name:'2026远山硕士学业奖学金',scope:'校级',grade:'三等奖',awardDate:'2026-10'}},
  ]};
  await archive.evaluate(profile => chrome.storage.local.set({resumeArchive:{revision:100, profile}}), menuProfile);
  await website.route(menuUrl, route => route.fulfill({contentType:'text/html; charset=utf-8', body:menuHtml}));
  await website.goto(menuUrl);
  await website.bringToFront();
  await command('Extensions.triggerAction', { id: installed.id, targetId: target.targetId });
  await panel.reload();
  await website.bringToFront();
  await panel.getByText('校招下拉框联动测试',{exact:true}).waitFor();
  await runPanel('检查本页','检查结果');
  assert.equal(await website.locator('.aui-select-dropdown').count(),3);
  assert.equal(await website.locator('#number').inputValue(),'');
  await runPanel('填写本页','填写结果');
  const picks = await website.evaluate(() => window.selected);
  console.log('Concurrent AUI menus, accepted choices', picks);
  assert.deepEqual(picks,{gender:'男',issuer:'中国大陆',type:'居民身份证',country:'中国',province:'江苏省',city:'南京市',mode:'全日制',rank:'TOP20%'});
  assert.equal(await website.locator('#number').inputValue(),'00000000000000000X');
  assert.doesNotMatch(await panel.locator('body').innerText(),/00000000000000000/);
  assert.equal(await website.locator('#award').inputValue(),'远山硕士研究生学业学金');
  assert.equal(await website.locator('#grade').inputValue(),'');
  await panel.getByRole('button',{name:/前15%.*TOP20%/}).first().waitFor();
  const awardCard = panel.locator('.difference').filter({hasText:'远山硕士研究生学业学金'});
  assert.deepEqual(await awardCard.locator('dd').allTextContents(),['远山硕士研究生学业学金','2026远山硕士学业奖学金']);
  await replaceCard(awardCard);
  await panel.getByRole('status').filter({hasText:'已替换并回读'}).waitFor();
  assert.equal(await website.locator('#grade').inputValue(),'');
  await runPanel('填写本页','填写结果');
  assert.equal(await website.locator('#scope input').inputValue(),'校级');
  assert.equal(await website.locator('#grade').inputValue(),'三等奖');
  assert.equal(await website.locator('#awardDate').inputValue(),'2026-10');
  assert.equal(await website.locator('.aui-select-dropdown').count(),0);
  assert.equal(await website.evaluate(() => window.submissions),0);
  await website.evaluate(() => {
    const mode = document.querySelector('#mode input');
    mode.value = '';
    mode.closest('.aui-form-item').style.marginTop = '200vh';
    mode.addEventListener('click', event => {
      const rect = mode.getBoundingClientRect();
      if (rect.bottom > innerHeight || rect.top < 0) event.stopImmediatePropagation();
    }, true);
    scrollTo(0, 0);
  });
  assert.ok(await website.locator('#mode input').evaluate(node => node.getBoundingClientRect().top > innerHeight));
  await runPanel('填写本页','填写结果');
  assert.equal(await website.locator('#mode input').inputValue(),'全日制');
  assert.equal(await website.locator('#issuer input').inputValue(),'中国大陆');
  assert.equal(await website.locator('#language input').inputValue(),'');
  assert.equal(await website.locator('#exam').inputValue(),'CET-6');
  assert.match(await panel.locator('body').innerText(), /简体中文、繁体中文.*没有「英语」/);
  assert.equal(await website.evaluate(() => window.submissions),0);
  for (const scenario of ['linked', 'manual', 'issuerOnly']) {
    await website.reload();
    await website.bringToFront();
    await website.evaluate(scenario => {
      const issuer = document.querySelector('#issuer input');
      const exam = document.querySelector('#exam');
      if (scenario === 'manual') exam.value = '英语四级';
      const language = document.querySelector('#language input');
      issuer.closest('.aui-form-item').classList.add('is-error');
      issuer.onblur = () => {
        if (issuer.value !== '中国大陆') return;
        issuer.closest('.aui-form-item').classList.remove('is-error');
        issuer.closest('.aui-form-item').insertAdjacentHTML('afterend','<label>出生日期<input disabled value="2001-05-04"></label>');
        language.value = '英语';
        language.disabled = true;
        language.closest('.aui-form-item').classList.add('is-error');
        exam.value = '';
      };
    }, scenario);
    if (scenario === 'issuerOnly') {
      await runPanel('检查本页','检查结果');
      await panel.locator('.status-tabs button').filter({hasText:'可填写'}).evaluate(el => el.click());
      await panel.getByRole('button',{name:'只填此项 证件签发国家/地区', exact:true}).evaluate(el => el.click());
      await panel.getByRole('status').filter({hasText:'清空了语言证书'}).waitFor();
      assert.equal(await website.locator('#number').inputValue(),'');
    } else {
      await runPanel('填写本页','填写结果');
      if (scenario === 'manual') assert.match(await panel.locator('body').innerText(), /联动清空了原有内容/);
      assert.match(await panel.locator('body').innerText(), /网页已锁定此项并显示校验提示/);
      assert.equal(await website.locator('#number').inputValue(),'00000000000000000X');
    }
    assert.equal(await website.locator('#issuer input').inputValue(),'中国大陆');
    assert.equal(await website.locator('#language input').inputValue(),'英语');
    assert.equal(await website.locator('#exam').inputValue(),scenario === 'linked' ? '英语六级' : '');
    assert.equal(await website.evaluate(() => window.submissions),0);
  }
  console.log('Issuer validation on blur, language refresh, certificate recovery, manual and single-item guards passed.');
  for (const mode of ['passport','changed','single']) {
    await website.reload();
    await website.bringToFront();
    await website.evaluate(mode => {
      const type = document.querySelector('#type');
      if (mode === 'passport') type.dataset.options = '护照|其他';
      if (mode === 'changed') type.addEventListener('click', () => {
        const number = document.querySelector('#number');
        number.replaceWith(number.cloneNode());
      });
    }, mode);
    if (mode === 'single') {
      await runPanel('检查本页','检查结果');
      await panel.locator('.status-tabs button').filter({hasText:'可填写'}).evaluate(el => el.click());
      await panel.getByRole('button',{name:'只填此项 证件类型', exact:true}).evaluate(el => el.click());
      await panel.getByRole('status').filter({hasText:'已填写并回读'}).waitFor();
      assert.equal(await website.locator('#type input').inputValue(),'居民身份证');
    } else await runPanel('填写本页','填写结果');
    assert.equal(await website.locator('#number').inputValue(),'',mode);
    assert.equal(await website.evaluate(() => window.submissions),0);
  }
  console.log('Tier notice, scholarship confirmation, identity type dependency and replaced field guard passed.');
  // Start with all four scholarship inputs empty. The date pickers below only
  // commit after a paint and keep the old validation state until a later tick.
  const timingProfile = { personal:{}, entries:[
    ...menuProfile.entries.filter(e => e.kind === 'scholarship'),
    {id:'studyA', kind:'education', values:{school:'远山大学',startDate:'2025-09',endDate:'2028-06'}},
    {id:'studyB', kind:'education', values:{school:'海湾理工大学',startDate:'2019-09',endDate:'2023-06'}},
    {id:'work', kind:'internship', values:{company:'青岚科技',startDate:'2026-07',endDate:'2026-10'}},
  ]};
  await archive.evaluate(profile => chrome.storage.local.set({resumeArchive:{revision:101,profile},firstDay:true}),timingProfile);
  const timingUrl = 'https://jobs.example.invalid/award-dates';
  const timingHtml = await readFile(new URL('./fixtures/award-dates.html',import.meta.url),'utf8');
  await website.route(timingUrl, route => route.fulfill({contentType:'text/html; charset=utf-8',body:timingHtml}));
  await website.goto(timingUrl);
  await website.bringToFront();
  await panel.getByText('校招日期和奖学金', {exact:true}).waitFor();
  const awardInputs = () => website.locator('.scholarship-item input').evaluateAll(inputs => inputs.map(node=>node.value));
  const endInputs = () => website.locator('.end').evaluateAll(inputs => inputs.map(node=>node.value));
  const awardValues = ['校级','2025远山硕士新生奖学金','三等奖','2025-10-01','校级','2026远山硕士学业奖学金','三等奖','2026-10-01'];
  await runPanel('检查本页','检查结果');
  assert.deepEqual(await awardInputs(),Array(8).fill(''));
  assert.deepEqual(await endInputs(),['','','']);
  await runPanel('填写本页','填写结果');
  await website.waitForTimeout(300);
  console.log('Award and date readback',await awardInputs(),await endInputs(),await getCounts());
  assert.equal((await getCounts())[0],'0');
  assert.deepEqual(await awardInputs(),awardValues);
  assert.deepEqual(await endInputs(),['2028-06-01','2023-06-01','2026-10-01']);
  assert.deepEqual(await website.evaluate(()=>Object.values(window.committed).sort()),['2023-06-01','2025-10-01','2026-10-01','2026-10-01','2028-06-01']);
  assert.equal(await website.locator('.is-error').count(),0);
  assert.equal(await website.evaluate(()=>window.submissions),0);
  await runPanel('检查本页','检查结果');
  assert.deepEqual((await getCounts()).slice(0,2),['0','0']);
  await website.reload();
  await runPanel('检查本页','检查结果');
  await panel.locator('.status-tabs button').filter({hasText:'可填写'}).evaluate(el => el.click());
  await panel.getByRole('button',{ name:'只填此项 海湾理工大学 · 毕业或预计毕业时间',exact:true }).evaluate(node=>node.click(),undefined,{timeout:3500});
  await panel.getByRole('status').filter({hasText:'已填写并回读'}).waitFor({timeout:3500});
  assert.deepEqual(await endInputs(),['','2023-06-01','']);
  assert.deepEqual(await awardInputs(),Array(8).fill(''));
  for (const partial of [true,false]) {
    await website.reload();
    await website.evaluate(partial => {
      document.querySelector('.scholarship-item').remove();
      document.querySelector('.award-name').value=partial?'远山硕士研究生学业学金':'2026远山硕士学业奖学金';
    },partial);
    await runPanel('检查本页','检查结果');
    await panel.getByText('1 条奖学金未对应到网页').waitFor({timeout:3000});
    const button = partial ? '替换名称并补齐本条空项' : '补齐「2026远山硕士学业奖学金」的 3 个空项';
    await panel.getByRole('button',{ name:button,exact:true }).evaluate(node=>node.click(),undefined,{timeout:3500});
    await panel.getByRole('status').filter({hasText: '这条奖学金已回读'}).waitFor({timeout:5000});
    assert.deepEqual(await awardInputs(),awardValues.slice(4));
    assert.deepEqual(await endInputs(),['','','']);
    assert.equal(await website.evaluate(()=>window.submissions),0);
  }
  console.log('Delayed date commit, cleared end date recovery, two empty scholarship rows, confirmed name and scoped completion passed.');
  // Only a full-page fill may follow a verified school into newly mounted
  // dates. Do not fill the newly added start date or an existing end date.
  for (const initial of ['', '2029-07']) {
    await website.evaluate(saved => {
      document.body.innerHTML='<form><section><h2>教育信息</h2><label>学校名称<input id="uni"></label></section><button>提交</button></form>';
      document.querySelector('form').onsubmit=e=>{window.submissions++;e.preventDefault()};
      document.querySelector('#uni').onchange=e=>{
        e.target.closest('section').insertAdjacentHTML('beforeend','<label>毕业时间<input type="month" id="grad" value="'+saved+'"></label>'+
          '<label>入学时间<input type="month" id="start"></label>');
      };
    },initial);
    await runPanel('检查本页','检查结果');
    assert.equal(await website.locator('#grad').count(),0);
    await runPanel('填写本页','填写结果');
    assert.equal(await website.locator('#uni').inputValue(),'远山大学');
    assert.equal(await website.locator('#grad').inputValue(),initial || '2028-06');
    assert.equal(await website.locator('#start').inputValue(),'');
    assert.equal(await website.evaluate(()=>window.submissions),0);
  }
  console.log('Newly mounted graduation date scoped to the same school, existing values preserved.');
  const repeatUrl='https://jobs.example.invalid/repeat';
  const repeatHtml=await readFile(new URL('./fixtures/add-rows.html',import.meta.url),'utf8');
  const repeatProfile={personal:{},entries:[
    ...menuProfile.entries.filter(e=>e.kind==='scholarship'),
    ...['甲','乙','丙'].map(n=>({id:'p'+n,kind:'project',values:{name:'作品'+n,description:'内容'+n}})),
    ...['已有院校','备用院校'].map(school=>({id:'e'+school,kind:'education',values:{school}})),
  ]};
  await archive.evaluate(profile=>chrome.storage.local.set({resumeArchive:{revision:102,profile},firstDay:true}),repeatProfile);
  await website.route(repeatUrl,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:repeatHtml}));
  await website.goto(repeatUrl);
  await website.bringToFront();
  await panel.getByText('多条经历网申测试',{exact:true}).waitFor({timeout:5000});
  const calls=()=>website.evaluate(()=>window.calls);
  const rows=selector=>website.locator(selector).evaluateAll(list=>list.map(el=>el.value));
  const addedAwards=()=>rows('#awards input,#awards select');
  const addedProjects=()=>rows('#projects input,#projects textarea');
  const addAward=panel.getByRole('button',{name:'添加并填写「2025远山硕士新生奖学金」',exact:true});
  await runPanel('检查本页','检查结果');
  assert.deepEqual(await calls(),{awards:0,projects:0,unsafe:0});
  assert.equal(await addAward.count(),1);
  assert.equal(await panel.getByRole('button',{name:/添加并填写.*备用院校/}).count(),0);
  await addAward.evaluate(b=>b.click());
  await panel.locator('[role="status"],[role="alert"]').first().waitFor({timeout:5000});
  console.log('Single add',await panel.locator('[role="status"],[role="alert"]').first().innerText(),await addedAwards());
  assert.deepEqual(await calls(),{awards:1,projects:0,unsafe:0});
  assert.deepEqual(await addedAwards(),awardValues);
  assert.deepEqual(await addedProjects(),['','']);
  for (let pass=0;pass<2;pass++) {
    await runPanel('填写本页','填写结果');
    assert.deepEqual(await calls(),{awards:1,projects:2,unsafe:0});
    assert.deepEqual(await addedAwards(),awardValues);
    assert.deepEqual(await addedProjects(),['作品甲','内容甲','作品乙','内容乙','作品丙','内容丙']);
  }
  await website.reload();
  await runPanel('填写本页','填写结果');
  assert.deepEqual(await calls(),{awards:1,projects:2,unsafe:0});
  assert.deepEqual(await addedAwards(),awardValues);
  await website.reload();
  await website.evaluate(()=>{
    document.getElementById('addAward').after(document.getElementById('addAward').cloneNode(true));
    document.querySelector('#projects input').value='手填项目';
  });
  await runPanel('填写本页','填写结果');
  assert.deepEqual(await calls(),{awards:0,projects:0,unsafe:0});
  assert.deepEqual(await addedProjects(),['手填项目','']);
  console.log('Dynamic add, delayed prepend, scoped scholarship, spare blank project, duplicate click, unknown row and unsafe button guards passed.');
  // One full fill with two missing rows, followed by another fill on the
  // same document. Exercise the side panel and background re-planning too.
  await website.evaluate(()=>{
    document.body.innerHTML='<form><label>姓名<input value="保留原名"></label><div><div>荣誉与奖项</div>'+
      '<div><button type="button" id="new-award">添加</button></div></div><button>提交</button></form>';
    window.calls={added:0,unsafe:0};
    document.querySelector('form').onsubmit=e=>{e.preventDefault();window.calls.unsafe++};
    document.querySelector('#new-award').onclick=e=>{
      const i=window.calls.added++;
      const row=document.createElement('div');
      row.innerHTML='<label>获奖名称<input id="award['+i+'].title"></label>'+
        '<div><span>获奖时间</span><div><input readonly placeholder="YYYY"></div></div>'+
        '<label>描述<textarea id="award['+i+'].desc"></textarea></label><button type="button">上传附件</button>';
      row.querySelector('button').onclick=()=>window.calls.unsafe++;
      const year=row.querySelector('[placeholder=YYYY]');
      year.onclick=()=>{
        const grid=document.createElement('div');
        grid.innerHTML='<div>2024</div><div>2025</div><div>2026</div>';
        grid.onclick=ev=>{year.value=ev.target.textContent;grid.remove()};
        document.body.append(grid);
      };
      e.currentTarget.before(row);
    };
  });
  await runPanel('检查本页','检查结果');
  assert.equal(await addAward.count(),1);
  assert.deepEqual(await calls(),{added:0,unsafe:0});
  for (let pass=0;pass<2;pass++) {
    await runPanel('填写本页','填写结果');
    assert.deepEqual(await calls(),{added:2,unsafe:0});
    assert.deepEqual(await rows('form input,form textarea'),['保留原名','2025远山硕士新生奖学金','2025','校级 · 三等奖 · 2025-10',
      '2026远山硕士学业奖学金','2026','校级 · 三等奖 · 2026-10']);
    await runPanel('检查本页','检查结果');
    assert.equal(await addAward.count(),0);
  }
  console.log('Two scholarships added in one pass, year-only readback and repeated fill passed.');
  // Start a new document without a preceding scan or any per-item clicks.
  // Both award rows mount asynchronously. The second picker drops its first
  // selection, so the extension must retry the year without adding a row.
  const freshAwards='https://jobs.example.invalid/application/empty-awards';
  await website.route(freshAwards,route=>route.fulfill({contentType:'text/html; charset=utf-8',
    body:'<!doctype html><title>空白获奖栏网申测试</title><form><label>姓名<input value="保留原名"></label>'+
      '<div><div>获奖</div><div><div id="append" style="cursor:pointer">＋ 添加</div></div></div>'+
      '<button>提交简历</button></form>'}));
  await website.goto(freshAwards);
  await website.bringToFront();
  await panel.getByText('空白获奖栏网申测试',{exact:true}).waitFor({timeout:5000});
  await website.evaluate(()=>{
    const add=document.getElementById('append');
    window.calls={added:0,attempts:[0,0],committed:[],unsafe:0};
    document.querySelector('form').onsubmit=e=>{e.preventDefault();window.calls.unsafe++};
    add.onclick=()=>{
      const i=window.calls.added++;
      setTimeout(()=>{
        const row=document.createElement('div');
        row.style.minHeight='65vh';
        row.innerHTML='<label>获奖名称<input id="award['+i+'].title"></label>'+
          '<div><span>获奖时间</span><div><input readonly placeholder="YYYY"></div></div>'+
          '<label>描述<textarea id="award['+i+'].desc"></textarea></label><button type="button">上传附件</button>';
        row.querySelector('button').onclick=()=>window.calls.unsafe++;
        const input=row.querySelector('[placeholder=YYYY]');
        input.onclick=()=>setTimeout(()=>{
          const grid=document.createElement('div');
          grid.innerHTML='<div>2018 - 2026</div><div style="display:grid;grid-template-columns:repeat(3,1fr)">'+
            Array.from({length:9},(_,n)=>'<div><span>'+(n+2018)+'</span></div>').join('')+'</div>';
          grid.lastElementChild.onclick=e=>{
            const value=e.target.textContent;
            grid.remove();
            if (++window.calls.attempts[i]===1 && i===1) return;
            setTimeout(()=>{input.value=value;window.calls.committed[i]=value},35);
          };
          document.body.append(grid);
        },30);
        add.before(row);
      },45);
    };
  });
  assert.deepEqual(await rows('form input,form textarea'),['保留原名']);
  assert.deepEqual(await getCounts(),[]);
  await runPanel('填写本页','填写结果');
  const expectedCalls={added:2,attempts:[1,2],committed:['2025','2026'],unsafe:0};
  const expectedValues=['保留原名','2025远山硕士新生奖学金','2025','校级 · 三等奖 · 2025-10',
    '2026远山硕士学业奖学金','2026','校级 · 三等奖 · 2026-10'];
  assert.deepEqual(await calls(),expectedCalls);
  assert.deepEqual(await rows('form input,form textarea'),expectedValues);
  assert.deepEqual(await getCounts(),['0','6','1']);
  console.log('Direct fill from an empty awards section, no preview:',await calls(),await getCounts());
  await runPanel('检查本页','检查结果');
  assert.deepEqual(await getCounts(),['0','0','7']);
  await runPanel('填写本页','填写结果');
  assert.deepEqual(await calls(),expectedCalls);
  assert.deepEqual(await rows('form input,form textarea'),expectedValues);
  assert.deepEqual(await getCounts(),['0','0','7']);
  console.log('Repeat fill made no further additions or year selections.');
  // A newly added, unrecognised record cannot consume a personal field or
  // cancel matching in a different section. No retry in the same invocation.
  const independent='https://jobs.example.invalid/application/independent';
  await website.route(independent,route=>route.fulfill({contentType:'text/html; charset=utf-8',
    body:'<title>独立区块网申测试</title><form><label>姓名<input value="保留姓名"></label>'+
      '<div><div>项目经历</div><div><span>项目名称</span><input value="作品甲"><span>项目描述</span><textarea></textarea></div></div>'+
      '<div><div>奖学金</div><div><span id="addUnsafeRow">添加奖学金</span></div></div><button>保存</button></form>'}));
  await website.goto(independent);
  await website.bringToFront();
  await panel.getByText('独立区块网申测试',{exact:true}).waitFor({timeout:5000});
  await website.evaluate(()=>{
    window.added=0;
    document.getElementById('addUnsafeRow').onclick=e=>{
      window.added++;
      e.target.parentElement.insertAdjacentHTML('beforebegin','<div><label>其他资料<input></label></div>');
    };
  });
  await runPanel('填写本页','填写结果');
  assert.equal(await website.evaluate(()=>window.added),1);
  assert.deepEqual(await rows('form input,form textarea'),['保留姓名','作品甲','内容甲','']);
  await panel.getByText(/未能确认新增的奖学金栏/).waitFor({timeout:3000});
  console.log('Unrecognised addition stayed isolated and original values survived.');
  const profileView='https://jobs.example.invalid/resume/view';
  await website.route(profileView,route=>route.fulfill({contentType:'text/html; charset=utf-8',
    body:'<title>用户中心 | 社会招聘</title><section><h2>项目经历</h2><p>作品甲</p><button type="button">编辑</button></section>'}));
  await website.goto(profileView);
  await website.bringToFront();
  await panel.getByText('用户中心 | 社会招聘',{exact:true}).waitFor({timeout:5000});
  await website.evaluate(()=>{window.clicked=0;document.addEventListener('click',()=>window.clicked++);});
  await runPanel('检查本页','检查结果');
  await panel.getByText(/请先展开该部分的编辑框/).waitFor({timeout:3000});
  assert.equal(await website.evaluate(()=>window.clicked),0);
  console.log('Preview identifies display-only sections without clicking edit.');
  const pairedUrl='https://jobs.example.invalid/paired-months';
  const pairedHtml=await readFile(new URL('./fixtures/paired-months.html',import.meta.url),'utf8');
  const pairedProfile={personal:{},entries:[
    {id:'a',kind:'education',values:{school:'甲大学',level:'硕士研究生',startDate:'2024-09',endDate:'2027-06'}},
    {id:'b',kind:'education',values:{school:'乙大学',level:'本科',startDate:'2020-09',endDate:'2024-06'}},
    {id:'c',kind:'internship',values:{company:'样例科技',role:'研发实习生',description:'实习内容',startDate:'2025-06',endDate:'2025-09'}},
    ...['项目甲','项目乙','项目丙'].map((name,i)=>({id:'pair'+i,kind:'project',values:{name,startDate:'2026-0'+(i+1),endDate:'2026-0'+(i+1)}})),
  ]};
  await archive.evaluate(profile=>chrome.storage.local.set({resumeArchive:{revision:150,profile}}),pairedProfile);
  await website.route(pairedUrl,route=>route.fulfill({contentType:'text/html; charset=utf-8',body:pairedHtml}));
  await website.goto(pairedUrl);
  await website.bringToFront();
  await panel.getByText('校园招聘月份范围测试',{exact:true}).waitFor({timeout:5000});
  await runPanel('填写本页','填写结果');
  const counts=()=>website.evaluate(()=>window.counters);
  assert.deepEqual(await counts(),{added:1,submitted:0,levels:2,months:12,wrong:0});
  assert.deepEqual(await website.locator('.ud__select__selector span').allTextContents(),['硕士','本科']);
  assert.deepEqual(await rows('.throne-biz-date-range-picker-input input'),pairedProfile.entries.flatMap(e=>[e.values.startDate,e.values.endDate]));
  assert.deepEqual(await rows('#intern input,#intern textarea'),['样例科技','研发实习生','2025-06','2025-09','实习内容']);
  assert.equal(await website.locator('input[type=checkbox]').isChecked(),true);
  await runPanel('检查本页','检查结果');
  assert.equal((await getCounts())[1],'0');
  await runPanel('填写本页','填写结果');
  assert.deepEqual(await counts(),{added:1,submitted:0,levels:2,months:12,wrong:0});
  console.log('One fill: two virtual degrees, twelve months, one added internship and no duplicate or submit.');
  ready = true;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (!ready && shots && browser) await browser.pages()[0]?.screenshot({ path: join(shots, 'failed.png') }).catch(() => {});
  if (command && child?.exitCode === null) await Promise.race([command('Browser.close').catch(() => {}), delay(1500)]);
  await connection?.close().catch(() => {});
  child?.kill();
  await new Promise(resolve => sample.close(resolve));
  const resolvedRoot = await realpath(root).catch(() => undefined);
  if (resolvedRoot && dirname(resolvedRoot) === await realpath(tmpdir()) && /[\\/]resume-assistant-[\w-]+$/.test(resolvedRoot)) {
    await rm(resolvedRoot, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
  }
}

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
const [resume, html, auiForm] = await Promise.all([
  readFile(resumeFile, 'utf8'), readFile(new URL('../examples/试用网申表.html', import.meta.url)),
  readFile(new URL('./fixtures/aui-education.html', import.meta.url)),
]);
const combinedForm = '<!doctype html><meta charset="utf-8"><title>测试网申合并栏</title><form><label>论文与技能 <textarea id="combined"></textarea></label><label>补充说明 <textarea id="generic"></textarea></label></form>';
const skillRows = '<!doctype html><meta charset="utf-8"><title>测试网申技能行</title><form><section><h2>技能</h2>'
  + '<fieldset class="skill-item"><label>技能名称 <input id="skill-1" value="C++"></label><label>熟练程度 <input id="proficiency-1"></label></fieldset>'
  + '<fieldset class="skill-item"><label>技能名称 <input id="skill-2"></label><label>熟练程度 <input id="proficiency-2"></label></fieldset>'
  + '</section></form>';
const sample = createServer((request, response) => {
  const page = request.url === '/aui-education' ? auiForm : request.url === '/combined' ? combinedForm : request.url === '/skill-rows' ? skillRows : html;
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
  await cp(new URL('../dist/', import.meta.url), extension, { recursive: true });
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
  assert.equal(await panel.getByText('网站使用联动下拉，请逐级选择', { exact: true }).count(), 2);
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

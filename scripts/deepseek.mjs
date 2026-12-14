import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { extractionPrompt } from '../src/extraction-prompt.js';

const models = new Set(['deepseek-flash', 'deepseek-v4-pro']);

export function createRelay(apiKey, upstream = fetch) {
  const token = randomBytes(24).toString('hex');
  const server = createServer(async (request, response) => {
    const origin = request.headers.origin;
    const reply = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(body));
    };
    if (request.url !== '/extract' || typeof origin !== 'string' || !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) {
      reply(403, { error: '该本机端点只接受扩展请求。' });
      return;
    }
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Vary', 'Origin');
    if (request.method === 'OPTIONS') {
      response.setHeader('Access-Control-Allow-Methods', 'POST');
      response.setHeader('Access-Control-Allow-Headers', 'content-type, authorization');
      response.setHeader('Access-Control-Allow-Private-Network', 'true');
      response.writeHead(204).end();
      return;
    }
    const authorization = Buffer.from(request.headers.authorization || '');
    const expected = Buffer.from(`Bearer ${token}`);
    if (request.method !== 'POST' || authorization.length !== expected.length || !timingSafeEqual(authorization, expected)) {
      reply(401, { error: '连接码已失效或不正确。请复制当前服务的连接码。' });
      return;
    }
    let payload;
    try {
      let bytes = 0;
      const chunks = [];
      for await (const chunk of request) {
        bytes += chunk.length;
        if (bytes > 192 * 1024) {
          reply(413, { error: '文本过长，请选择相关段落后再解析。' });
          return;
        }
        chunks.push(chunk);
      }
      payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      reply(400, { error: '请求格式无效。' });
      return;
    }
    const { model, text, targetKind } = payload ?? {};
    if (!models.has(model) || typeof text !== 'string' || !text.trim() || (targetKind !== undefined && !['education', 'internship', 'project'].includes(targetKind))) {
      reply(400, { error: '请选择 DeepSeek 模型并提供简历文本。' });
      return;
    }
    try {
      const api = await upstream('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          model, thinking: { type: 'disabled' }, response_format: { type: 'json_object' },
          messages: [{ role: 'system', content: extractionPrompt(targetKind) }, { role: 'user', content: text }],
        }),
      });
      if (!api.ok) {
        const message = api.status === 401 ? 'DeepSeek API 密钥认证失败。'
          : api.status === 402 ? 'DeepSeek 账户余额不足。'
          : api.status === 429 ? 'DeepSeek 请求过于频繁，请稍后再试。'
          : `DeepSeek 服务返回 HTTP ${api.status}。`;
        reply(502, { error: message });
        return;
      }
      const result = await api.json();
      const answer = result.choices?.[0];
      if (answer?.finish_reason !== 'stop' || !answer.message?.content?.trim()) {
        reply(502, { error: 'DeepSeek 返回的草稿不完整，可以继续使用本地解析。' });
        return;
      }
      const draft = JSON.parse(answer.message.content);
      if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('invalid draft');
      reply(200, { draft });
    } catch {
      if (!response.headersSent) reply(502, { error: '无法取得 DeepSeek 草稿。请检查网络，或继续使用本地解析。' });
    }
  });
  return { server, token };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
  if (!apiKey) {
    console.error('当前进程未设置 DEEPSEEK_API_KEY。请在包含此变量的终端启动服务。');
    process.exitCode = 1;
  } else {
    const { server, token } = createRelay(apiKey);
    server.listen(0, '127.0.0.1', () => {
      console.log('DeepSeek 接入服务已启动。将下面的连接码粘贴到扩展档案页。');
      console.log(`http://127.0.0.1:${server.address().port}/extract#${token}`);
      console.log('保持此窗口打开。重启服务后需重新复制连接码。');
    });
  }
}

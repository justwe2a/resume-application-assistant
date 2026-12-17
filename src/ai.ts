import { extractionPrompt } from './extraction-prompt.js';
import { asObject, type Kind } from './profile.ts';
import { redactForModel } from './import.ts';

export const providers = {
  deepseek: { name: 'DeepSeek', variable: 'DEEPSEEK_API_KEY' },
  openai: { name: 'OpenAI', variable: 'OPENAI_API_KEY' },
  qwen: { name: '通义千问（北京）', variable: 'DASHSCOPE_API_KEY' },
  compatible: { name: '其他 OpenAI 兼容服务', variable: 'RESUME_AI_API_KEY' },
} as const;
export type Provider = keyof typeof providers;
export type Preferences = { provider: Provider; models: Partial<Record<Provider, string>> };
export type Preview = { provider: Provider; model: string; destination: string; text: string };
export const aiStorageKey = 'resumeAiPreferences';
export const deepseekModels = ['deepseek-flash', 'deepseek-v4-pro'];
export const initialPreferences: Preferences = { provider: 'deepseek', models: { deepseek: 'deepseek-flash' } };

export function validModel(provider: Provider, model: string) {
  if (provider === 'deepseek') return deepseekModels.includes(model);
  return !!model && !/^sk-/i.test(model) && !/[\s?#@\\]/.test(model) && !model.includes('://');
}

export function readPreferences(value: unknown): Preferences {
  const raw = asObject(value);
  const saved = asObject(raw.models);
  const models = { ...initialPreferences.models };
  for (const provider of Object.keys(providers) as Provider[]) {
    const model = saved[provider];
    if (typeof model === 'string' && validModel(provider, model)) models[provider] = model;
  }
  const provider = raw.provider as Provider;
  return { provider: Object.hasOwn(providers, provider) && models[provider] ? provider : 'deepseek', models };
}

async function nativeRequest(message: { type: 'check'; provider: Provider } | (Preview & { type: 'extract'; system: string })) {
  let reply: Record<string, unknown>;
  try {
    reply = asObject(await chrome.runtime.sendNativeMessage('cn.resume_assistant.ai', message));
  } catch {
    throw new Error('未连接到本机 AI 助手。请运行安装包中的 ResumeAI.exe 绑定当前扩展，再重新检测。');
  }
  if (typeof reply.error === 'string') throw new Error(reply.error);
  return reply;
}

export async function checkProvider(provider: Provider) {
  const reply = await nativeRequest({ type: 'check', provider });
  if (typeof reply.destination !== 'string' || !reply.destination.startsWith('https://')) {
    throw new Error('无法确认发送地址，请检查本机 AI 助手版本。');
  }
  return reply.destination;
}

export async function preparePreview(preferences: Preferences, text: string): Promise<Preview> {
  const { provider, models } = preferences;
  const model = models[provider];
  if (!model || !validModel(provider, model)) throw new Error('请在「AI 设置」中选择模型。');
  const destination = await checkProvider(provider);
  return { provider, model, destination, text: redactForModel(text) };
}

export async function requestDraft(preview: Preview, targetKind?: Kind): Promise<unknown> {
  const reply = await nativeRequest({
    ...preview, type: 'extract', text: redactForModel(preview.text), system: extractionPrompt(targetKind),
  });
  if (typeof reply.content === 'string') {
    const content = reply.content.trim().replace(/^~~~(?:json)?\s*([\s\S]*?)\s*~~~$/i, '$1');
    const fenced = content.match(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i);
    try {
      const draft = asObject(JSON.parse(fenced?.[1] ?? content));
      const keys = targetKind ? ['values'] : ['personal', 'education', 'internships', 'projects', 'publications', 'languages', 'competitions', 'scholarships', 'certificates', 'patents', 'conferences', 'campuses'];
      if (keys.some(key => Object.hasOwn(draft, key))) return draft;
    } catch {
      // Report a format error without echoing any resume text from the provider.
    }
  }
  throw new Error('模型没有返回有效的简历草稿。可以换个模型重试，或返回使用本地解析。');
}

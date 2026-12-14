import type { Archive, Profile } from './profile.ts';
import type { SupplementSelection } from './supplements.ts';

export type ItemStatus = 'filled' | 'existing' | 'pending';
export type FillItem = { id: string; label: string; required: boolean; status: ItemStatus; detail: string };
export type FillReport = { tabId: number; documentId: string; scanId: string; items: FillItem[]; skippedFrames: number; elapsed: number; remainingSupplements: string[] };
export type Request = { type: 'archive' } | { type: 'save'; revision: number; profile: Profile }
  | { type: 'repair' | 'undoRepair'; revision: number }
  | { type: 'fill'; tabId: number; selection?: SupplementSelection } | { type: 'locate'; tabId: number; documentId: string; scanId: string; id: string };

export async function send<T extends Archive | FillReport | boolean>(message: Request): Promise<T> {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok) throw new Error(result?.error || '扩展请求失败，请重试。');
  return result.value as T;
}

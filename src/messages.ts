import type { Archive, Kind, Profile } from './profile.ts';
import type { SupplementSelection } from './supplements.ts';

export type ItemStatus = 'filled' | 'existing' | 'pending' | 'ready';
export type EditTarget = { kind: Kind | 'personal'; key?: string; entryId?: string; host?: string; label?: string };
export type Comparison = { web: string; archive: string; source: string; target?: string };
export type FillItem = { id: string; label: string; required: boolean; status: ItemStatus; detail: string; edit?: EditTarget; preview?: string; reviewDate?: boolean; rankNote?: string; unmatchedProject?: { id:string; label:string; title:string }; comparison?: Comparison };
export type WriteResults = Record<string, true | string | { rankNote: string }>;
type ScanRef = { tabId: number; documentId: string; scanId: string; archiveRevision: number };
export type Addition = { kind: Kind; entryId: string; title: string; count: number; combinedAwards?:boolean };
export type AddTarget = Pick<ScanRef, 'documentId' | 'archiveRevision'> & Pick<Addition, 'entryId' | 'kind'>;
export type FillReport = ScanRef & { preview: boolean; items: FillItem[]; skippedFrames: number; elapsed: number; remainingSupplements: string[]; remainingAwards: string[]; additions: Addition[]; notice?: string };
export type FieldRequest = ScanRef & { id: string; label: string; selection?: SupplementSelection; firstDay: boolean }
  & ({ type: 'replace'; comparison: Comparison } | { type: 'fillOne'; preview?: string; edit?: EditTarget });
export type Request = { type: 'archive' } | { type: 'save'; revision: number; profile: Profile }
  | FieldRequest
  | { type: 'repair' | 'undoRepair'; revision: number }
  | { type: 'fill'; preview?: boolean | 'menus'; firstDay?: boolean; tabId: number; selection?: SupplementSelection; addOnly?: AddTarget; existingRowsOnly?:boolean } | { type: 'locate'; tabId: number; documentId: string; scanId: string; id: string };

export async function send<T extends Archive | FillReport | boolean>(message: Request): Promise<T> {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok) throw new Error(result?.error || '扩展请求失败，请重试。');
  return result.value as T;
}

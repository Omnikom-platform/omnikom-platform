// The tabs of the client page (STAFF-SCREENS-BOARD-LAYOUT): Data (the client page), Parts and Run, the two old screens kept as they are. DP-1.7-27.
import { t } from '../../plan';

export type TabId = 'data' | 'parts' | 'run';
export interface ClientTab { id: TabId; label: string; to: '/staff/client/$ws' | '/staff/parts/$ws' | '/staff/run/$ws'; params: { ws: string } }

export function clientTabs(ws: string): ClientTab[] {
  return [
    { id: 'data', label: t('DP-1.7-27', 'Data'), to: '/staff/client/$ws', params: { ws } },
    { id: 'parts', label: t('DP-1.7-27', 'Parts'), to: '/staff/parts/$ws', params: { ws } },
    { id: 'run', label: t('DP-1.7-27', 'Run'), to: '/staff/run/$ws', params: { ws } },
  ];
}

export function activeTab(pathname: string): TabId | null {
  const m = /^\/staff\/(client|parts|run)\/[^/]+/.exec(pathname);
  if (!m) return null;
  return m[1] === 'client' ? 'data' : (m[1] as 'parts' | 'run');
}

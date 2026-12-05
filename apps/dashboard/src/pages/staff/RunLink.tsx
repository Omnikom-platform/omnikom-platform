import { Link } from '@tanstack/react-router';
import { t } from '../../plan';

/** The one link to the run screen of a client (/staff/run/$ws): every screen that offers the run passes the ws of the client it is about (DP-1.7-14). */
export function RunLink({ ws, className }: { ws: string; className?: string }) {
  return <Link to="/staff/run/$ws" params={{ ws }} className={className} data-plan="DP-1.7-14">{t('DP-1.7-14', 'Go to the run')}</Link>;
}

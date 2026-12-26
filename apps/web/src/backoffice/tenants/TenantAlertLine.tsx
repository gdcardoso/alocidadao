import { Info, TriangleAlert } from 'lucide-react';
import type { TenantAlert } from './tenant-alert';
import styles from './TenantAlertLine.module.css';

/** Um alerta da prefeitura: ícone pelo tom e o texto. O mesmo na lista e na Visão geral (A287). */
export function TenantAlertLine({ alert, className }: { alert: TenantAlert; className?: string }) {
  const Icon = alert.tone === 'warning' ? TriangleAlert : Info;
  return (
    <span className={[styles.alert, styles[alert.tone], className].filter(Boolean).join(' ')}>
      <Icon size={14} aria-hidden />
      {alert.text}
    </span>
  );
}

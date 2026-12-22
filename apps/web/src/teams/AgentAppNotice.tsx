import { Copy, Download, Smartphone } from 'lucide-react';
import { useId, useState } from 'react';
import { useAgentApp, useCopyAgentAppLink } from '../agent-app';
import { Button } from '../ui/Button';
import styles from './Teams.module.css';

/**
 * Aviso da página Equipes e agentes: o trabalho de campo é feito no app do agente. O gestor baixa
 * o app ou copia o link para mandar ao agente (pelo WhatsApp, por exemplo).
 */
export function AgentAppNotice() {
  const titleId = useId();
  const app = useAgentApp();
  const copyLink = useCopyAgentAppLink();
  const [copyFailed, setCopyFailed] = useState(false);
  const url = app?.androidUrl ?? null;

  return (
    <section className={styles.appNotice} aria-labelledby={titleId}>
      <Smartphone size={20} aria-hidden="true" className={styles.appNoticeIcon} />
      <div className={styles.appNoticeText}>
        <p id={titleId} className={styles.appNoticeTitle}>
          Os agentes trabalham pelo app Alô Cidadão, no celular Android
        </p>
        <p className={styles.hint}>
          No app, cada agente vê as atividades das equipes dele, registra o atendimento com foto e
          conclui. Ele entra com o número de celular cadastrado aqui. Ainda não há versão para
          iPhone.
        </p>
        {copyFailed && url ? (
          <p className={styles.hint} role="alert">
            Não foi possível copiar. Copie o link: <span className={styles.appLink}>{url}</span>
          </p>
        ) : null}
      </div>
      {url ? (
        <div className={styles.appNoticeActions}>
          <a
            className={styles.appDownload}
            href={url}
            {...(app?.androidIsApk ? { download: true } : { target: '_blank', rel: 'noreferrer' })}
          >
            <Download size={16} aria-hidden="true" />
            Baixar o app (Android)
          </a>
          <Button
            variant="secondary"
            size="sm"
            icon={<Copy size={16} aria-hidden="true" />}
            onClick={async () => setCopyFailed(!(await copyLink(url)))}
          >
            Copiar link
          </Button>
        </div>
      ) : null}
    </section>
  );
}

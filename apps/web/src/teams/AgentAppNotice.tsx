import { Copy, Download, Smartphone, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useAgentApp, useCopyAgentAppLink } from '../agent-app';
import { Button } from '../ui/Button';
import styles from './Teams.module.css';

/**
 * Aviso da página Equipes e agentes: o trabalho de campo é feito no app do agente. O gestor baixa
 * o app ou copia o link para mandar ao agente (pelo WhatsApp, por exemplo).
 */
/** Aviso fechado neste navegador: fica só a linha curta com o link do app. */
export const AGENT_APP_NOTICE_KEY = 'ac_panel_agent_app_notice_closed';

function readClosed(): boolean {
  try {
    return localStorage.getItem(AGENT_APP_NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

export function AgentAppNotice() {
  const titleId = useId();
  const app = useAgentApp();
  const copyLink = useCopyAgentAppLink();
  const [copyFailed, setCopyFailed] = useState(false);
  // A caixa explica uma vez; depois de fechada, o link continua à mão numa linha só.
  const [closed, setClosed] = useState(readClosed);
  const url = app?.androidUrl ?? null;

  function close() {
    setClosed(true);
    try {
      localStorage.setItem(AGENT_APP_NOTICE_KEY, '1');
    } catch {
      // Sem armazenamento, fecha só nesta visita.
    }
  }

  // Fechado e sem link para oferecer, a linha curta não teria o que fazer: sai de vez.
  if (closed && !url) return null;

  return (
    <section
      className={`${styles.appNotice} ${closed ? styles.appNoticeCompact : ''}`}
      aria-labelledby={titleId}
    >
      <Smartphone size={20} aria-hidden="true" className={styles.appNoticeIcon} />
      <div className={styles.appNoticeText}>
        <p id={titleId} className={styles.appNoticeTitle}>
          {closed
            ? 'App dos agentes (Android)'
            : 'Os agentes trabalham pelo app Alô Cidadão, no celular Android'}
        </p>
        {closed ? null : (
          <p className={styles.hint}>
            No app, cada agente vê as atividades das suas equipes, registra o atendimento com foto e
            conclui. A entrada é com o número de celular cadastrado aqui. Ainda não há versão para
            iPhone.
          </p>
        )}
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
      {closed ? null : (
        <button
          type="button"
          className={styles.appNoticeClose}
          aria-label="Fechar o aviso do app"
          onClick={close}
        >
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

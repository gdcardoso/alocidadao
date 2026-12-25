import { ApiError } from '@alocidadao/api-client';
import {
  IMPEDIMENT_REASON_LABELS,
  WORK_ORDER_STATUS_LABELS,
  type AgentFieldAction,
  type FieldReportView,
  type OccurrenceDetail,
} from '@alocidadao/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import { formatDateTime } from '../format/date';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { actionFailedMessage } from '../work/action-errors';
import { CardMeta } from '../ui/CardMeta';
import { AdjustedTime } from '../ui/OfflineSeal';
import styles from './FieldReports.module.css';
import { occurrenceKey } from './use-occurrence-actions';
import wfStyles from './WorkflowSection.module.css';

const ACTION_LABELS: Record<AgentFieldAction, string> = {
  start: 'Iniciou a atividade',
  complete: 'Concluiu a atividade',
  report_impediment: 'Relatou impedimento',
};

/**
 * 404: o registro saiu do alcance (em geral, a ocorrência passou para outra secretaria). Já
 * dispensado por outra pessoa não chega aqui: a API responde 200, e a dispensa vale.
 */
const OUT_OF_REACH_MESSAGE =
  'Este registro não está mais ao seu alcance. A ocorrência foi atualizada.';

function Report({
  report,
  titleRef,
  dismissing,
  busy,
  onDismiss,
}: {
  report: FieldReportView;
  titleRef: (element: HTMLHeadingElement | null) => void;
  /** Este registro está sendo dispensado. */
  dismissing: boolean;
  /** Algum registro está sendo dispensado: os botões esperam. */
  busy: boolean;
  onDismiss: () => void;
}) {
  const titleId = useId();
  const reason = report.impedimentReason ? IMPEDIMENT_REASON_LABELS[report.impedimentReason] : null;
  return (
    <article className={styles.report} aria-labelledby={titleId}>
      {/* Título só com a ação; quem fez vem na linha de apoio (antes o h4 quebrava em duas). */}
      <div className={styles.reportHead}>
        <h4 id={titleId} ref={titleRef} tabIndex={-1} className={styles.reportTitle}>
          {ACTION_LABELS[report.action]}
        </h4>
        <span className={styles.reportWho}>
          <CardMeta items={[report.agentName, report.teamName]} />
        </span>
      </div>
      {/* Fatos numa grade de rótulos curtos: rótulo à esquerda, valor à direita, em toda linha. */}
      <dl className={styles.facts}>
        <dt>No campo</dt>
        <dd>
          {formatDateTime(new Date(report.occurredAt))}
          {report.fieldTimeAdjusted ? <AdjustedTime /> : null}
        </dd>
        <dt>Chegou</dt>
        <dd>{formatDateTime(new Date(report.receivedAt))}</dd>
        <dt>Atividade estava</dt>
        <dd>{WORK_ORDER_STATUS_LABELS[report.workOrderStatus]}</dd>
      </dl>
      {reason ? <p className={styles.text}>Motivo: {reason}</p> : null}
      {report.note ? <p className={styles.text}>{report.note}</p> : null}
      {report.photos.length > 0 ? (
        <ul className={styles.photos} aria-label="Fotos do registro">
          {report.photos.map((photo, index) => (
            <li key={photo.id}>
              <a href={photo.url} target="_blank" rel="noreferrer" className={styles.photoLink}>
                <img
                  className={styles.photo}
                  src={photo.url}
                  alt={`Foto ${index + 1} do registro, abre em nova aba`}
                />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <div>
        <Button
          variant="secondary"
          size="sm"
          // aria-disabled, e não disabled: o botão desabilitado perderia o foco do teclado.
          aria-disabled={busy || undefined}
          aria-label={`Dispensar registro: ${ACTION_LABELS[report.action]} por ${report.agentName}`}
          onClick={onDismiss}
        >
          {dismissing ? 'Dispensando…' : 'Dispensar'}
        </Button>
      </div>
    </article>
  );
}

/**
 * Registros de campo que chegaram depois de uma mudança na atividade (#22): o trabalho do agente
 * (fotos, observação, hora) que não mudou o status. O gestor vê e dispensa; ao dispensar, o foco
 * vai ao próximo registro ou, sem mais nenhum, ao título do bloco.
 */
export function FieldReports({
  occurrenceId,
  reports,
}: {
  occurrenceId: string;
  reports: FieldReportView[];
}) {
  const { session } = useSession();
  const { tenantId } = usePanel();
  const queryClient = useQueryClient();
  const toast = useToast();
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titles = useRef(new Map<string, HTMLHeadingElement>());
  // Depois de dispensar: o id do registro que recebe o foco, ou null para o título. Ref, e não
  // estado: o foco vai na renderização seguinte, quando a lista já não tem o dispensado.
  const focusNext = useRef<{ id: string | null } | null>(null);
  // O bloco fica na tela depois do último dispensado, para o foco ter onde ir.
  const [dismissedAll, setDismissedAll] = useState(false);

  const mutation = useMutation({
    mutationFn: (id: string) => session.withAuth(() => api.panelDismissFieldReport(tenantId, id)),
  });

  // A cada renderização: barato (só lê o ref) e pega a lista já sem o dispensado.
  useEffect(() => {
    const pending = focusNext.current;
    if (!pending) return;
    focusNext.current = null;
    const target = pending.id ? titles.current.get(pending.id) : null;
    (target ?? headingRef.current)?.focus();
  });

  if (reports.length === 0 && !dismissedAll) return null;

  async function dismiss(index: number) {
    // Um envio por vez: o próximo do foco é calculado sobre a lista atual.
    if (mutation.isPending) return;
    const report = reports[index]!;
    const next = reports[index + 1] ?? reports[index - 1] ?? null;
    // O registro sai da tela: o foco vai ao próximo ou, sem mais nenhum, ao título do bloco.
    const leave = () => {
      focusNext.current = { id: next?.id ?? null };
      if (!next) setDismissedAll(true);
    };
    try {
      await mutation.mutateAsync(report.id);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        toast.show(OUT_OF_REACH_MESSAGE);
        leave();
        await queryClient.invalidateQueries({ queryKey: occurrenceKey(occurrenceId) });
        return;
      }
      // O botão não foi desabilitado (aria-disabled): o foco continua nele para tentar de novo.
      toast.show(actionFailedMessage('O registro não foi dispensado.', error));
      return;
    }
    leave();
    // Some na hora; a releitura confirma.
    queryClient.setQueryData<OccurrenceDetail>(occurrenceKey(occurrenceId), (detail) =>
      detail
        ? { ...detail, fieldReports: detail.fieldReports.filter((item) => item.id !== report.id) }
        : detail,
    );
    void queryClient.invalidateQueries({ queryKey: occurrenceKey(occurrenceId) });
  }

  return (
    <section className={wfStyles.box} aria-labelledby={headingId}>
      <div>
        <div className={wfStyles.wfName}>Atividade mudou</div>
        <h3 id={headingId} ref={headingRef} tabIndex={-1} className={wfStyles.stepTitle}>
          Registro de campo depois de uma mudança
        </h3>
      </div>
      {reports.length === 0 ? (
        <p className={styles.text}>Todos os registros foram dispensados.</p>
      ) : (
        <>
          <p className={styles.hint}>
            O agente enviou isto quando a atividade já tinha mudado. O status não mudou.
          </p>
          {reports.map((report, index) => (
            <Report
              key={report.id}
              report={report}
              titleRef={(element) => {
                if (element) titles.current.set(report.id, element);
                else titles.current.delete(report.id);
              }}
              dismissing={mutation.isPending && mutation.variables === report.id}
              busy={mutation.isPending}
              onDismiss={() => void dismiss(index)}
            />
          ))}
        </>
      )}
    </section>
  );
}

import { ApiError } from '@alocidadao/api-client';
import { IMPEDIMENT_REASON_LABELS, type ImpedimentDetail } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { Check, CircleX, Users } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatDayMonth } from '../format/date';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { REASON_ICONS } from '../ui/reason-icons';
import { useWorkOrderDecision } from '../work/use-work-order-decision';
import { CitizenReports } from '../work/CitizenReports';
import { WorkOrderHeader } from '../work/WorkOrderHeader';
import { impedimentKey, impedimentQueueKey } from './impediment-keys';
import { rejectEffect, rejectHelp } from '../occurrence/reject-help';
import { assignEffect, rescheduleEffect, transitionEffect } from '../occurrence/effect-text';
import { LoadError } from '../ui/LoadError';
import styles from './ImpedimentDetail.module.css';
import { isNextStep } from './next-step-missing';
import { NextStepOptions, type NextStep, type NextStepPreview } from './NextStepOptions';
import { focusAndFlash } from '../ui/focus-and-flash';
import { withTeam } from '../format/team';
import { MissingLink } from '../ui/MissingNote';
import effectStyles from '../ui/Effect.module.css';

/**
 * Rótulo do botão pelo passo escolhido: a pessoa lê o que vai acontecer antes de clicar. Com a
 * opção marcada e ainda incompleta, o nome do passo (sem equipe nem data).
 */
function stepLabel(step: NextStep | null, preview: NextStepPreview | null): string {
  if (!step) {
    switch (preview?.kind) {
      case undefined:
        return 'Confirmar próximo passo';
      case 'reassign':
        return 'Reatribuir';
      case 'reschedule':
        return 'Reagendar';
      case 'reject':
        return 'Recusar ocorrência';
      case 'transition':
        return preview.label;
    }
  }
  switch (step.kind) {
    case 'reassign':
      // Equipe sem agente ativo: o nome dela e o aviso estão logo acima, na opção; o botão diz
      // só que é "mesmo assim", igual ao diálogo (com o nome, o rótulo não cabia no celular).
      return step.idle ? 'Reatribuir mesmo assim' : `Reatribuir ${withTeam(step.teamName, 'a')}`;
    case 'reschedule':
      return `Reagendar para ${formatDayMonth(new Date(`${step.dueDate}T12:00:00-03:00`))}`;
    case 'reject':
      return 'Recusar ocorrência';
    case 'transition':
      return step.label;
  }
}

/**
 * O efeito da opção marcada, no rodapé, nas palavras dos diálogos da gaveta: quem fica com a
 * atividade e o que os cidadãos veem. Aparece ao marcar, antes de preencher: a pessoa sabe o peso
 * antes de escrever.
 */
function stepEffect(
  step: NextStepPreview | null,
  teamId: string,
  teamName: string,
  count: number,
): string | null {
  if (!step) return null;
  switch (step.kind) {
    case 'reassign':
      // Sem equipe para escolher, o rodapé diz por quê (como o diálogo); senão, a mesma frase
      // do Reatribuir da gaveta (equipe sem agente pelo nome).
      if (step.unavailable) return step.unavailable;
      return assignEffect({
        fromTeam: teamName,
        team: step.teamName ? { name: step.teamName, idle: step.idle } : null,
        count,
      });
    case 'reschedule':
      return rescheduleEffect(teamName);
    case 'transition':
      // A mesma frase da gaveta: impedida saindo do campo, a atividade é cancelada.
      return transitionEffect({
        activeWorkOrder: { status: 'impeded', teamId, teamName },
        to: {
          stepType: step.toStepType,
          stepName: step.toStepName,
          departmentName: step.toDepartmentName,
          publicStatus: step.toPublicStatus,
        },
        currentPublicStatus: 'in_progress',
        count,
        citizensRead: step.citizensRead,
      });
    case 'reject':
      return rejectEffect(teamName, count);
  }
}

/**
 * Leva ao que falta no próximo passo: sem opção marcada, à primeira opção; com uma marcada, ao
 * primeiro grupo de equipes sem escolha ou ao primeiro campo vazio dela. Empilhado (celular,
 * tablet), isso fica abaixo da dobra, longe do aviso no rodapé.
 */
function focusMissing(root: HTMLElement | null) {
  if (!root) return;
  const checked = root.querySelector<HTMLInputElement>('input[name="next-step"]:checked');
  const option = checked?.closest('label')?.parentElement;
  let target: HTMLElement | null | undefined = null;
  if (!option) {
    target = root.querySelector<HTMLInputElement>('input[name="next-step"]');
  } else {
    const group = [...option.querySelectorAll<HTMLElement>('[role="radiogroup"]')].find(
      (g) => !g.querySelector('input:checked'),
    );
    target =
      group?.querySelector<HTMLInputElement>('input[type="radio"]') ??
      [...option.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input')].find(
        (field) => field.type !== 'radio' && field.type !== 'checkbox' && field.value.trim() === '',
      ) ??
      checked;
  }
  if (!target) return;
  // Rádio: o halo vai no cartão da opção (o rádio sozinho é pequeno demais para se notar).
  const highlight =
    target instanceof HTMLInputElement && target.type === 'radio'
      ? (target.closest('label')?.parentElement ?? target)
      : target;
  focusAndFlash(target, highlight);
}

/** Detalhe da W4: relato do agente, próximo passo e confirmação. */
export function ImpedimentDetailView({ workOrderId }: { workOrderId: string }) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const query = useQuery({
    queryKey: impedimentKey(tenantId, workOrderId),
    queryFn: () => session.withAuth(() => api.panelImpediment(tenantId, workOrderId)),
    // Sai do cache ao fechar: um item que volta à fila não abre com dados antigos.
    gcTime: 0,
  });
  if (query.error) {
    return (
      <div className={styles.state}>
        <LoadError
          message={
            query.error instanceof ApiError ? UNEXPECTED_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE
          }
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }
  if (!query.data) return null;
  return <ImpedimentForm impediment={query.data} />;
}

function ImpedimentForm({ impediment }: { impediment: ImpedimentDetail }) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const [step, setStep] = useState<NextStep | null>(null);
  const [preview, setPreview] = useState<NextStepPreview | null>(null);
  const [missing, setMissing] = useState<string | null>('Escolha o próximo passo.');
  const missingId = useId();
  const effectId = useId();
  const nextStepRef = useRef<HTMLDivElement>(null);
  // Recusar chega ao cidadão e não tem volta: passa por uma confirmação com o motivo.
  const [confirmingReject, setConfirmingReject] = useState(false);
  const { pending, decide } = useWorkOrderDecision({
    tenantId,
    queueKey: impedimentQueueKey(tenantId),
  });
  const reason = impediment.reason ?? 'other';
  const ReasonIcon = REASON_ICONS[reason];

  function confirm() {
    if (!step) return;
    const { workOrderId, occurrenceId } = impediment;
    switch (step.kind) {
      case 'reassign':
        void decide(
          () =>
            session.withAuth(() =>
              api.panelReassign(tenantId, workOrderId, {
                teamId: step.teamId,
                dueDate: step.dueDate,
                instructions: step.instructions,
                expectedStatus: 'impeded',
              }),
            ),
          `Reatribuída ${withTeam(step.teamName, 'a')}.`,
          'A atividade não foi reatribuída.',
        );
        break;
      case 'reschedule':
        void decide(
          () =>
            session.withAuth(() =>
              api.panelReschedule(tenantId, workOrderId, {
                dueDate: step.dueDate,
                expectedStatus: 'impeded',
              }),
            ),
          `Reagendada para ${formatDayMonth(new Date(`${step.dueDate}T12:00:00-03:00`))}.`,
          'A atividade não foi reagendada.',
        );
        break;
      case 'reject':
        setConfirmingReject(true);
        break;
      case 'transition':
        // Outra transição do fluxo (ex.: "Devolver para triagem"), com o que ela exigir.
        void decide(
          () =>
            session.withAuth(() =>
              api.panelExecuteWorkflowTransition(tenantId, occurrenceId, {
                transition: step.transition,
                ...step.body,
              }),
            ),
          `Próximo passo confirmado: ${step.label}.`,
          `"${step.label}" não foi feito.`,
        );
        break;
    }
  }

  function reject() {
    if (step?.kind !== 'reject') return;
    const citizenReason = step.reason;
    void decide(
      () =>
        session.withAuth(() =>
          api.panelReject(tenantId, impediment.occurrenceId, { reason: citizenReason }),
        ),
      'Ocorrência recusada.',
      'A ocorrência não foi recusada.',
    ).then((done) => {
      if (done) setConfirmingReject(false);
    });
  }

  const count = impediment.activeRequestCount;
  const effect = stepEffect(preview, impediment.teamId, impediment.teamName, count);

  return (
    <>
      <WorkOrderHeader
        header={impediment}
        dateLabel="Registrado em"
        lastItem={
          <>
            <Users size={16} aria-hidden="true" />
            Quem relatou vê: Em atendimento
          </>
        }
      />
      <div className={styles.body}>
        <div className={styles.column}>
          <div className={styles.titleRow}>
            <h3 className={styles.sectionTitle}>Relato do agente</h3>
            <span className={styles.hint}>interno · não é enviado</span>
          </div>
          <div className={styles.report}>
            <p className={styles.reason}>
              <ReasonIcon size={18} aria-hidden="true" />
              {IMPEDIMENT_REASON_LABELS[reason]}
            </p>
            <p className={styles.note}>{impediment.note || 'O agente não escreveu detalhes.'}</p>
            {impediment.photoUrl ? (
              <img src={impediment.photoUrl} alt="Foto do agente" className={styles.photo} />
            ) : null}
          </div>
          {/* Recusar chega aos cidadãos: quem decide vê o que eles relataram. */}
          <CitizenReports reports={impediment.citizenReports} hint="para decidir" />
        </div>
        <div ref={nextStepRef} className={styles.column}>
          <div className={styles.titleRow}>
            <h3 className={styles.sectionTitle}>Próximo passo</h3>
            <span className={styles.hint}>obrigatório</span>
          </div>
          <NextStepOptions
            impediment={impediment}
            missingId={missingId}
            onChange={(next, stillMissing, marked) => {
              setStep(next);
              setMissing(stillMissing);
              setPreview(marked);
            }}
          />
        </div>
      </div>
      <footer className={styles.footer}>
        {/* Sem opção marcada, o rodapé diz o que falta e leva até as opções. Com uma marcada, o que
            falta vai sob os campos dela e o rodapé diz o efeito. */}
        {/* Uma linha só, sempre presente: anuncia a troca (leitor de tela) entre o que falta e o
            efeito da opção marcada. */}
        <p
          id={effectId}
          className={`${effectStyles.effect} ${styles.footerHint}`}
          aria-live="polite"
        >
          {!preview && missing ? (
            // Leva até o que falta: empilhado (celular, tablet), fica abaixo da dobra.
            <MissingLink
              text={missing}
              quiet={isNextStep(missing)}
              onClick={() => focusMissing(nextStepRef.current)}
            />
          ) : (
            effect
          )}
        </p>
        {/* O botão diz o que vai acontecer; recusar fica em vermelho. */}
        <Button
          variant={preview?.kind === 'reject' ? 'danger' : 'primary'}
          icon={
            preview?.kind === 'reject' ? (
              <CircleX size={16} aria-hidden="true" />
            ) : (
              <Check size={16} aria-hidden="true" />
            )
          }
          disabled={!step || pending}
          aria-describedby={
            preview?.kind === 'reassign' && preview.unavailable
              ? `${effectId} ${missingId}-reason`
              : preview && missing
                ? missingId
                : undefined
          }
          onClick={confirm}
        >
          {stepLabel(step, preview)}
        </Button>
      </footer>
      {confirmingReject && step?.kind === 'reject' ? (
        <ConfirmDialog
          // O mesmo título e as mesmas frases do diálogo de recusa da gaveta e da Revisão.
          title="Recusar ocorrência"
          text={`${rejectHelp(count)} ${rejectEffect(impediment.teamName, count)}`}
          confirmLabel="Recusar e avisar"
          tone="danger"
          pending={pending}
          onConfirm={reject}
          onClose={() => setConfirmingReject(false)}
        >
          <blockquote className={styles.preview}>{step.reason}</blockquote>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

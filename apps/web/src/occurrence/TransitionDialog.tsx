import {
  TRANSITION_COMMENT_MAX,
  TRANSITION_REASON_MAX,
  TRANSITION_REASON_MIN,
  type AvailableWorkflowTransition,
  type OccurrenceDetail,
  type WorkflowTransitionBody,
} from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api } from '../api';
import { addDays, suggestedDueHelp, todayInSaoPaulo } from '../format/due-date';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import fields from '../ui/Field.module.css';
import { useNow } from '../format/use-now';
import { DueDateField } from './DueDateField';
import styles from './PointPanel.module.css';
import { defaultTeamId } from './team-meta';
import { CopyInstructionsButton } from './CopyInstructionsButton';
import { TeamOptions } from './TeamOptions';
import {
  LOADING_TEAMS,
  MISSING_DUE,
  MISSING_TEAM,
  activityContinues,
  publicStatusOf,
  transitionEffect,
} from './effect-text';

export interface TransitionDialogProps {
  detail: OccurrenceDetail;
  transition: AvailableWorkflowTransition;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (body: WorkflowTransitionBody) => void;
}

function reportsLabel(count: number): string {
  return count === 1 ? '1 relato' : `${count} relatos`;
}

/**
 * Diálogo das transições do fluxo: pede só os campos que a transição exige, com as mesmas
 * peças do Atribuir (equipes em cartões, prazo combinado) e o rodapé dizendo o que falta.
 */
export function TransitionDialog({
  detail,
  transition,
  pending,
  onCancel,
  onConfirm,
}: TransitionDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const today = todayInSaoPaulo(useNow());
  const id = useId();
  const req = transition.requirements;
  const needsTeam = req.team || transition.toStepType === 'field';
  // Em campo, sem equipe só quando a atividade atual segue (ajuste ou reagendamento): fora
  // disso a ocorrência ficaria na etapa sem atividade.
  const continues = activityContinues(detail.activeWorkOrder, transition.toStepType);
  const teamRequired = req.team || (transition.toStepType === 'field' && !continues);
  const needsDueDate = req.dueDate || needsTeam;
  // Etapa do cidadão: o motor publica a mensagem (ou, sem ela, o comentário). Um campo só.
  const toCitizen = transition.toStepType === 'citizen';
  // O motor grava o motivo no lugar do comentário: com motivo, ele é o único texto.
  const showComment = !req.reason && !toCitizen;

  const [comment, setComment] = useState('');
  const [reason, setReason] = useState('');
  const [teamChoice, setTeamChoice] = useState<string | null>(null);
  // O padrão é o prazo configurado na etapa de destino; sem ele, o da categoria.
  const suggestedDue = addDays(
    today,
    Math.max(1, transition.toStepSlaDays ?? detail.category.defaultDeadlineDays),
  );
  const [dueDate, setDueDate] = useState(suggestedDue);
  const [instructions, setInstructions] = useState('');
  const [citizenText, setCitizenText] = useState('');

  const teamsQuery = useQuery({
    queryKey: ['occurrence-teams', tenantId, detail.id, transition.toDepartmentId],
    queryFn: () =>
      session.withAuth(() =>
        api.panelTeams(tenantId, detail.id, {
          departmentId: transition.toDepartmentId ?? undefined,
        }),
      ),
    enabled: needsTeam,
  });
  const teams = teamsQuery.data;
  // Quando a atividade atual segue, nada vem marcado: marcar uma equipe troca o ajuste (ou o
  // reagendamento) por uma atividade nova, e isso tem de ser escolha da pessoa.
  const teamId =
    teamChoice ?? (teams && !continues ? defaultTeamId(teams.items, teams.suggestedTeamId) : null);

  const trimmedReason = reason.trim();
  // O que falta, na ordem dos campos, e o campo que resolve; `null` quando dá para confirmar.
  let missing: string | null = null;
  let missingAt: 'team' | 'due' | 'reason' | 'citizen' | 'comment' | null = null;
  if (teamRequired && !teamId) {
    missing = teams ? MISSING_TEAM : LOADING_TEAMS;
    missingAt = teams ? 'team' : null;
  } else if (needsDueDate && (req.dueDate || dueDate !== '') && !(dueDate >= today)) {
    missing = MISSING_DUE;
    missingAt = 'due';
  } else if (req.reason && trimmedReason.length < TRANSITION_REASON_MIN) {
    missing =
      trimmedReason === ''
        ? 'Escreva o motivo.'
        : `Escreva pelo menos ${TRANSITION_REASON_MIN} caracteres no motivo.`;
    missingAt = 'reason';
  } else if (req.comment && toCitizen && !citizenText.trim()) {
    missing = 'Escreva a mensagem para quem relatou.';
    missingAt = 'citizen';
  } else if (req.comment && !toCitizen && !req.reason && !comment.trim()) {
    missing = 'Escreva o comentário.';
    missingAt = 'comment';
  }
  const missingId = `${id}-missing`;
  const missingFor = (field: typeof missingAt) => ({
    id: missingId,
    text: missingAt === field ? missing : null,
  });
  const canSubmit = !pending && missing === null;

  function submit() {
    const text = toCitizen ? citizenText.trim() : comment.trim();
    onConfirm({
      transition: transition.key,
      ...(text && (showComment || (toCitizen && req.comment)) ? { comment: text } : {}),
      ...(toCitizen && text ? { publicNote: text } : {}),
      ...(trimmedReason ? { reason: trimmedReason } : {}),
      ...(needsTeam && teamId ? { teamId } : {}),
      ...(needsDueDate && dueDate ? { dueDate } : {}),
      ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
    });
  }

  const subtitle = [detail.category.name, detail.address, reportsLabel(detail.requestCount)]
    .filter(Boolean)
    .join(' · ');
  const chosenTeam = teams?.items.find((team) => team.id === teamId);
  // O mesmo efeito dos Impedimentos: quem fica com a atividade e o que os cidadãos veem.
  const effect = transitionEffect({
    activeWorkOrder: detail.activeWorkOrder,
    to: {
      stepType: transition.toStepType,
      stepName: transition.toStepName,
      departmentName: transition.toDepartmentName,
      publicStatus: transition.toPublicStatus,
    },
    newTeam: needsTeam && chosenTeam ? { id: chosenTeam.id, name: chosenTeam.name } : null,
    currentPublicStatus: publicStatusOf(detail.status),
    count: detail.requestCount,
    citizensRead: transition.visibleToCitizen || toCitizen,
  });

  return (
    <Dialog
      title={transition.label}
      subtitle={subtitle}
      onClose={onCancel}
      dirty={[comment, reason, instructions, citizenText].some((text) => text.trim() !== '')}
      footer={
        <>
          {/* O efeito desde a abertura, anunciado a cada troca; o que falta fica sob o campo. */}
          <p className={styles.dialogEffect} aria-live="polite">
            {needsTeam && !teams ? LOADING_TEAMS : effect}
          </p>
          <DialogCancelButton disabled={pending} />
          <Button
            size="sm"
            disabled={!canSubmit}
            aria-describedby={missingAt ? missingId : undefined}
            onClick={submit}
          >
            {transition.label}
          </Button>
        </>
      }
    >
      {needsTeam ? (
        <TeamOptions
          data={teams}
          error={teamsQuery.error}
          teamId={teamId}
          onChange={setTeamChoice}
          singleOccurrence
          optional={!teamRequired}
          missing={missingFor('team')}
        />
      ) : null}

      {needsDueDate ? (
        <DueDateField
          // Com atividade, a transição substitui o prazo que já existe.
          label={detail.activeWorkOrder ? 'Novo prazo combinado' : 'Prazo combinado'}
          hint={req.dueDate ? 'obrigatório' : 'visível só para a prefeitura e a equipe'}
          help={suggestedDueHelp(dueDate === suggestedDue)}
          value={dueDate}
          onChange={setDueDate}
          missing={missingFor('due')}
        />
      ) : null}

      {needsTeam ? (
        <CopyInstructionsButton
          current={detail.activeWorkOrder?.managerInstructions}
          value={instructions}
          onCopy={setInstructions}
          fieldId={`${id}-instructions`}
        />
      ) : null}
      {needsTeam ? (
        <TextField
          id={`${id}-instructions`}
          label="Instruções para o agente"
          hint="opcional"
          help="Aparece no topo da atividade do agente. O cidadão não vê."
          rows={2}
          max={TRANSITION_COMMENT_MAX}
          value={instructions}
          onChange={setInstructions}
        />
      ) : null}

      {req.reason ? (
        <TextField
          id={`${id}-reason`}
          label={transition.visibleToCitizen ? 'Motivo para quem relatou' : 'Motivo'}
          hint="obrigatório"
          help={
            transition.visibleToCitizen
              ? 'Os cidadãos que relataram recebem este texto.'
              : 'Fica no histórico, só para a prefeitura.'
          }
          rows={3}
          max={TRANSITION_REASON_MAX}
          value={reason}
          onChange={setReason}
          missing={missingFor('reason')}
        />
      ) : null}

      {toCitizen ? (
        <TextField
          id={`${id}-citizen`}
          label="Mensagem para quem relatou"
          hint={req.comment ? 'obrigatório' : 'opcional'}
          help="Os cidadãos que relataram recebem este texto com a conclusão do atendimento."
          rows={3}
          max={TRANSITION_COMMENT_MAX}
          value={citizenText}
          onChange={setCitizenText}
          missing={missingFor('citizen')}
        />
      ) : null}

      {showComment ? (
        <TextField
          id={`${id}-comment`}
          label={
            transition.visibleToCitizen ? 'Observação para quem relatou' : 'Comentário interno'
          }
          hint={req.comment ? 'obrigatório' : 'opcional'}
          help={
            transition.visibleToCitizen
              ? 'Os cidadãos que relataram recebem este texto.'
              : 'Fica no histórico, para quem cuida da próxima etapa.'
          }
          rows={3}
          max={TRANSITION_COMMENT_MAX}
          value={comment}
          onChange={setComment}
          missing={missingFor('comment')}
        />
      ) : null}
    </Dialog>
  );
}

/** Texto livre com rótulo, marca (obrigatório/opcional) e ajuda visível abaixo. */
function TextField({
  id,
  label,
  hint,
  help,
  rows,
  max,
  value,
  onChange,
  missing,
}: {
  id: string;
  label: string;
  hint: string;
  help: string;
  rows: number;
  max: number;
  value: string;
  onChange: (value: string) => void;
  /** O que falta neste campo (lido também nele); só aparece no campo que resolve. */
  missing?: { id: string; text: string | null };
}) {
  return (
    <div className={fields.field}>
      <div className={fields.labelRow}>
        <label htmlFor={id} className={fields.label}>
          {label}
        </label>
        <span className={fields.hint}>{hint}</span>
      </div>
      <textarea
        id={id}
        className={fields.textarea}
        rows={rows}
        maxLength={max}
        value={value}
        aria-describedby={missing?.text ? `${id}-help ${missing.id}` : `${id}-help`}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={`${id}-help`} className={fields.hint}>
        {help}
      </p>
      {missing?.text ? (
        <p id={missing.id} className={fields.missing}>
          {missing.text}
        </p>
      ) : null}
    </div>
  );
}

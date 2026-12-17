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
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import fields from '../ui/Field.module.css';
import styles from './PointPanel.module.css';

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

function defaultDueDate(days: number): string {
  const target = new Date(Date.now() + Math.max(1, days) * 24 * 60 * 60 * 1000);
  return target.toISOString().slice(0, 10);
}

/** Diálogo dinâmico que pede apenas os campos exigidos pela transição selecionada. */
export function TransitionDialog({
  detail,
  transition,
  pending,
  onCancel,
  onConfirm,
}: TransitionDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const id = useId();
  const req = transition.requirements;
  const needsTeam = req.team || transition.toStepType === 'field';
  const needsDueDate = req.dueDate || needsTeam;
  const toCitizen = transition.toStepType === 'citizen';

  const [comment, setComment] = useState('');
  const [reason, setReason] = useState('');
  const [teamId, setTeamId] = useState('');
  // O padrão é o prazo configurado na etapa de destino; sem ele, o da categoria.
  const [dueDate, setDueDate] = useState(() =>
    defaultDueDate(transition.toStepSlaDays ?? detail.category.defaultDeadlineDays),
  );
  const [instructions, setInstructions] = useState('');
  const [publicNote, setPublicNote] = useState('');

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

  const teams = teamsQuery.data?.items ?? [];
  const effectiveTeamId = teamId || (teams.length === 1 ? teams[0]!.id : '');

  const commentOk = !req.comment || comment.trim().length > 0;
  const reasonOk = !req.reason || reason.trim().length >= TRANSITION_REASON_MIN;
  const teamOk = !req.team || Boolean(effectiveTeamId);
  const dueDateOk = !req.dueDate || Boolean(dueDate);
  const canSubmit = !pending && commentOk && reasonOk && teamOk && dueDateOk;

  function submit() {
    onConfirm({
      transition: transition.key,
      ...(comment.trim() ? { comment: comment.trim() } : {}),
      ...(reason.trim() ? { reason: reason.trim() } : {}),
      ...(effectiveTeamId ? { teamId: effectiveTeamId } : {}),
      ...(needsDueDate && dueDate ? { dueDate } : {}),
      ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
      ...(publicNote.trim() ? { publicNote: publicNote.trim() } : {}),
    });
  }

  // O motor grava o motivo no lugar da observação: com motivo, ele é o único texto.
  const showComment = !req.reason;
  const subtitle = [detail.category.name, detail.address, reportsLabel(detail.requestCount)]
    .filter(Boolean)
    .join(' · ');
  const destination = `${transition.toStepName}${
    transition.toDepartmentName ? ` (${transition.toDepartmentName})` : ''
  }`;

  return (
    <Dialog
      title={transition.label}
      subtitle={subtitle}
      onClose={onCancel}
      footer={
        <>
          <p className={styles.dialogEffect}>
            A ocorrência vai para {destination}
            {transition.visibleToCitizen ? ' e os cidadãos leem o texto.' : '.'}
          </p>
          <Button variant="secondary" size="sm" disabled={pending} onClick={onCancel}>
            Cancelar
          </Button>
          <Button size="sm" disabled={!canSubmit} onClick={submit}>
            {transition.label}
          </Button>
        </>
      }
    >
      {needsTeam ? (
        <div className={fields.field}>
          <div className={fields.labelRow}>
            <label htmlFor={`${id}-team`} className={fields.label}>
              Equipe de campo
            </label>
            <span className={fields.hint}>{req.team ? 'obrigatório' : 'opcional'}</span>
          </div>
          <select
            id={`${id}-team`}
            className={fields.select}
            value={effectiveTeamId}
            onChange={(e) => setTeamId(e.target.value)}
          >
            <option value="">Selecione uma equipe…</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.name} ({team.openWorkOrderCount} em aberto)
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {needsDueDate ? (
        <div className={fields.field}>
          <div className={fields.labelRow}>
            <label htmlFor={`${id}-due`} className={fields.label}>
              Prazo de execução
            </label>
            <span className={fields.hint}>{req.dueDate ? 'obrigatório' : 'opcional'}</span>
          </div>
          <input
            id={`${id}-due`}
            type="date"
            className={fields.input}
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </div>
      ) : null}

      {needsTeam ? (
        <div className={fields.field}>
          <div className={fields.labelRow}>
            <label htmlFor={`${id}-instructions`} className={fields.label}>
              Instruções para a equipe
            </label>
            <span className={fields.hint}>opcional</span>
          </div>
          <textarea
            id={`${id}-instructions`}
            className={fields.textarea}
            rows={2}
            maxLength={TRANSITION_COMMENT_MAX}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
          />
        </div>
      ) : null}

      {req.reason ? (
        <div className={fields.field}>
          <div className={fields.labelRow}>
            <label htmlFor={`${id}-reason`} className={fields.label}>
              {transition.visibleToCitizen ? 'Motivo para os cidadãos' : 'Motivo'}
            </label>
            <span className={fields.hint}>obrigatório</span>
          </div>
          <textarea
            id={`${id}-reason`}
            className={fields.textarea}
            rows={3}
            maxLength={TRANSITION_REASON_MAX}
            value={reason}
            placeholder={
              transition.visibleToCitizen
                ? 'Os cidadãos que relataram recebem este texto'
                : 'Fica no histórico, só para a prefeitura'
            }
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      ) : null}

      {toCitizen ? (
        <div className={fields.field}>
          <div className={fields.labelRow}>
            <label htmlFor={`${id}-public-note`} className={fields.label}>
              Mensagem para o cidadão
            </label>
            <span className={fields.hint}>opcional</span>
          </div>
          <textarea
            id={`${id}-public-note`}
            className={fields.textarea}
            rows={3}
            maxLength={TRANSITION_COMMENT_MAX}
            value={publicNote}
            placeholder="Texto exibido ao cidadão sobre a conclusão do atendimento"
            onChange={(e) => setPublicNote(e.target.value)}
          />
        </div>
      ) : null}

      {showComment ? (
        <div className={fields.field}>
          <div className={fields.labelRow}>
            <label htmlFor={`${id}-comment`} className={fields.label}>
              {transition.visibleToCitizen ? 'Observação para os cidadãos' : 'Comentário interno'}
            </label>
            <span className={fields.hint}>{req.comment ? 'obrigatório' : 'opcional'}</span>
          </div>
          <textarea
            id={`${id}-comment`}
            className={fields.textarea}
            rows={3}
            maxLength={TRANSITION_COMMENT_MAX}
            value={comment}
            placeholder={
              transition.visibleToCitizen
                ? 'Os cidadãos que relataram recebem este texto'
                : 'Parecer para quem cuida da próxima etapa'
            }
            onChange={(e) => setComment(e.target.value)}
          />
        </div>
      ) : null}
    </Dialog>
  );
}

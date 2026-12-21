import {
  MANAGER_INSTRUCTIONS_MAX,
  type OccurrenceDetail,
  type RedirectableWorkOrderStatus,
} from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCopy, EyeOff, UserCheck, Users } from 'lucide-react';
import { useId, useState } from 'react';
import { api } from '../api';
import { todayInSaoPaulo } from '../format/due-date';
import { useNow } from '../format/use-now';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import fields from '../ui/Field.module.css';
import styles from './AssignDialog.module.css';
import { DueDateField } from './DueDateField';
import { defaultTeamId, hasActiveAgent } from './team-meta';
import { TeamOptions } from './TeamOptions';
import { useOccurrenceActions } from './use-occurrence-actions';

export interface AssignDialogProps {
  occurrence: OccurrenceDetail;
  onClose: () => void;
  /** Chamado depois que a atribuição deu certo (o diálogo não se fecha sozinho). */
  onAssigned: () => void;
  /**
   * Reatribuir a atividade que já existe: a equipe atual sai da lista e a atividade dela é
   * cancelada quando a nova nasce.
   */
  reassign?: {
    workOrderId: string;
    status: RedirectableWorkOrderStatus;
    teamId: string;
    teamName: string;
    /** Instruções da atividade atual, para a nova equipe não começar sem elas. */
    instructions: string | null;
  };
}

const teamOptionsKey = (tenantId: string, occurrenceId: string) =>
  ['occurrence', occurrenceId, 'teams', tenantId] as const;

function reportsLabel(count: number): string {
  return count === 1 ? '1 relato' : `${count} relatos`;
}

/**
 * W2 · Atribuir a uma equipe: equipe do posto, prazo combinado e instruções. Com `reassign`, o
 * mesmo formulário passa a atividade de uma equipe para outra.
 */
export function AssignDialog({ occurrence, onClose, onAssigned, reassign }: AssignDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const actions = useOccurrenceActions(tenantId);
  const now = useNow();
  const today = todayInSaoPaulo(now);
  const instructionsId = useId();
  const instructionsHelpId = useId();
  const [teamChoice, setTeamChoice] = useState<string | null>(null);
  const [dueChoice, setDueChoice] = useState<string | null>(null);
  const [instructions, setInstructions] = useState('');

  const teams = useQuery({
    queryKey: teamOptionsKey(tenantId, occurrence.id),
    queryFn: () => session.withAuth(() => api.panelTeams(tenantId, occurrence.id)),
    staleTime: 0,
    gcTime: 0,
  });
  const loaded = teams.data;
  // Reatribuindo, a equipe atual não é opção; a sugerida só vale se for outra.
  const data =
    loaded && reassign
      ? {
          ...loaded,
          items: loaded.items.filter((team) => team.id !== reassign.teamId),
          suggestedTeamId:
            loaded.suggestedTeamId === reassign.teamId ? null : loaded.suggestedTeamId,
        }
      : loaded;
  const teamId = teamChoice ?? (data ? defaultTeamId(data.items, data.suggestedTeamId) : null);
  const dueDate = dueChoice ?? data?.defaultDueDate ?? '';
  const selectedTeam = data?.items.find((team) => team.id === teamId);
  const canAssign = Boolean(selectedTeam) && dueDate >= today && dueDate !== '' && !actions.pending;

  const subtitle = [
    occurrence.category.name,
    occurrence.address,
    reportsLabel(occurrence.requestCount),
  ]
    .filter(Boolean)
    .join(' · ');

  async function assign() {
    if (!selectedTeam) return;
    const plan = {
      occurrenceId: occurrence.id,
      teamId: selectedTeam.id,
      teamName: selectedTeam.name,
      dueDate,
      instructions: instructions.trim() === '' ? null : instructions.trim(),
    };
    const outcome = await actions.run(
      reassign
        ? {
            kind: 'reassign',
            workOrderId: reassign.workOrderId,
            expectedStatus: reassign.status,
            ...plan,
          }
        : { kind: 'assign', ...plan },
    );
    if (outcome.status === 'done') onAssigned();
    if (outcome.status === 'stale') onClose();
  }

  return (
    <Dialog
      title={reassign ? 'Reatribuir a outra equipe' : 'Atribuir a uma equipe'}
      subtitle={reassign ? `Hoje com ${reassign.teamName} · ${subtitle}` : subtitle}
      onClose={onClose}
      footer={
        <>
          {/* Com o botão desativado, o rodapé diz o que falta em vez do efeito. */}
          <p className={styles.effect}>
            {!selectedTeam && data
              ? `Escolha uma equipe para ${reassign ? 'reatribuir' : 'atribuir'}.`
              : dueDate === '' || dueDate < today
                ? 'Escolha um prazo a partir de hoje.'
                : reassign
                  ? `A atividade sai de ${reassign.teamName} e a nova equipe recebe um aviso.`
                  : 'A equipe recebe um aviso e o cidadão vê "Em atendimento".'}
          </p>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            size="sm"
            icon={
              reassign ? (
                <Users size={16} aria-hidden="true" />
              ) : (
                <UserCheck size={16} aria-hidden="true" />
              )
            }
            disabled={!canAssign}
            onClick={() => void assign()}
          >
            {reassign ? 'Reatribuir' : 'Atribuir'}
            {/* Equipe sem agente ativo (o aviso está logo abaixo das equipes): o botão diz que é
                de propósito, em vez de parecer o caminho de sempre. */}
            {selectedTeam && !hasActiveAgent(selectedTeam) ? ' mesmo assim' : ''}
          </Button>
        </>
      }
    >
      <TeamOptions
        data={data}
        error={teams.error}
        teamId={teamId}
        onChange={setTeamChoice}
        singleOccurrence
      />

      <DueDateField
        label="Prazo combinado"
        hint="visível só para a prefeitura e a equipe"
        help="Sugerido pelo prazo da etapa de campo, configurado no fluxo."
        value={dueDate}
        onChange={setDueChoice}
      />

      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={instructionsId} className={styles.label}>
            Instruções para o agente
          </label>
          <span className={styles.hint}>opcional</span>
        </div>
        {/* Reatribuir: a atividade atual tem instruções. Copiar é de propósito, como "Usar o
            relato do agente" na Revisão: o campo começa vazio e a pessoa decide. */}
        {reassign?.instructions && instructions.trim() !== reassign.instructions.trim() ? (
          <Button
            variant="secondary"
            size="sm"
            className={styles.copyCurrent}
            icon={<ClipboardCopy size={16} aria-hidden="true" />}
            onClick={() => setInstructions(reassign.instructions ?? '')}
          >
            Usar as instruções atuais
          </Button>
        ) : null}
        <textarea
          id={instructionsId}
          className={fields.textarea}
          rows={4}
          maxLength={MANAGER_INSTRUCTIONS_MAX}
          value={instructions}
          aria-describedby={instructionsHelpId}
          onChange={(event) => setInstructions(event.target.value)}
        />
        <p id={instructionsHelpId} className={styles.helpIcon}>
          <EyeOff size={14} aria-hidden="true" />
          Aparece no topo da atividade do agente. O cidadão não vê.
        </p>
      </div>
    </Dialog>
  );
}

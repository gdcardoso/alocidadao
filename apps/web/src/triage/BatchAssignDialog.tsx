import { MANAGER_INSTRUCTIONS_MAX, type TriageRow } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { EyeOff, UserCheck } from 'lucide-react';
import { useId, useState } from 'react';
import { api } from '../api';
import { suggestedDueHelp, todayInSaoPaulo } from '../format/due-date';
import { useNow } from '../format/use-now';
import fields from '../ui/Field.module.css';
import styles from '../occurrence/AssignDialog.module.css';
import batchStyles from './BatchAssignDialog.module.css';
import { DueDateField } from '../occurrence/DueDateField';
import { hasActiveAgent } from '../occurrence/team-meta';
import { TeamOptions } from '../occurrence/TeamOptions';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import { occurrencesLabel } from './batch-text';
import {
  assignEffect,
  MISSING_DUE,
  MISSING_TEAM,
  teamsUnavailable,
} from '../occurrence/effect-text';
import effectStyles from '../ui/Effect.module.css';

export interface BatchAssignChoice {
  teamId: string;
  teamName: string;
  dueDate: string;
  instructions: string | null;
}

export interface BatchAssignDialogProps {
  /** Ocorrências do mesmo posto (as equipes oferecidas são as dele). */
  rows: readonly TriageRow[];
  onClose: () => void;
  onConfirm: (choice: BatchAssignChoice) => void;
  /** Tira ocorrências da seleção (as com relato parecido, para revisar antes). */
  onRemove: (occurrenceIds: string[]) => void;
}

/** Atribuir várias ocorrências da triagem à mesma equipe, com o mesmo prazo e as mesmas instruções. */
export function BatchAssignDialog({ rows, onClose, onConfirm, onRemove }: BatchAssignDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const today = todayInSaoPaulo(useNow());
  const instructionsId = useId();
  const instructionsHelpId = useId();
  const [teamId, setTeamId] = useState<string | null>(null);
  const [dueChoice, setDueChoice] = useState<string | null>(null);
  const [instructions, setInstructions] = useState('');

  // As equipes e o prazo sugerido vêm da primeira: todas são do mesmo posto.
  const first = rows[0]!;
  const teams = useQuery({
    queryKey: ['occurrence', first.occurrenceId, 'teams', tenantId] as const,
    queryFn: () => session.withAuth(() => api.panelTeams(tenantId, first.occurrenceId)),
    staleTime: 0,
    gcTime: 0,
  });
  const data = teams.data;
  const dueDate = dueChoice ?? data?.defaultDueDate ?? '';
  const selectedTeam = data?.items.find((team) => team.id === teamId);
  const canAssign = Boolean(selectedTeam) && dueDate !== '' && dueDate >= today;
  const withSuggestion = rows.filter((row) => row.suggestionCount > 0);
  const missingId = useId();
  const unavailable = teamsUnavailable(data, teams.error, 'atribuir');
  const effectId = useId();
  const reasonId = useId();
  const missingTeam = !unavailable && !selectedTeam ? MISSING_TEAM : null;
  const missingDue = dueDate === '' || dueDate < today ? MISSING_DUE : null;
  const missing = missingTeam ?? (unavailable ? null : missingDue);

  return (
    <Dialog
      title={`Atribuir ${occurrencesLabel(rows.length)}`}
      subtitle={`Secretaria: ${first.departmentName} · a mesma equipe, prazo e instruções para todas`}
      onClose={onClose}
      dirty={instructions.trim() !== ''}
      footer={
        <>
          {/* O efeito desde a abertura, anunciado a cada troca; o que falta fica sob o campo. */}
          <p id={effectId} className={effectStyles.effect} aria-live="polite">
            {unavailable ??
              assignEffect({
                fromTeam: null,
                team: selectedTeam
                  ? { name: selectedTeam.name, idle: !hasActiveAgent(selectedTeam) }
                  : null,
                // Várias ocorrências: sempre "os cidadãos".
                count: Math.max(2, rows.length),
                // E as atividades, contadas: "fica com as 2 atividades".
                activities: rows.length,
              })}
          </p>
          <DialogCancelButton />
          <Button
            size="sm"
            icon={<UserCheck size={16} aria-hidden="true" />}
            disabled={!canAssign}
            aria-describedby={
              missing ? missingId : unavailable ? `${effectId} ${reasonId}` : undefined
            }
            onClick={() => {
              if (!selectedTeam) return;
              onConfirm({
                teamId: selectedTeam.id,
                teamName: selectedTeam.name,
                dueDate,
                instructions: instructions.trim() === '' ? null : instructions.trim(),
              });
            }}
          >
            Atribuir {rows.length}
            {selectedTeam && !hasActiveAgent(selectedTeam) ? ' mesmo assim' : ''}
          </Button>
        </>
      }
    >
      {withSuggestion.length > 0 ? (
        // Diz quais são e deixa tirar da seleção: revisar o parecido exige sair do lote.
        <div className={batchStyles.similar} role="status">
          <p>
            {withSuggestion.length === 1
              ? 'Esta tem relato parecido ainda não revisado:'
              : 'Estas têm relato parecido ainda não revisado:'}
          </p>
          <ul>
            {withSuggestion.map((row) => (
              <li key={row.occurrenceId}>
                <strong>{row.protocol}</strong>
                {row.address ? ` · ${row.address}` : ''}
              </li>
            ))}
          </ul>
          <p>Confira antes, para a equipe não ir duas vezes ao mesmo problema.</p>
          {withSuggestion.length < rows.length ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onRemove(withSuggestion.map((row) => row.occurrenceId))}
            >
              {withSuggestion.length === 1 ? 'Tirar esta da seleção' : 'Tirar estas da seleção'}
            </Button>
          ) : null}
        </div>
      ) : null}
      <TeamOptions
        data={data}
        error={teams.error}
        reasonId={reasonId}
        onRetry={() => void teams.refetch()}
        teamId={teamId}
        onChange={setTeamId}
        singleOccurrence={false}
        missing={{ id: missingId, text: missingTeam }}
      />
      <DueDateField
        label="Prazo combinado"
        hint="o mesmo para todas"
        help={suggestedDueHelp(dueChoice === null && Boolean(data?.defaultDueDate))}
        value={dueDate}
        onChange={setDueChoice}
        missing={{ id: missingId, text: missingTeam || unavailable ? null : missingDue }}
      />
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={instructionsId} className={styles.label}>
            Instruções para o agente
          </label>
          <span className={styles.hint}>opcional</span>
        </div>
        <textarea
          id={instructionsId}
          className={fields.textarea}
          rows={3}
          maxLength={MANAGER_INSTRUCTIONS_MAX}
          value={instructions}
          aria-describedby={instructionsHelpId}
          onChange={(event) => setInstructions(event.target.value)}
        />
        <p id={instructionsHelpId} className={styles.helpIcon}>
          <EyeOff size={14} aria-hidden="true" />
          Aparece no topo de cada atividade. O cidadão não vê.
        </p>
      </div>
    </Dialog>
  );
}

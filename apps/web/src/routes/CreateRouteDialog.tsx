import { MANAGER_INSTRUCTIONS_MAX, ROUTE_NAME_MAX, type TriageRow } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, EyeOff, Route } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { api } from '../api';
import { suggestedDueHelp, todayInSaoPaulo } from '../format/due-date';
import { useNow } from '../format/use-now';
import { SelectionMap } from '../map/SelectionMap';
import { DueDateField } from '../occurrence/DueDateField';
import { MISSING_DUE, MISSING_TEAM, teamsUnavailable } from '../occurrence/effect-text';
import { defaultTeamId } from '../occurrence/team-meta';
import styles from '../occurrence/AssignDialog.module.css';
import { hasActiveAgent } from '../occurrence/team-meta';
import { TeamOptions } from '../occurrence/TeamOptions';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import { MissingNote } from '../ui/MissingNote';
import { RiskBadge } from '../ui/RiskBadge';
import effectStyles from '../ui/Effect.module.css';
import fields from '../ui/Field.module.css';
import routeStyles from './CreateRouteDialog.module.css';
import { moveStop, routeBlockReason, suggestedOrder, suggestRouteName } from './route-draft';

export interface CreateRouteChoice {
  name: string;
  teamId: string;
  teamName: string;
  dueDate: string;
  instructions: string | null;
  /** Ocorrências na ordem de visita. */
  stops: string[];
}

/** Parada recusada no 409, com o que a lista precisa mostrar. */
export interface UnavailableStop {
  occurrenceId: string;
  protocol: string;
  address: string | null;
}

export interface CreateRouteDialogProps {
  /** Relatos selecionados na Triagem, da mesma secretaria. */
  rows: readonly TriageRow[];
  /**
   * Ocorrências que mudaram de situação (409 do envio anterior), guardadas antes do envio: seguem
   * listadas mesmo depois de saírem da fila, com a opção de tirar.
   */
  unavailable?: readonly UnavailableStop[];
  /** Escolhas do envio recusado, para não digitar de novo. */
  initial?: CreateRouteChoice | null;
  onClose: () => void;
  onConfirm: (choice: CreateRouteChoice) => void;
  onRemove: (occurrenceIds: string[]) => void;
}

/** Montar o roteiro: nome, equipe, prazo, instruções e a ordem das paradas, com o trajeto no mapa. */
export function CreateRouteDialog({
  rows,
  unavailable = [],
  initial = null,
  onClose,
  onConfirm,
  onRemove,
}: CreateRouteDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const now = useNow();
  const today = todayInSaoPaulo(now);
  const nameId = useId();
  const startId = useId();
  const instructionsId = useId();
  const instructionsHelpId = useId();
  const missingId = useId();
  const effectId = useId();
  const reasonId = useId();
  const orderId = useId();
  const conflictId = useId();
  const [name, setName] = useState(() => initial?.name ?? suggestRouteName(rows, now));
  const [teamChoice, setTeamId] = useState<string | null>(initial?.teamId ?? null);
  const [dueChoice, setDueChoice] = useState<string | null>(initial?.dueDate ?? null);
  const [instructions, setInstructions] = useState(initial?.instructions ?? '');
  const [start, setStart] = useState<string | null>(null);
  const rowIds = rows.map((row) => row.occurrenceId).join(',');
  // Ordem sugerida ao abrir (ou ao trocar a parada inicial); depois, a que a pessoa ajustou.
  const [manual, setManual] = useState<{ key: string; order: string[] } | null>(() =>
    initial
      ? { key: `${rows.map((row) => row.occurrenceId).join(',')}|`, order: initial.stops }
      : null,
  );
  const suggested = useMemo(
    () => suggestedOrder(rows, start ?? undefined),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `rowIds` resume `rows`
    [rowIds, start],
  );
  const orderKey = `${rowIds}|${start ?? ''}`;
  // A ordem ajustada vale enquanto as paradas e a inicial não mudam; tirar uma parada (409) a mantém.
  const rowSet = new Set(rows.map((row) => row.occurrenceId));
  const kept = manual ? manual.order.filter((id) => rowSet.has(id)) : [];
  const order =
    manual && kept.length === rows.length && manual.key.endsWith(`|${start ?? ''}`)
      ? kept
      : suggested;
  const byId = new Map(rows.map((row) => [row.occurrenceId, row]));
  const unavailableSet = new Set(unavailable.map((stop) => stop.occurrenceId));
  // Do 409, não da fila: a busca refeita já tirou da fila as que mudaram (RF-10).
  const flagged = unavailable;
  const [announce, setAnnounce] = useState('');

  const first = rows[0]!;
  const teams = useQuery({
    queryKey: ['occurrence', first.occurrenceId, 'teams', tenantId] as const,
    queryFn: () => session.withAuth(() => api.panelTeams(tenantId, first.occurrenceId)),
    staleTime: 0,
    gcTime: 0,
  });
  const data = teams.data;
  // Como no Atribuir (J10): vem marcada a equipe sugerida para a 1ª parada (a mais próxima, com
  // agente ativo); a sem agente nunca vem marcada.
  const teamId = teamChoice ?? (data ? defaultTeamId(data.items, data.suggestedTeamId) : null);
  const dueDate = dueChoice ?? data?.defaultDueDate ?? '';
  const selectedTeam = data?.items.find((team) => team.id === teamId);
  const trimmedName = name.trim();
  const blocked = teamsUnavailable(data, teams.error, 'atribuir');
  const missingName = trimmedName === '' ? 'Dê um nome ao roteiro.' : null;
  const missingTeam = !blocked && !selectedTeam ? MISSING_TEAM : null;
  const missingDue = dueDate === '' || dueDate < today ? MISSING_DUE : null;
  const missing = missingName ?? missingTeam ?? (blocked ? null : missingDue);
  // Depois de tirar relatos (409) ou de a fila mudar, pode sobrar menos de 2: o roteiro não sai.
  const sizeReason = routeBlockReason(rows);
  const canCreate =
    !missing && !blocked && !sizeReason && flagged.length === 0 && Boolean(selectedTeam);

  function move(id: string, delta: -1 | 1) {
    const next = moveStop(order, id, delta);
    setManual({ key: orderKey, order: next });
    const row = byId.get(id);
    setAnnounce(`${row?.protocol ?? 'Parada'} agora é a parada ${next.indexOf(id) + 1}.`);
  }

  return (
    <Dialog
      title={`Criar roteiro com ${rows.length === 1 ? '1 ocorrência' : `${rows.length} ocorrências`}`}
      subtitle={`${first.departmentName} · uma equipe, um prazo e a ordem de visita`}
      onClose={onClose}
      dirty={instructions.trim() !== '' || manual !== null}
      footer={
        <>
          <p id={effectId} className={effectStyles.effect} aria-live="polite">
            {/* O efeito desde a abertura, como no Atribuir em lote: sem equipe, o rodapé já diz
                que falta escolher uma (o aviso sob a lista pode estar abaixo da dobra). */}
            {blocked ??
              (selectedTeam
                ? `${selectedTeam.name} recebe as ${rows.length} paradas como um roteiro, com um aviso só.${
                    hasActiveAgent(selectedTeam) ? '' : ' A equipe está sem agente ativo.'
                  }`
                : `A equipe que você escolher recebe as ${rows.length} paradas como um roteiro, com um aviso só.`)}
          </p>
          <DialogCancelButton />
          <Button
            size="sm"
            icon={<Route size={16} aria-hidden="true" />}
            disabled={!canCreate}
            aria-describedby={
              sizeReason || flagged.length > 0
                ? conflictId
                : missing
                  ? missingId
                  : blocked
                    ? `${effectId} ${reasonId}`
                    : undefined
            }
            onClick={() => {
              if (!selectedTeam) return;
              onConfirm({
                name: trimmedName,
                teamId: selectedTeam.id,
                teamName: selectedTeam.name,
                dueDate,
                instructions: instructions.trim() === '' ? null : instructions.trim(),
                stops: order,
              });
            }}
          >
            Criar roteiro
          </Button>
        </>
      }
    >
      {sizeReason && flagged.length === 0 ? (
        <p id={conflictId} className={routeStyles.conflict} role="alert">
          {sizeReason}
        </p>
      ) : null}
      {flagged.length > 0 ? (
        <div className={routeStyles.conflict} role="alert">
          <p id={conflictId}>
            {flagged.length === 1
              ? 'Esta ocorrência mudou de situação e não pode entrar no roteiro:'
              : 'Estas ocorrências mudaram de situação e não podem entrar no roteiro:'}
          </p>
          <ul>
            {flagged.map((row) => (
              <li key={row.occurrenceId}>
                <strong>{row.protocol}</strong>
                {row.address ? ` · ${row.address}` : ''}
              </li>
            ))}
          </ul>
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onRemove(flagged.map((row) => row.occurrenceId))}
            >
              {flagged.length === 1 ? 'Tirar esta e continuar' : 'Tirar estas e continuar'}
            </Button>
          </div>
        </div>
      ) : null}
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={nameId} className={styles.label}>
            Nome do roteiro
          </label>
        </div>
        <input
          id={nameId}
          className={fields.input}
          value={name}
          maxLength={ROUTE_NAME_MAX}
          // Só vazio: falta preencher, não está errado (sem a borda vermelha de inválido).
          aria-describedby={missingName ? missingId : undefined}
          onChange={(event) => setName(event.target.value)}
        />
        {missingName ? <MissingNote id={missingId} text={missingName} quiet /> : null}
      </div>
      <TeamOptions
        data={data}
        error={teams.error}
        reasonId={reasonId}
        onRetry={() => void teams.refetch()}
        teamId={teamId}
        onChange={setTeamId}
        singleOccurrence={false}
        missing={{ id: missingId, text: missingName ? null : missingTeam }}
      />
      <DueDateField
        label="Prazo combinado"
        hint="o mesmo para todas as paradas"
        help={suggestedDueHelp(dueChoice === null && Boolean(data?.defaultDueDate))}
        value={dueDate}
        onChange={setDueChoice}
        missing={{ id: missingId, text: missingName || missingTeam || blocked ? null : missingDue }}
      />
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <span className={styles.label} id={orderId}>
            Ordem de visita
          </span>
          <span className={styles.hint}>sugerida pela menor distância</span>
        </div>
        <label htmlFor={startId} className={styles.hint}>
          Começar por
        </label>
        <select
          id={startId}
          className={fields.select}
          value={start ?? ''}
          onChange={(event) => {
            setStart(event.target.value === '' ? null : event.target.value);
            setAnnounce('Ordem sugerida de novo a partir da parada escolhida.');
          }}
        >
          <option value="">A mais a oeste (sugestão)</option>
          {rows.map((row) => (
            <option key={row.occurrenceId} value={row.occurrenceId}>
              {row.protocol}
              {row.address ? ` · ${row.address}` : ''}
            </option>
          ))}
        </select>
        <SelectionMap
          className={routeStyles.map}
          label="Trajeto do roteiro"
          points={rows.map((row) => ({ id: row.occurrenceId, location: row.location }))}
          selectedIds={new Set(order)}
          order={order}
        />
        <ol className={routeStyles.stops} aria-labelledby={orderId}>
          {order.map((id, index) => {
            const row = byId.get(id);
            if (!row) return null;
            return (
              <li
                key={id}
                className={routeStyles.stop}
                data-unavailable={unavailableSet.has(id) || undefined}
              >
                <span className={routeStyles.number} aria-hidden="true">
                  {index + 1}
                </span>
                <span className={routeStyles.stopText}>
                  <strong>
                    {row.categoryName} · {row.protocol}
                    {row.hasRisk ? (
                      <span className={routeStyles.stopRisk}>
                        <RiskBadge size="sm" />
                      </span>
                    ) : null}
                  </strong>
                  {row.address ? <span>{row.address}</span> : null}
                </span>
                <span className={routeStyles.moves}>
                  <button
                    type="button"
                    className={routeStyles.move}
                    aria-label={`Subir ${row.protocol} (parada ${index + 1})`}
                    aria-disabled={index === 0}
                    onClick={() => {
                      // Na ponta o botão fica focável (aria-disabled): o foco não cai no body.
                      if (index > 0) move(id, -1);
                    }}
                  >
                    <ArrowUp size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={routeStyles.move}
                    aria-label={`Descer ${row.protocol} (parada ${index + 1})`}
                    aria-disabled={index === order.length - 1}
                    onClick={() => {
                      if (index < order.length - 1) move(id, 1);
                    }}
                  >
                    <ArrowDown size={16} aria-hidden="true" />
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
        <p className={routeStyles.srOnly} aria-live="polite">
          {announce}
        </p>
      </div>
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
          Aparece em cada parada, no app do agente, e no detalhe do roteiro. O cidadão não vê.
        </p>
      </div>
    </Dialog>
  );
}

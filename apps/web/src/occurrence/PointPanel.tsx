import { ApiError } from '@alocidadao/api-client';
import {
  ANONYMOUS_CITIZEN_LABEL,
  deadlineTag,
  IMPEDIMENT_REASON_LABELS,
  MAX_SUGGESTIONS,
  PANEL_OCCURRENCE_STATUS_LABELS,
  type AvailableWorkflowTransition,
  type OccurrenceDetail,
} from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import {
  CircleCheck,
  CirclePause,
  CircleSlash,
  type LucideIcon,
  UserRoundCheck,
  CalendarClock,
  Check,
  CircleX,
  ListOrdered,
  Building2,
  HardHat,
  Hourglass,
  ArrowRight,
  AlarmClock,
  Maximize2,
  Merge,
  Split,
  Tags,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { NearbySelect } from './NearbySelect';
import { useNavigate } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatDayMonth } from '../format/date';
import { formatDistance } from '../format/distance';
import { formatElapsed, formatElapsedShort } from '../format/elapsed';
import { useNow } from '../format/use-now';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Badge } from '../ui/Badge';
import { RiskBadge } from '../ui/RiskBadge';
import { statusTone } from '../ui/status-tone';
import { Button } from '../ui/Button';
import { CategorySquare } from '../ui/CategorySquare';
import { deadlineFor } from '../format/owned-deadline';
import { lateBand } from '../ui/late-band';
import { REASON_ICONS } from '../ui/reason-icons';
import { useToast } from '../ui/Toast';
import { LoadError } from '../ui/LoadError';
import { ContestCard } from './ContestCard';
import { ContestedBadge } from './ContestedBadge';
import { contestInstructions, pendingContest } from './contest';
import { blockedBySuggestion, leadsToExecution, suggestionHint } from './merge-guard';
import { useReleaseAnnouncement } from './use-release-announcement';
import styles from './PointPanel.module.css';
import { shortTransitionLabel } from './transition-label';
import { PublicationCard } from './PublicationCard';
import { ReportThumb } from './ReportThumb';
import { RowMenu } from '../ui/RowMenu';
import { useDocumentTitlePrefix } from '../ui/use-document-title';
import { ActivityCard } from './ActivityCard';
import { FieldReports } from './FieldReports';
import { AssignDialog } from './AssignDialog';
import { CitizenAnswers } from './CitizenAnswers';
import { ReclassifyDialog } from './ReclassifyDialog';
import { RejectDialog } from './RejectDialog';
import { RescheduleDialog } from './RescheduleDialog';
import { SplitDialog } from './SplitDialog';
import { StepTimeline } from './StepTimeline';
import { TransitionDialog } from './TransitionDialog';
import { isRefusal } from './transition-kind';
import {
  errorCode,
  OCCURRENCE_CHANGED_MESSAGE,
  OCCURRENCE_OUT_OF_REACH_MESSAGE,
  occurrenceKey,
  occurrenceWorkflowKey,
  useOccurrenceActions,
  type OccurrenceAction,
  type OccurrenceActionResult,
} from './use-occurrence-actions';
import { WorkflowStepsDialog } from './WorkflowStepsDialog';
import wfStyles from './WorkflowSection.module.css';
import { STEP_WHERE_LABELS } from '../format/step-where';

export interface PointPanelProps {
  occurrenceId: string;
  /** Prazo atual vindo do ponto do mapa; o do fluxo, quando carrega, tem precedência. */
  dueAt?: string | null;
  onClose: () => void;
  /** "Atribuir a uma equipe": quem usa o painel abre a W2 com o detalhe. */
  onAssign: (detail: OccurrenceDetail) => void;
  /**
   * Depois de uma ação que deu certo. Em `merge`, o painel deve passar a mostrar
   * `survivorId` (a ocorrência que ficou).
   */
  onChanged?: (result: OccurrenceActionResult) => void;
  /** Triagem (#13): mostra "Selecionar próximos", que soma os relatos à seleção da lista. */
  /** Soma à seleção e devolve quantas entraram de fato (o anúncio fica com quem buscou). */
  onSelectNearby?: (occurrenceIds: string[]) => number;
  /**
   * `page`: a tela cheia da ocorrência (/relatos/:protocolo), em duas colunas, com todos os
   * relatos, as fotos grandes e o histórico aberto. `panel` (padrão): a gaveta de 440.
   */
  layout?: 'panel' | 'page';
  /** Gaveta: "Abrir em tela cheia" leva à página da ocorrência pelo protocolo do relato. */
  onExpand?: (protocol: string) => void;
}

/** Relatos visíveis antes de "Ver os outros…". */
const VISIBLE_REPORTS = 2;

/** "Fluxo padrão" (o fluxo criado para toda prefeitura): o nome não é mostrado ao gestor. */
function isDefaultWorkflowName(name: string): boolean {
  return /^fluxo padr[aã]o$/i.test(name.trim());
}

function reportsLabel(count: number): string {
  return count === 1 ? '1 relato' : `${count} relatos`;
}

function moreReportsLabel(count: number): string {
  return count === 1 ? 'Ver mais 1 relato' : `Ver os outros ${count} relatos`;
}

function suggestionTitle(count: number, distanceM: number): string {
  const what = count === 1 ? '1 relato parecido' : `${count} relatos parecidos`;
  return `${what} a ${formatDistance(distanceM)}`;
}

function reportMeta(request: OccurrenceDetail['requests'][number]): string {
  // "No centro" lia como o bairro Centro: a referência é o ponto da ocorrência (A283).
  const where =
    request.distanceM < 1
      ? 'no ponto da ocorrência'
      : `a ${formatDistance(request.distanceM)} do ponto`;
  const parts = [request.protocol, formatDayMonth(new Date(request.createdAt)), where];
  // O painel nunca mostra quem relatou; o anonimato vai escrito para a equipe não procurar (RF-32).
  if (request.anonymous) parts.push(ANONYMOUS_CITIZEN_LABEL);
  return parts.join(' · ');
}

/** Ícone de cada status, junto com o tom de `statusTone`: espera, atendimento, cidadão, fim. */
const STATUS_ICONS: Record<OccurrenceDetail['status'], LucideIcon> = {
  triage: Hourglass,
  in_progress: HardHat,
  pending_utility: CirclePause,
  awaiting_confirmation: UserRoundCheck,
  completed: CircleCheck,
  rejected: CircleX,
  merged: Merge,
  cancelled: CircleSlash,
};

function StatusIcon({ status }: { status: OccurrenceDetail['status'] }) {
  const Icon = STATUS_ICONS[status];
  return <Icon />;
}

/** Ícone pelo efeito da transição: recusar, encerrar ou seguir para outra etapa. */
function TransitionIcon({ transition }: { transition: AvailableWorkflowTransition }) {
  if (isRefusal(transition)) return <CircleX size={16} />;
  if (transition.toStepType === 'final') return <CircleCheck size={16} />;
  return <ArrowRight size={16} />;
}

/**
 * Painel do ponto (440, à direita do mapa; gaveta na triagem): relatos, sugestões de
 * agrupamento e as ações de juntar, separar, atribuir e recusar. Quem usa deve trocar a
 * `key` junto com `occurrenceId`, para as caixas voltarem todas marcadas.
 */
export function PointPanel({
  occurrenceId,
  dueAt,
  onClose,
  onAssign,
  onChanged,
  onSelectNearby,
  layout = 'panel',
  onExpand,
}: PointPanelProps) {
  const page = layout === 'page';
  const { tenantId } = usePanel();
  const { session } = useSession();
  const navigate = useNavigate();
  const actions = useOccurrenceActions(tenantId);
  const hintId = useId();
  const suggestionHintId = useId();
  const suggestionTitleId = useId();
  // O primeiro bloco de relato parecido: a dica do rodapé leva o foco até ele (#50).
  const suggestionRef = useRef<HTMLElement>(null);
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState(false);
  const [showHistory, setShowHistory] = useState(page);
  const [dialog, setDialog] = useState<
    | { kind: 'split' }
    /** Sem `transition`, a recusa da triagem; com ela, a transição de recusa do fluxo. */
    | { kind: 'reject'; transition?: AvailableWorkflowTransition }
    | { kind: 'diagram' }
    | { kind: 'reclassify' }
    | { kind: 'reassign' }
    | { kind: 'reschedule' }
    | { kind: 'transition'; transition: AvailableWorkflowTransition }
    | null
  >(null);
  const now = useNow();

  const query = useQuery({
    queryKey: occurrenceKey(occurrenceId),
    queryFn: () => session.withAuth(() => api.panelOccurrence(tenantId, occurrenceId)),
  });
  const hasWorkflowEndpoint = typeof api.panelOccurrenceWorkflow === 'function';
  const workflowQuery = useQuery({
    queryKey: occurrenceWorkflowKey(occurrenceId),
    queryFn: () => session.withAuth(() => api.panelOccurrenceWorkflow(tenantId, occurrenceId)),
    enabled: hasWorkflowEndpoint && Boolean(query.data),
  });
  const detail = query.data;
  useDocumentTitlePrefix(
    detail ? [detail.category.name, detail.address].filter(Boolean).join(', ') : null,
  );
  const workflow = workflowQuery.data;
  const contest = workflow ? pendingContest(workflow.history) : null;
  // A ocorrência sumiu do alcance (outro gestor juntou ou ela mudou de setor): fecha com o
  // aviso, mesmo com o detalhe antigo ainda no cache.
  const gone = errorCode(query.error) === 'occurrence_not_found';
  // Já mostrada aqui, ela mudou; aberta por link sem nunca ter carregado, está fora do alcance.
  const goneMessage = detail ? OCCURRENCE_CHANGED_MESSAGE : OCCURRENCE_OUT_OF_REACH_MESSAGE;
  const toast = useToast();
  const closedRef = useRef(false);
  useEffect(() => {
    if (!gone || closedRef.current) return;
    closedRef.current = true;
    toast.show(goneMessage);
    onClose();
  }, [gone, goneMessage, toast, onClose]);

  async function run(action: OccurrenceAction) {
    const outcome = await actions.run(action);
    if (outcome.status === 'failed') return;
    setDialog(null);
    if (action.kind === 'split' || outcome.status === 'stale') setUnchecked(new Set());
    if (outcome.status === 'done') onChanged?.(outcome.result);
  }

  // Juntar fica adiado pelo tempo de desfazer; enquanto isso, as outras ações esperam.
  const [mergingWith, setMergingWith] = useState<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function merge(otherOccurrenceId: string) {
    setMergingWith(otherOccurrenceId);
    const outcome = await actions.runDeferred(
      { kind: 'merge', occurrenceId, otherOccurrenceId },
      'Juntando os relatos a esta ocorrência.',
      'Junção desfeita. Nada mudou.',
    );
    // O painel pode ter fechado no meio: a junção segue, mas a gaveta não reabre.
    if (!mountedRef.current) return;
    setMergingWith(null);
    if (outcome.status === 'stale') setUnchecked(new Set());
    if (outcome.status === 'done') onChanged?.(outcome.result);
  }

  // "Atribuição liberada" quando o bloqueio por relato parecido cai com a tela aberta (#50).
  const visibleSuggestions =
    detail && (detail.status === 'triage' || detail.status === 'in_progress')
      ? Math.min(detail.suggestions.length, MAX_SUGGESTIONS)
      : 0;
  // Fora da triagem e de "Em andamento" (recusou, por exemplo), não há o que anunciar.
  const releaseMessage = useReleaseAnnouncement(
    detail && (detail.status === 'triage' || detail.status === 'in_progress')
      ? blockedBySuggestion(detail, visibleSuggestions)
      : undefined,
  );

  function toggle(id: string) {
    setUnchecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const closeButton = page ? null : (
    <button type="button" className={styles.close} aria-label="Fechar painel" onClick={onClose}>
      <X size={18} />
    </button>
  );

  if (!detail) {
    const message = query.error
      ? gone
        ? goneMessage
        : query.error instanceof ApiError
          ? UNEXPECTED_ERROR_MESSAGE
          : NETWORK_ERROR_MESSAGE
      : null;
    return (
      <aside className={styles.panel} aria-label="Painel da ocorrência" aria-busy={!message}>
        <div className={styles.loadingHeader}>{closeButton}</div>
        {message ? (
          gone ? (
            // A ocorrência mudou (juntada, separada): tentar de novo não a traz de volta.
            <p className={styles.state}>{message}</p>
          ) : (
            <div className={styles.state}>
              <LoadError message={message} onRetry={() => void query.refetch()} />
            </div>
          )
        ) : null}
      </aside>
    );
  }

  const inTriage = detail.status === 'triage';
  const inProgress = detail.status === 'in_progress';
  // Atividade parada antes do agente começar (ou com ajuste pedido): o gestor pode trocar a
  // equipe ou o prazo daqui, sem precisar recusar a ocorrência.
  const active = detail.activeWorkOrder;
  const redirectable =
    active && (active.status === 'assigned' || active.status === 'rework_requested')
      ? { ...active, status: active.status }
      : null;
  // Só valem os desmarcados que ainda estão no ponto.
  const uncheckedIds = detail.requests.filter((r) => unchecked.has(r.id)).map((r) => r.id);
  const hasUnchecked = inTriage && uncheckedIds.length > 0;
  const canSplit = hasUnchecked && uncheckedIds.length < detail.requests.length;
  const hiddenCount = detail.requests.length - VISIBLE_REPORTS;
  // O mesmo OR das listas: algum relato ativo indicou risco (#11).
  const hasRisk = detail.requests.some((request) => request.hasRisk);
  // Na tela cheia, todos os relatos de uma vez: há espaço, e o "Ver os outros" escondia o que decide.
  const requests = expanded || page ? detail.requests : detail.requests.slice(0, VISIBLE_REPORTS);
  const suggestions =
    inTriage || inProgress
      ? detail.suggestions.toSorted((a, b) => a.distanceM - b.distanceM).slice(0, MAX_SUGGESTIONS)
      : [];
  const busy = actions.pending || mergingWith !== null;
  // Relato parecido sem decisão (#50): atribuir e levar à execução esperam a decisão.
  const suggestionBlocked = blockedBySuggestion(detail, suggestions.length);
  const assignDescribedBy =
    [hasUnchecked ? hintId : null, suggestionBlocked ? suggestionHintId : null]
      .filter(Boolean)
      .join(' ') || undefined;
  const transitionBlocked = (transition: AvailableWorkflowTransition) =>
    suggestionBlocked && leadsToExecution(transition);
  function focusSuggestion() {
    const target = suggestionRef.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }
  // Bloqueado por relato parecido: `aria-disabled` (e não `disabled`), para o botão seguir no Tab
  // com o motivo na descrição (#50). O clique não faz nada.
  const describedBy = (...ids: (string | false)[]) => ids.filter(Boolean).join(' ') || undefined;
  const transitionDescribedBy = (transition: AvailableWorkflowTransition) =>
    describedBy(
      inTriage && hasUnchecked && hintId,
      transitionBlocked(transition) && suggestionHintId,
    );
  const assign = () => {
    if (!suggestionBlocked) onAssign(detail);
  };
  // A dica é um botão: leva ao bloco amarelo, que no celular fica abaixo da foto e fora da vista.
  const suggestionHintNode = suggestionBlocked ? (
    <button
      type="button"
      id={suggestionHintId}
      className={styles.suggestionHint}
      onClick={focusSuggestion}
    >
      <Merge size={14} aria-hidden="true" />
      {suggestionHint(suggestions.length, mergingWith !== null)}
    </button>
  ) : null;
  // Um relógio só: o status vai sem tempo, e o prazo atual (da etapa, ou a data combinada com a
  // equipe na etapa de campo) fica numa etiqueta própria. Sem a fila em volta, atrasada é âmbar
  // (o vermelho marca as piores de cada fila).
  const canSeparate = inTriage && detail.requestCount > 1;
  const statusLabel = PANEL_OCCURRENCE_STATUS_LABELS[detail.status];
  const currentDueAt = workflow?.stepDueAt ?? dueAt ?? null;
  const dueBand = currentDueAt ? lateBand(new Date(currentDueAt), now) : 'none';

  // O endereço da tela cheia é o protocolo do relato mais antigo ainda ativo (qualquer um leva
  // à mesma ocorrência); sem relato ativo, o de um cancelado.
  const expandProtocol =
    detail.requests[0]?.protocol ?? detail.cancelledRequests[0]?.protocol ?? null;
  const headerRow = (
    <div className={styles.headerRow}>
      <CategorySquare
        icon={detail.category.icon ?? 'circle-ellipsis'}
        iconGroup={detail.category.iconGroup}
      />
      <div className={styles.titles}>
        <h2 className={styles.title}>{detail.category.name}</h2>
        {detail.address ? <p className={styles.address}>{detail.address}</p> : null}
      </div>
      {/* A gaveta é a prévia: o detalhe completo, com fotos grandes e o histórico, é a tela cheia. */}
      {onExpand && expandProtocol ? (
        <button
          type="button"
          className={styles.close}
          aria-label="Abrir em tela cheia"
          title="Abrir em tela cheia"
          onClick={() => onExpand(expandProtocol)}
        >
          <Maximize2 size={16} />
        </button>
      ) : null}
      {closeButton}
    </div>
  );
  const badges = (
    <div className={styles.badges}>
      <Badge tone={statusTone(detail.status)} icon={<StatusIcon status={detail.status} />}>
        {statusLabel}
      </Badge>
      {hasRisk ? <RiskBadge /> : null}
      {contest ? <ContestedBadge /> : null}
      {currentDueAt ? (
        <Badge
          tone={dueBand === 'late' ? 'warning' : 'subtle'}
          icon={dueBand === 'none' ? <CalendarClock /> : <AlarmClock />}
        >
          {/* Mesma regra das listas: aguardando revisão ou impedida, o prazo é da decisão. */}
          {deadlineFor(detail.activeWorkOrder?.status, deadlineTag(currentDueAt, now))}
        </Badge>
      ) : null}
      {/* Sem prazo na pendência: o painel mostra há quanto tempo ela espera a concessionária. */}
      {detail.status === 'pending_utility' ? (
        <Badge tone="subtle" icon={<Building2 />}>
          {/* A entrada na etapa; sem fluxo carregado, a entrada no status (a regra da lista). */}
          Pendente {formatElapsed(new Date(workflow?.enteredAt ?? detail.statusSince), now)}
        </Badge>
      ) : null}
      <Badge tone="subtle" icon={<Users />}>
        {reportsLabel(detail.requestCount)}
      </Badge>
    </div>
  );
  // Contestada: a reclamação vem antes de tudo, é o motivo de a ocorrência ter voltado (J01).
  const contestCard = contest ? <ContestCard contest={contest} /> : null;
  const activityCard = detail.activeWorkOrder ? (
    <ActivityCard workOrder={detail.activeWorkOrder} now={now} />
  ) : null;
  // Concluída: o resultado vem antes dos relatos (é o que se consulta numa contestação).
  const publicationCard = detail.publication ? (
    <PublicationCard publication={detail.publication} />
  ) : null;
  const reportsSection = (
    <>
      <h3 className={styles.sectionTitle}>Relatos desta ocorrência</h3>
      {/* Com um relato só não há o que separar: sem caixas e sem explicação. */}
      {/* O raio de juntar é configuração da categoria, não situação: vai na ajuda dos relatos
          (como selo no cabeçalho, parecia status). Só na triagem, onde juntar é decisão. */}
      {detail.status === 'triage' || canSeparate ? (
        <p className={styles.sectionHelp}>
          {[
            detail.status === 'triage'
              ? `Relatos da mesma atividade a até ${detail.category.clusterRadiusM} m são sugeridos como esta ocorrência.`
              : null,
            canSeparate
              ? 'Todos entram juntos. Desmarque o relato que for outro problema para separá-lo.'
              : null,
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      ) : null}
      <ul className={styles.reports}>
        {requests.map((request) => (
          <li key={request.id} className={styles.report}>
            {canSeparate ? (
              <span className={styles.checkWrap}>
                <input
                  type="checkbox"
                  className={styles.check}
                  aria-label={`Relato ${request.protocol}`}
                  checked={!unchecked.has(request.id)}
                  onChange={() => toggle(request.id)}
                />
                <Check size={14} className={styles.checkIcon} aria-hidden="true" />
              </span>
            ) : null}
            <ReportThumb url={request.photoUrl} large={page} />
            <div className={styles.reportTexts}>
              <p className={styles.reportText}>{request.description ?? 'Sem observação'}</p>
              <p className={styles.reportMeta}>{reportMeta(request)}</p>
              {/* O que o cidadão informou na abertura: o problema e o formulário da época. */}
              {request.problem || request.answers.length > 0 ? (
                <CitizenAnswers answers={request.answers} problem={request.problem} />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {!expanded && !page && hiddenCount > 0 ? (
        <button type="button" className={styles.link} onClick={() => setExpanded(true)}>
          {moreReportsLabel(hiddenCount)}
        </button>
      ) : null}
      {requests.length === 0 ? (
        <p className={styles.sectionHelp}>
          Nenhum relato ativo: os cidadãos cancelaram os relatos desta ocorrência.
        </p>
      ) : null}
      {detail.cancelledRequests.length > 0 ? (
        <>
          <h3 className={styles.sectionTitle}>Cancelados pelo cidadão</h3>
          <ul className={styles.reports}>
            {detail.cancelledRequests.map((request) => (
              <li key={request.protocol} className={`${styles.report} ${styles.reportCancelled}`}>
                <span className={`${styles.thumb} ${styles.thumbEmpty}`} aria-hidden="true">
                  <CircleSlash size={20} />
                </span>
                <div className={styles.reportTexts}>
                  <p className={styles.reportText}>{request.description ?? 'Sem observação'}</p>
                  <p className={styles.reportMeta}>
                    {`${request.protocol} · aberto em ${formatDayMonth(
                      new Date(request.createdAt),
                    )} · cancelado em ${formatDayMonth(new Date(request.cancelledAt))}`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      {suggestions.map((suggestion, index) => (
        <section
          key={suggestion.occurrenceId}
          ref={index === 0 ? suggestionRef : undefined}
          className={styles.suggestion}
          tabIndex={index === 0 ? -1 : undefined}
          aria-labelledby={index === 0 ? `${suggestionTitleId}-${index}` : undefined}
        >
          <div className={styles.suggestionTitle}>
            <Merge size={18} aria-hidden="true" />
            <h4 id={`${suggestionTitleId}-${index}`}>
              {suggestionTitle(suggestion.requestCount, suggestion.distanceM)}
            </h4>
          </div>
          <p className={styles.suggestionText}>
            {[
              suggestion.protocol,
              suggestion.categoryName,
              suggestion.description ? `"${suggestion.description}"` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {mergingWith === suggestion.occurrenceId ? (
            <p className={styles.suggestionPending}>
              Juntando em instantes. Para cancelar, use Desfazer no aviso.
            </p>
          ) : (
            <div className={styles.suggestionActions}>
              {/* O botão diz para onde vão os relatos: fica a que já tem atividade (senão,
                  esta). Em contorno, para não disputar com a ação principal da gaveta. */}
              <Button
                variant="warning-outline"
                size="sm"
                disabled={busy}
                onClick={() => void merge(suggestion.occurrenceId)}
              >
                {suggestion.suggestedStays
                  ? `Levar os relatos para a ${suggestion.protocol}`
                  : `Trazer os relatos da ${suggestion.protocol} para cá`}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run({
                    kind: 'dismiss',
                    occurrenceId,
                    otherOccurrenceId: suggestion.occurrenceId,
                  })
                }
              >
                É outro problema
              </Button>
            </div>
          )}
        </section>
      ))}

      {/* Selecionar próximos depois dos relatos e da sugestão: acima deles, a 1024 ele tomava o
          espaço entre o cabeçalho e o rodapé e os relatos (o que decide) só apareciam rolando. */}
      {onSelectNearby && detail.status === 'triage' ? (
        <NearbySelect occurrenceId={detail.id} onSelect={onSelectNearby} />
      ) : null}

      {/* Trabalho de campo que chegou depois de uma mudança na atividade (#22). */}
      <FieldReports occurrenceId={occurrenceId} reports={detail.fieldReports} />
    </>
  );
  // O andamento vem depois: os relatos são o que o gestor lê para decidir.
  const workflowSection = workflow ? (
    <section className={wfStyles.box} aria-label="Andamento no fluxo">
      <div className={wfStyles.top}>
        <div>
          {/* O nome do fluxo só diz algo quando não é o padrão (é configuração). */}
          {isDefaultWorkflowName(workflow.workflowName) ? null : (
            <div className={wfStyles.wfName}>{workflow.workflowName}</div>
          )}
          <div className={wfStyles.stepTitle}>{workflow.currentStep.name}</div>
        </div>
        {/* Onde está, na língua do gestor (não "Análise/Campo"). Rótulo, não alerta: o âmbar
            fica para atraso e impedimento. */}
        <Badge tone="muted">{STEP_WHERE_LABELS[workflow.currentStep.stepType]}</Badge>
      </div>
      <div className={wfStyles.meta}>
        {workflow.currentStep.departmentName ? (
          <Badge tone="subtle">Secretaria: {workflow.currentStep.departmentName}</Badge>
        ) : null}
      </div>
      <div className={wfStyles.inlineActions}>
        <button
          type="button"
          className={wfStyles.linkBtn}
          onClick={() => setDialog({ kind: 'diagram' })}
        >
          <ListOrdered size={14} aria-hidden="true" />
          Ver etapas do fluxo
        </button>
        {workflow.closedAt === null ? (
          <button
            type="button"
            className={wfStyles.linkBtn}
            onClick={() => setDialog({ kind: 'reclassify' })}
          >
            <Tags size={14} aria-hidden="true" />
            Reclassificar
          </button>
        ) : null}
        {workflow.history.length > 0 ? (
          <button
            type="button"
            className={wfStyles.linkBtn}
            aria-expanded={showHistory}
            onClick={() => setShowHistory((v) => !v)}
          >
            {showHistory ? 'Ocultar histórico' : `Histórico de etapas (${workflow.history.length})`}
          </button>
        ) : null}
      </div>
      {showHistory ? <StepTimeline history={workflow.history} /> : null}
    </section>
  ) : null;

  const footer = (() => {
    // Reatribuir e reagendar do fluxo já estão nos botões próprios, com o formulário certo.
    const dynamicTransitions = (workflow?.availableTransitions ?? []).filter(
      (t) => !(redirectable && (t.key === 'reatribuir' || t.key === 'reagendar')),
    );
    const redirectRow = redirectable ? (
      <div className={styles.footerRow}>
        <Button
          variant="secondary"
          size="md"
          className={styles.grow}
          icon={<Users size={16} />}
          disabled={busy}
          onClick={() => setDialog({ kind: 'reassign' })}
        >
          Reatribuir
        </Button>
        <Button
          variant="secondary"
          size="md"
          className={styles.grow}
          icon={<CalendarClock size={16} />}
          disabled={busy}
          onClick={() => setDialog({ kind: 'reschedule' })}
        >
          Mudar prazo
        </Button>
      </div>
    ) : null;
    const hasCustomTransitions = dynamicTransitions.some(
      (t) => !(inTriage && (t.key === 'atribuir' || t.key === 'recusar')),
    );
    // Impedimento: uma interface só para a decisão, a aba Impedimentos (com o relato do
    // agente e as opções do fluxo). A gaveta leva até ela em vez de repetir os botões.
    const impeded = detail.activeWorkOrder?.status === 'impeded' ? detail.activeWorkOrder : null;
    if (impeded) {
      const ImpedimentIcon = REASON_ICONS[impeded.impedimentReason ?? 'other'];
      return (
        <footer className={styles.footer}>
          {/* Equipe e situação já estão no cartão "Atividade": aqui só o motivo e a espera. */}
          {/* O motivo e a espera antes de abrir a decisão: dá para priorizar daqui. */}
          <p className={styles.impediment}>
            <ImpedimentIcon size={16} aria-hidden="true" />
            <span>
              {impeded.impedimentReason
                ? IMPEDIMENT_REASON_LABELS[impeded.impedimentReason]
                : 'Motivo não informado'}
              <span className={styles.impedimentWait}>
                {` · impedida há ${formatElapsedShort(new Date(impeded.statusSince), now)}`}
              </span>
            </span>
          </p>
          <Button
            fullWidth
            icon={<ArrowRight size={18} />}
            onClick={() => void navigate(`/impedimentos?atividade=${impeded.id}`)}
          >
            Decidir o próximo passo
          </Button>
        </footer>
      );
    }
    // Serviço concluído: a decisão (publicar ou devolver) é na aba Revisão, onde ficam as
    // fotos marcadas, o texto para o cidadão e o aviso de "sem foto". Sem atalho aqui.
    const inReview =
      detail.activeWorkOrder?.status === 'awaiting_review' ? detail.activeWorkOrder : null;
    if (inReview) {
      return (
        <footer className={styles.footer}>
          {/* Equipe e situação já estão no cartão "Atividade". */}
          <Button
            fullWidth
            icon={<ArrowRight size={18} />}
            onClick={() => void navigate(`/revisao?atividade=${inReview.id}`)}
          >
            Revisar o serviço
          </Button>
        </footer>
      );
    }
    // O botão principal é a primeira transição que avança (não a primeira da lista, que
    // pode ser recusar ou devolver). Com a equipe em campo (atividade aberta), nenhuma: mudar
    // de etapa é desvio, não o próximo passo esperado (decisão de 2026-12-26).
    const fieldWorkOpen =
      active !== null &&
      (active.status === 'assigned' ||
        active.status === 'in_execution' ||
        active.status === 'rework_requested' ||
        active.status === 'impeded');
    const primaryId = fieldWorkOpen
      ? undefined
      : dynamicTransitions.find(
          (transition) => !isRefusal(transition) && transition.toStepType !== 'final',
        )?.id;
    // Recusar vai por último, abaixo do que resolve (atribuir, reatribuir, mudar prazo,
    // avançar). Na triagem é decisão comum e mantém a caixa vermelha; fora dela é exceção,
    // sem caixa.
    const quietRefusal = !inTriage;
    const refusals = dynamicTransitions.filter(isRefusal);
    const forward = dynamicTransitions.filter((t) => !isRefusal(t));
    // Rodapé com uma ação à vista (Reatribuir/Mudar prazo, Atribuir ou a transição principal):
    // as outras idas do fluxo vão para "Outros caminhos". Três botões de largura total
    // tomavam ~1/4 da gaveta, e "Pendente da concessionária" pesava como Reatribuir em
    // qualquer categoria. Sem nada à vista, as idas ficam como botões.
    const hasVisibleAction =
      redirectRow !== null || Boolean(workflow?.needsFieldAssignment) || primaryId !== undefined;
    const shownTransitions = hasVisibleAction ? forward.filter((t) => t.id === primaryId) : forward;
    const otherTransitions = hasVisibleAction ? forward.filter((t) => t.id !== primaryId) : [];
    const openTransition = (transition: (typeof dynamicTransitions)[number]) =>
      setDialog(
        isRefusal(transition) ? { kind: 'reject', transition } : { kind: 'transition', transition },
      );
    const runTransition = (transition: AvailableWorkflowTransition) => {
      if (!transitionBlocked(transition)) openTransition(transition);
    };
    // As dicas do que bloqueia ficam logo abaixo do botão principal (Atribuir ou a transição).
    const blockHints = (
      <>
        {inTriage && hasUnchecked ? (
          <p id={hintId} className={styles.hint}>
            Separe os relatos desmarcados antes de atribuir.
          </p>
        ) : null}
        {suggestionHintNode}
      </>
    );
    if (hasCustomTransitions) {
      return (
        <footer className={styles.footer}>
          {redirectRow}
          {workflow?.needsFieldAssignment ? (
            <Button
              fullWidth
              icon={<UserCheck size={18} />}
              disabled={hasUnchecked || busy}
              aria-disabled={suggestionBlocked || undefined}
              aria-describedby={assignDescribedBy}
              onClick={assign}
            >
              Atribuir a uma equipe
            </Button>
          ) : null}
          {workflow?.needsFieldAssignment ? blockHints : null}
          <div className={wfStyles.transitions}>
            {shownTransitions.map((transition) => (
              <Button
                key={transition.id}
                variant={
                  isRefusal(transition)
                    ? quietRefusal
                      ? 'danger-text'
                      : 'danger-outline'
                    : transition.id === primaryId
                      ? 'primary'
                      : 'secondary'
                }
                size="md"
                fullWidth={!(quietRefusal && isRefusal(transition))}
                className={quietRefusal && isRefusal(transition) ? styles.quietRefusal : undefined}
                icon={<TransitionIcon transition={transition} />}
                disabled={busy || (inTriage && hasUnchecked)}
                aria-disabled={transitionBlocked(transition) || undefined}
                aria-describedby={transitionDescribedBy(transition)}
                onClick={() => runTransition(transition)}
              >
                {transition.label}
              </Button>
            ))}
            {workflow?.needsFieldAssignment ? null : blockHints}
            {/* "Outros caminhos" e Recusar dividem a linha: o rodapé não cresce com o fluxo. */}
            {otherTransitions.length + refusals.length > 0 ? (
              <div className={styles.footerRow}>
                {otherTransitions.length === 1 ? (
                  // Um caminho só: o botão com o nome dele, sem o menu de um item (A267).
                  // Fica na linha de baixo, meia largura, com o peso de antes (A208).
                  <Button
                    variant="secondary"
                    size="md"
                    className={styles.grow}
                    icon={<TransitionIcon transition={otherTransitions[0]!} />}
                    disabled={busy || (inTriage && hasUnchecked)}
                    aria-disabled={transitionBlocked(otherTransitions[0]!) || undefined}
                    aria-describedby={transitionDescribedBy(otherTransitions[0]!)}
                    onClick={() => runTransition(otherTransitions[0]!)}
                    aria-label={
                      shortTransitionLabel(otherTransitions[0]!.label) !==
                      otherTransitions[0]!.label
                        ? otherTransitions[0]!.label
                        : undefined
                    }
                  >
                    {shortTransitionLabel(otherTransitions[0]!.label)}
                  </Button>
                ) : otherTransitions.length > 1 ? (
                  <RowMenu
                    label="ocorrência"
                    buttonLabel="Outros caminhos"
                    showLabel
                    placement="up"
                    items={otherTransitions.map((transition) => ({
                      label: transition.label,
                      disabled: transitionBlocked(transition),
                      onSelect: () => {
                        if (!busy && !(inTriage && hasUnchecked)) openTransition(transition);
                      },
                    }))}
                  />
                ) : null}
                {refusals.map((transition) => (
                  <Button
                    key={transition.id}
                    variant={quietRefusal ? 'danger-text' : 'danger-outline'}
                    size="md"
                    className={quietRefusal ? styles.quietRefusal : styles.grow}
                    icon={<TransitionIcon transition={transition} />}
                    disabled={busy || (inTriage && hasUnchecked)}
                    onClick={() => openTransition(transition)}
                  >
                    {transition.label}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>
          {inTriage && hasUnchecked ? (
            <Button
              variant="secondary"
              size="md"
              fullWidth
              icon={<Split size={16} />}
              disabled={!canSplit || busy}
              onClick={() => setDialog({ kind: 'split' })}
            >
              Separar desmarcados
            </Button>
          ) : null}
        </footer>
      );
    }

    if (inTriage) {
      return (
        <footer className={styles.footer}>
          <Button
            fullWidth
            icon={<UserCheck size={18} />}
            disabled={hasUnchecked}
            aria-disabled={suggestionBlocked || undefined}
            aria-describedby={assignDescribedBy}
            onClick={assign}
          >
            Atribuir a uma equipe
          </Button>
          {blockHints}
          <div className={styles.footerRow}>
            {/* "Separar" só aparece quando há relato desmarcado: desativado, era peso morto. */}
            {hasUnchecked ? (
              <Button
                variant="secondary"
                size="md"
                className={styles.grow}
                icon={<Split size={16} />}
                disabled={!canSplit || busy}
                onClick={() => setDialog({ kind: 'split' })}
              >
                Separar desmarcados
              </Button>
            ) : null}
            <Button
              variant="danger-outline"
              size="md"
              className={styles.grow}
              icon={<CircleX size={16} />}
              disabled={busy}
              onClick={() => setDialog({ kind: 'reject' })}
            >
              Recusar
            </Button>
          </div>
        </footer>
      );
    }

    if (inProgress) {
      return (
        <footer className={styles.footer}>
          {/* Com atividade, equipe e situação estão no cartão "Atividade", não aqui. */}
          {detail.activeWorkOrder ? null : workflow?.needsFieldAssignment ? (
            <>
              <Button
                fullWidth
                icon={<UserCheck size={18} />}
                disabled={busy}
                aria-disabled={suggestionBlocked || undefined}
                aria-describedby={suggestionBlocked ? suggestionHintId : undefined}
                onClick={assign}
              >
                Atribuir a uma equipe
              </Button>
              {suggestionHintNode}
            </>
          ) : null}
          {redirectRow}
          <Button
            variant="danger-text"
            size="md"
            className={styles.quietRefusal}
            icon={<CircleX size={16} />}
            disabled={busy}
            onClick={() => setDialog({ kind: 'reject' })}
          >
            Recusar
          </Button>
        </footer>
      );
    }

    return null;
  })();

  const dialogs = (
    <>
      {dialog?.kind === 'split' ? (
        <SplitDialog
          count={uncheckedIds.length}
          pending={busy}
          onCancel={() => setDialog(null)}
          onConfirm={() => void run({ kind: 'split', occurrenceId, requestIds: uncheckedIds })}
        />
      ) : null}
      {dialog?.kind === 'reject' ? (
        <RejectDialog
          detail={detail}
          teamName={detail.activeWorkOrder?.teamName ?? null}
          pending={busy}
          onCancel={() => setDialog(null)}
          onConfirm={(reason) => {
            const transition = dialog.transition;
            void run(
              transition
                ? {
                    kind: 'transition',
                    occurrenceId,
                    body: { transition: transition.key, reason },
                    label: transition.label,
                  }
                : { kind: 'reject', occurrenceId, reason },
            );
          }}
        />
      ) : null}
      {dialog?.kind === 'reassign' && redirectable ? (
        <AssignDialog
          occurrence={detail}
          reassign={{
            workOrderId: redirectable.id,
            status: redirectable.status,
            teamId: redirectable.teamId,
            teamName: redirectable.teamName,
            instructions: redirectable.managerInstructions,
            route: redirectable.route,
          }}
          onClose={() => setDialog(null)}
          onAssigned={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'reschedule' && redirectable ? (
        <RescheduleDialog
          occurrence={detail}
          workOrder={redirectable}
          stepDays={
            (workflow?.currentStep.stepType === 'field' ? workflow.currentStep.slaDays : null) ??
            detail.category.defaultDeadlineDays
          }
          pending={busy}
          onCancel={() => setDialog(null)}
          onConfirm={(dueDate) =>
            void run({
              kind: 'reschedule',
              occurrenceId,
              workOrderId: redirectable.id,
              expectedStatus: redirectable.status,
              dueDate,
            })
          }
        />
      ) : null}
      {dialog?.kind === 'diagram' && workflow ? (
        <WorkflowStepsDialog
          workflow={workflow}
          occurrenceLabel={[detail.category.name, detail.address].filter(Boolean).join(' · ')}
          currentDeadline={
            currentDueAt
              ? deadlineFor(detail.activeWorkOrder?.status, deadlineTag(currentDueAt, now))
              : null
          }
          currentLate={dueBand}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'reclassify' ? (
        <ReclassifyDialog
          detail={detail}
          workflow={workflow ?? null}
          pending={busy}
          onCancel={() => setDialog(null)}
          onConfirm={(categoryId, reason) =>
            void run({ kind: 'reclassify', occurrenceId, categoryId, reason })
          }
        />
      ) : null}
      {dialog?.kind === 'transition' ? (
        <TransitionDialog
          detail={detail}
          transition={dialog.transition}
          pending={busy}
          onCancel={() => setDialog(null)}
          suggestedInstructions={contest ? contestInstructions(contest) : undefined}
          onConfirm={(body) =>
            void run({
              kind: 'transition',
              occurrenceId,
              body,
              label: dialog.transition.label,
            })
          }
        />
      ) : null}
    </>
  );

  if (page) {
    return (
      // O título (atividade, protocolo e endereço) fica na barra da página, com o Voltar.
      <article className={styles.page} aria-label="Detalhe da ocorrência">
        <div className={styles.pageGrid}>
          {/* Situação e ações sempre à vista: a coluna fica presa no topo ao rolar os relatos. Vem
              antes no DOM: numa coluna só (tablet, celular), elas aparecem antes dos relatos. */}
          <div className={styles.pageSide}>
            <section className={styles.sideCard} aria-label="Situação e ações">
              {badges}
              {footer}
            </section>
            {activityCard}
            {workflowSection}
          </div>
          <div className={styles.pageMain}>
            {contestCard}
            {publicationCard}
            {reportsSection}
          </div>
        </div>
        {dialogs}
        <p aria-live="polite" className={styles.srOnly}>
          {releaseMessage}
        </p>
      </article>
    );
  }

  return (
    <aside className={styles.panel} aria-label="Painel da ocorrência">
      <header className={styles.header}>
        {headerRow}
        {badges}
      </header>

      <div className={styles.content}>
        {/* A atividade da equipe vem primeiro: é o que está acontecendo (equipe, prazo combinado,
            roteiro) e o que Reatribuir e Mudar prazo, no rodapé, alteram. Embaixo dos relatos, o
            rodapé a cortava a 1440×900. */}
        {contestCard}
        {activityCard}
        {publicationCard}
        {reportsSection}
        {workflowSection}
      </div>

      {footer}
      {dialogs}
      <p aria-live="polite" className={styles.srOnly}>
        {releaseMessage}
      </p>
    </aside>
  );
}

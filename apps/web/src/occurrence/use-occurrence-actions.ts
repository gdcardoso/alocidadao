import { ApiError } from '@alocidadao/api-client';
import type {
  CreateRouteBody,
  CreateRouteResponse,
  OccurrenceDetail,
  RouteError,
  RedirectableWorkOrderStatus,
  WorkflowTransitionBody,
} from '@alocidadao/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { formatDayMonth } from '../format/date';
import { actionFailedMessage } from '../work/action-errors';
import { useSession } from '../session/SessionProvider';
import { panelCountsKey } from '../shell/use-panel';
import { useToast } from '../ui/Toast';
import { withTeam } from '../format/team';

/** Chave do detalhe da ocorrência (painel do ponto). */
export const occurrenceKey = (id: string) => ['occurrence', id] as const;
/** Chave do estado de workflow da ocorrência. */
export const occurrenceWorkflowKey = (id: string) => ['occurrence-workflow', id] as const;

export type OccurrenceAction =
  | { kind: 'merge'; occurrenceId: string; otherOccurrenceId: string }
  | { kind: 'dismiss'; occurrenceId: string; otherOccurrenceId: string }
  | { kind: 'split'; occurrenceId: string; requestIds: string[] }
  | { kind: 'reject'; occurrenceId: string; reason: string }
  | {
      kind: 'assign';
      occurrenceId: string;
      teamId: string;
      teamName: string;
      dueDate: string;
      instructions: string | null;
    }
  | {
      kind: 'reassign';
      occurrenceId: string;
      workOrderId: string;
      /** Status que a gaveta mostrava: mudou no meio tempo, a API recusa (409). */
      expectedStatus: RedirectableWorkOrderStatus;
      teamId: string;
      teamName: string;
      dueDate: string;
      instructions: string | null;
    }
  | {
      kind: 'reschedule';
      occurrenceId: string;
      workOrderId: string;
      expectedStatus: RedirectableWorkOrderStatus;
      dueDate: string;
    }
  | {
      kind: 'transition';
      occurrenceId: string;
      body: WorkflowTransitionBody;
      label: string;
    }
  | {
      kind: 'reclassify';
      occurrenceId: string;
      categoryId: string;
      reason: string | null;
    };

export type OccurrenceActionResult =
  | { kind: 'merge'; survivorId: string }
  | { kind: 'dismiss' }
  | { kind: 'split'; newOccurrenceId: string }
  | { kind: 'reject' }
  | { kind: 'assign'; workOrderId: string }
  | { kind: 'reassign'; workOrderId: string }
  | { kind: 'reschedule' }
  | { kind: 'transition'; currentStepName: string; workOrderId: string | null }
  | { kind: 'reclassify'; workflowChanged: boolean; currentStepName: string };

/**
 * Desfecho de uma ação: `done` deu certo; `stale` a ocorrência mudou (ou sumiu) e os dados
 * foram recarregados; `failed` falha de rede ou erro inesperado, para tentar de novo.
 */
export type ActionOutcome =
  { status: 'done'; result: OccurrenceActionResult } | { status: 'stale' } | { status: 'failed' };

/** Tempo para desfazer uma ação adiada (juntar), antes de ela ir para a API. */
/**
 * Aviso de uma transição do fluxo: o que foi feito (o rótulo do botão) e onde a ocorrência está.
 * "Movida para Recusada." soava como máquina; a etapa vai entre aspas, como nome (J08).
 */
export function transitionNotice(label: string, stepName: string): string {
  return `${label}: feito. A ocorrência está na etapa “${stepName}”.`;
}

export const UNDO_WINDOW_MS = 8000;

export const OCCURRENCE_CHANGED_MESSAGE = 'Esta ocorrência mudou. Atualizamos o painel.';
/**
 * Link para uma ocorrência que nunca abriu aqui (compartilhada, antiga, de outra secretaria):
 * "mudou" era falso, nada tinha sido mostrado antes (A330).
 */
export const OCCURRENCE_OUT_OF_REACH_MESSAGE =
  'Esta ocorrência não está no seu alcance: pode ter sido juntada a outra ou passado para outra secretaria.';
export const BOTH_HAVE_WORK_ORDERS_MESSAGE =
  'As duas ocorrências têm atividade em andamento. Cancele uma antes de juntar.';

/** Aviso quando a API recusa por relato parecido sem decisão (#50). */
export const MERGE_SUGGESTION_PENDING_MESSAGE =
  'Há um relato parecido sem decisão. Decida antes de atribuir.';

/** Código do corpo de um `ApiError`, ou undefined. */
export function errorCode(error: unknown): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const body = error.body as { code?: unknown } | null;
  return typeof body?.code === 'string' ? body.code : undefined;
}

/** O que não aconteceu quando a ação falha: a pessoa sabe que nada foi aplicado. */
function notDone(action: OccurrenceAction): string {
  switch (action.kind) {
    case 'merge':
      return 'Os relatos não foram juntados.';
    case 'dismiss':
      return 'A sugestão não foi descartada.';
    case 'split':
      return 'Os relatos não foram separados.';
    case 'reject':
      return 'A ocorrência não foi recusada.';
    case 'assign':
      return 'A ocorrência não foi atribuída.';
    case 'reassign':
      return 'A atividade não foi reatribuída.';
    case 'reschedule':
      return 'O prazo não foi mudado.';
    case 'transition':
      return `"${action.label}" não foi feito.`;
    case 'reclassify':
      return 'A atividade não foi alterada.';
  }
}

function splitNotice(count: number): string {
  return count === 1
    ? '1 relato separado em uma nova ocorrência.'
    : `${count} relatos separados em uma nova ocorrência.`;
}

/**
 * Ações do painel do ponto (juntar, "é outro problema", separar, recusar e atribuir). Depois de cada
 * uma, recarrega o detalhe, o mapa (`['occurrences']`), a triagem (`['triage']`) e os
 * contadores do menu, e mostra o aviso das decisões.
 */
export function useOccurrenceActions(tenantId: string) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();

  const mutation = useMutation({
    mutationFn: async (action: OccurrenceAction): Promise<OccurrenceActionResult> => {
      const { occurrenceId: id } = action;
      switch (action.kind) {
        case 'merge': {
          const body = { otherOccurrenceId: action.otherOccurrenceId };
          const { survivorId } = await session.withAuth(() => api.panelMerge(tenantId, id, body));
          return { kind: 'merge', survivorId };
        }
        case 'dismiss': {
          const body = { otherOccurrenceId: action.otherOccurrenceId };
          await session.withAuth(() => api.panelDismissSuggestion(tenantId, id, body));
          return { kind: 'dismiss' };
        }
        case 'split': {
          const body = { requestIds: action.requestIds };
          const { newOccurrenceId } = await session.withAuth(() =>
            api.panelSplit(tenantId, id, body),
          );
          return { kind: 'split', newOccurrenceId };
        }
        case 'reject':
          await session.withAuth(() =>
            api.panelReject(tenantId, id, { reason: action.reason.trim() }),
          );
          return { kind: 'reject' };
        case 'assign': {
          const body = {
            teamId: action.teamId,
            dueDate: action.dueDate,
            instructions: action.instructions,
          };
          const { workOrderId } = await session.withAuth(() => api.panelAssign(tenantId, id, body));
          return { kind: 'assign', workOrderId };
        }
        case 'reassign': {
          const body = {
            teamId: action.teamId,
            dueDate: action.dueDate,
            instructions: action.instructions,
            expectedStatus: action.expectedStatus,
          };
          const { workOrderId } = await session.withAuth(() =>
            api.panelReassign(tenantId, action.workOrderId, body),
          );
          return { kind: 'reassign', workOrderId };
        }
        case 'reschedule': {
          const body = { dueDate: action.dueDate, expectedStatus: action.expectedStatus };
          await session.withAuth(() => api.panelReschedule(tenantId, action.workOrderId, body));
          return { kind: 'reschedule' };
        }
        case 'transition': {
          const res = await session.withAuth(() =>
            api.panelExecuteWorkflowTransition(tenantId, id, action.body),
          );
          return {
            kind: 'transition',
            currentStepName: res.currentStepName,
            workOrderId: res.workOrderId,
          };
        }
        case 'reclassify': {
          const res = await session.withAuth(() =>
            api.panelReclassifyOccurrence(tenantId, id, {
              categoryId: action.categoryId,
              ...(action.reason ? { reason: action.reason } : {}),
            }),
          );
          return {
            kind: 'reclassify',
            workflowChanged: res.workflowChanged,
            currentStepName: res.currentStepName,
          };
        }
      }
    },
  });

  async function refresh(action: OccurrenceAction, result?: OccurrenceActionResult) {
    const ids = [action.occurrenceId];
    if (action.kind === 'merge' || action.kind === 'dismiss') ids.push(action.otherOccurrenceId);
    // A juntada some (404): marca o detalhe dela como velho sem buscar de novo, enquanto o painel
    // passa para a que ficou (sem isso, a busca dela fecharia o painel com o aviso).
    const absorbed = result?.kind === 'merge' ? ids.filter((id) => id !== result.survivorId) : [];
    await Promise.all([
      ...ids.map((id) =>
        queryClient.invalidateQueries({
          queryKey: occurrenceKey(id),
          refetchType: absorbed.includes(id) ? 'none' : 'active',
        }),
      ),
      ...ids.map((id) =>
        queryClient.invalidateQueries({
          queryKey: occurrenceWorkflowKey(id),
          refetchType: absorbed.includes(id) ? 'none' : 'active',
        }),
      ),
      queryClient.invalidateQueries({ queryKey: ['occurrences'] }),
      queryClient.invalidateQueries({ queryKey: ['station-queue'] }),
      queryClient.invalidateQueries({ queryKey: ['triage'] }),
      queryClient.invalidateQueries({ queryKey: ['in-progress'] }),
      queryClient.invalidateQueries({ queryKey: ['utility-pending'] }),
      queryClient.invalidateQueries({ queryKey: ['requests'] }),
      queryClient.invalidateQueries({ queryKey: panelCountsKey(tenantId) }),
    ]);
  }

  async function run(action: OccurrenceAction): Promise<ActionOutcome> {
    let result: OccurrenceActionResult;
    try {
      result = await mutation.mutateAsync(action);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'not_a_member') return { status: 'failed' }; // o painel troca de página
      if (
        code === 'occurrence_unavailable' ||
        code === 'occurrence_not_found' ||
        code === 'work_order_unavailable' ||
        code === 'work_order_not_found' ||
        code === 'transition_not_available'
      ) {
        toast.show(OCCURRENCE_CHANGED_MESSAGE);
        void refresh(action);
        return { status: 'stale' };
      }
      if (code === 'merge_suggestion_pending') {
        // Um relato parecido surgiu depois de a tela abrir (#50): a nova leitura traz o bloco
        // de sugestão, e os botões ficam bloqueados até a decisão.
        toast.show(MERGE_SUGGESTION_PENDING_MESSAGE);
        void refresh(action);
        return { status: 'stale' };
      }
      if (code === 'forbidden_transition') {
        toast.show('Você não tem permissão para executar esta transição nesta secretaria.');
        return { status: 'failed' };
      }
      if (code === 'photo_not_found') {
        toast.show('Uma das fotos não chegou ao servidor. Remova e anexe de novo.');
        return { status: 'failed' };
      }
      if (code === 'both_have_work_orders') {
        toast.show(BOTH_HAVE_WORK_ORDERS_MESSAGE);
        return { status: 'failed' };
      }
      toast.show(actionFailedMessage(notDone(action), error));
      return { status: 'failed' };
    }

    if (result.kind === 'dismiss' && action.kind === 'dismiss') {
      // A sugestão some na hora; a nova leitura confirma.
      queryClient.setQueryData(
        occurrenceKey(action.occurrenceId),
        (current: OccurrenceDetail | undefined) =>
          current && {
            ...current,
            suggestions: current.suggestions.filter(
              (item) => item.occurrenceId !== action.otherOccurrenceId,
            ),
          },
      );
    }
    if (result.kind === 'merge') toast.show('Relatos juntados a esta ocorrência.');
    if (result.kind === 'split' && action.kind === 'split') {
      toast.show(splitNotice(action.requestIds.length));
    }
    if (result.kind === 'reject') toast.show('Ocorrência recusada.');
    if (result.kind === 'assign' && action.kind === 'assign') {
      toast.show(`Atribuída ${withTeam(action.teamName, 'a')}.`);
    }
    if (result.kind === 'reassign' && action.kind === 'reassign') {
      toast.show(`Reatribuída ${withTeam(action.teamName, 'a')}.`);
    }
    if (action.kind === 'reschedule') {
      toast.show(
        `Prazo mudado para ${formatDayMonth(new Date(`${action.dueDate}T12:00:00-03:00`))}.`,
      );
    }
    if (result.kind === 'transition' && action.kind === 'transition') {
      toast.show(transitionNotice(action.label, result.currentStepName));
    }
    if (result.kind === 'reclassify') {
      toast.show(
        result.workflowChanged
          ? `Atividade alterada. Novo fluxo iniciado em ${result.currentStepName}.`
          : 'Atividade atualizada.',
      );
    }
    void refresh(action, result);
    return { status: 'done', result };
  }

  /**
   * Adia a ação por `UNDO_WINDOW_MS`, com `Desfazer` no aviso. Se ninguém desfaz, ela roda no
   * fim do tempo (ou antes, se outro aviso toma o lugar). Resolve com `undone` ou com o desfecho.
   */
  function runDeferred(
    action: OccurrenceAction,
    pendingText: string,
    undoneText: string,
  ): Promise<ActionOutcome | { status: 'undone' }> {
    return new Promise((resolve) => {
      toast.show(pendingText, {
        durationMs: UNDO_WINDOW_MS,
        action: {
          label: 'Desfazer',
          onClick: () => {
            toast.show(undoneText);
            resolve({ status: 'undone' });
          },
        },
        onExpire: () => void run(action).then(resolve),
      });
    });
  }

  /**
   * Atribui várias ocorrências do mesmo posto à mesma equipe, uma de cada vez. Conta as que
   * saíram da triagem no meio do caminho (`skipped`) à parte das falhas de rede (`failed`).
   */
  async function assignMany(
    occurrenceIds: readonly string[],
    body: { teamId: string; dueDate: string; instructions: string | null },
  ): Promise<{ done: number; skipped: number; blocked: number; failed: number }> {
    const counts = { done: 0, skipped: 0, blocked: 0, failed: 0 };
    for (const id of occurrenceIds) {
      try {
        await session.withAuth(() => api.panelAssign(tenantId, id, body));
        counts.done += 1;
      } catch (error) {
        const code = errorCode(error);
        if (code === 'occurrence_unavailable' || code === 'occurrence_not_found') {
          counts.skipped += 1;
        } else if (code === 'merge_suggestion_pending') {
          // Um relato parecido surgiu depois da seleção (#50): fica na triagem para decidir.
          counts.blocked += 1;
        } else {
          counts.failed += 1;
          if (code === 'not_a_member') break; // o painel troca de página
        }
      }
    }
    await Promise.all(
      occurrenceIds.map((id) => queryClient.invalidateQueries({ queryKey: occurrenceKey(id) })),
    );
    const [first] = occurrenceIds;
    if (first) {
      await refresh({
        kind: 'assign',
        occurrenceId: first,
        teamId: body.teamId,
        teamName: '',
        dueDate: body.dueDate,
        instructions: body.instructions,
      });
    }
    return counts;
  }

  /**
   * Cria o roteiro (#13) e atualiza as filas. Recusa com 409 devolve os relatos que mudaram de
   * situação; os demais erros, só o código.
   */
  async function createRoute(
    body: CreateRouteBody,
  ): Promise<
    | { ok: true; result: CreateRouteResponse }
    | { ok: false; code: string | undefined; unavailable: string[] }
  > {
    try {
      const result = await session.withAuth(() => api.panelCreateRoute(tenantId, body));
      await Promise.all([
        ...body.stops.map((id) => queryClient.invalidateQueries({ queryKey: occurrenceKey(id) })),
        queryClient.invalidateQueries({ queryKey: ['triage'] }),
        queryClient.invalidateQueries({ queryKey: ['in-progress'] }),
        queryClient.invalidateQueries({ queryKey: ['occurrences'] }),
        queryClient.invalidateQueries({ queryKey: ['routes'] }),
        queryClient.invalidateQueries({ queryKey: panelCountsKey(tenantId) }),
      ]);
      return { ok: true, result };
    } catch (error) {
      // Os relatos que mudaram de situação saem da fila na hora.
      void queryClient.invalidateQueries({ queryKey: ['triage'] });
      const refusal = error instanceof ApiError ? (error.body as RouteError | null) : null;
      return {
        ok: false,
        code: errorCode(error),
        unavailable: refusal?.unavailable?.map((stop) => stop.occurrenceId) ?? [],
      };
    }
  }

  return { run, runDeferred, assignMany, createRoute, pending: mutation.isPending };
}

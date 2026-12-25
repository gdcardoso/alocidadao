import { ApiError } from '@alocidadao/api-client';
import { routeProgressText, type RouteDetail, type RouteStop } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { useNow } from '../format/use-now';
import { withTeam } from '../format/team';
import { SelectionMap } from '../map/SelectionMap';
import { OccurrenceDrawer } from '../occurrence/OccurrenceDrawer';
import { errorCode, occurrenceKey } from '../occurrence/use-occurrence-actions';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { CardMeta } from '../ui/CardMeta';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { LoadError } from '../ui/LoadError';
import { RiskBadge } from '../ui/RiskBadge';
import { useToast } from '../ui/Toast';
import { TopBar } from '../ui/TopBar';
import listStyles from '../lists/Lists.module.css';
import styles from './RouteDetailPage.module.css';
import { routeKey, routesKey } from './route-keys';
import { RouteDue } from './RouteDue';
import { moveStop } from './route-draft';
import {
  pendingIds,
  reconcileOrder,
  STOP_TONE,
  stopStateText,
  withPendingOrder,
} from './route-view';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Detalhe do roteiro (#13): paradas em ordem, trajeto no mapa, reordenar e tirar parada. */
export function RouteDetailPage() {
  const { id = '' } = useParams();
  const routeId = UUID.test(id) ? id : null;
  const { tenantId } = usePanel();
  const { session } = useSession();
  const navigate = useNavigate();
  const now = useNow();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [, setParams] = useSearchParams();
  // Nova ordem das pendentes, enquanto não salva.
  const [draft, setDraft] = useState<string[] | null>(null);
  const [removing, setRemoving] = useState<RouteStop | null>(null);
  const [announce, setAnnounce] = useState('');
  // Para onde volta o foco depois de reordenar ou tirar (o React move os nós da lista).
  const focusNext = useRef<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    if (target === 'heading') headingRef.current?.focus();
    else document.getElementById(target)?.focus();
  });

  const detail = useQuery({
    queryKey: routeKey(tenantId, routeId ?? ''),
    queryFn: () => session.withAuth(() => api.panelRoute(tenantId, routeId!)),
    enabled: routeId !== null,
  });
  const route = detail.data;

  function updated(next: RouteDetail) {
    queryClient.setQueryData(routeKey(tenantId, next.id), next);
    void queryClient.invalidateQueries({ queryKey: routesKey(tenantId, 'open') });
    void queryClient.invalidateQueries({ queryKey: routesKey(tenantId, 'closed') });
  }

  const save = useMutation({
    mutationFn: (order: string[]) =>
      session.withAuth(() => api.panelReorderRoute(tenantId, routeId!, { workOrderIds: order })),
    onSuccess: (next) => {
      updated(next);
      setDraft(null);
      toast.show('Nova ordem salva. O agente vê a ordem nova na próxima atualização.');
    },
    onError: (error) => {
      // Recusada: a lista é buscada de novo. Falha de rede: o rascunho fica para tentar de novo.
      if (errorCode(error) === 'route_order_invalid') {
        setDraft(null);
        void detail.refetch();
        toast.show(
          'A ordem não foi salva: alguma parada mudou de situação. A lista foi atualizada.',
        );
      } else {
        toast.show('A ordem não foi salva. Confira a conexão e tente de novo.');
      }
    },
  });

  const remove = useMutation({
    mutationFn: (stop: RouteStop) =>
      session.withAuth(() => api.panelRemoveRouteStop(tenantId, routeId!, stop.workOrderId)),
    onSuccess: (next, stop) => {
      updated(next);
      setRemoving(null);
      setDraft(null);
      // A gaveta e as listas da ocorrência mostram o evento "Tirada do roteiro".
      void queryClient.invalidateQueries({ queryKey: occurrenceKey(stop.occurrenceId) });
      void queryClient.invalidateQueries({ queryKey: ['occurrences'] });
      focusNext.current = 'heading';
      toast.show(`${stop.protocol} saiu do roteiro e segue como atividade avulsa.`);
    },
    onError: (error) => {
      setRemoving(null);
      if (error instanceof ApiError) {
        void detail.refetch();
        toast.show('A parada não foi tirada: ela mudou de situação. A lista foi atualizada.');
      } else {
        toast.show('A parada não foi tirada. Confira a conexão e tente de novo.');
      }
    },
  });

  if (!routeId) {
    return (
      <div className={listStyles.page}>
        <TopBar title="Roteiro" onBack={() => void navigate('/roteiros')} />
        <p className={listStyles.state}>Roteiro não encontrado.</p>
      </div>
    );
  }

  const notFound = detail.error instanceof ApiError && detail.error.status === 404;
  const error = detail.error
    ? notFound
      ? null
      : detail.error instanceof ApiError
        ? UNEXPECTED_ERROR_MESSAGE
        : NETWORK_ERROR_MESSAGE
    : null;

  const current = route ? pendingIds(route.stops) : [];
  // A busca pode ter sido refeita com o rascunho aberto: ele segue as pendentes de agora.
  const liveDraft = draft ? reconcileOrder(draft, current) : null;
  const stops = route ? (liveDraft ? withPendingOrder(route.stops, liveDraft) : route.stops) : [];
  const pending = liveDraft ?? current;
  // Número na lista e no mapa: a posição entre as paradas que seguem no roteiro.
  const active = stops.filter((stop) => stop.state !== 'removed' && stop.state !== 'left');
  const numberOf = new Map(active.map((stop, index) => [stop.workOrderId, index + 1]));

  function move(stop: RouteStop, delta: -1 | 1) {
    const next = moveStop(pending, stop.workOrderId, delta);
    setDraft(next);
    focusNext.current = `${delta < 0 ? 'up' : 'down'}-${stop.workOrderId}`;
    const preview = withPendingOrder(route!.stops, next).filter(
      (item) => item.state !== 'removed' && item.state !== 'left',
    );
    const at = preview.findIndex((item) => item.workOrderId === stop.workOrderId) + 1;
    setAnnounce(`${stop.protocol} agora é a parada ${at}. Salve para valer.`);
  }

  function open(stop: RouteStop) {
    setParams(
      (previous) => {
        const search = new URLSearchParams(previous);
        search.set('ocorrencia', stop.occurrenceId);
        return search;
      },
      { replace: true },
    );
  }

  return (
    <div className={listStyles.page}>
      <TopBar
        title={route?.name ?? 'Roteiro'}
        subtitle={
          route ? (
            <CardMeta
              items={[
                route.teamName,
                <RouteDue key="due" route={route} now={now} />,
                // "2 de 5 concluídas" e "1 com impedimento" quebram como itens próprios, como na lista.
                ...routeProgressText(route).split(' · '),
                route.closed ? 'encerrado' : null,
              ]}
            />
          ) : undefined
        }
        onBack={() => void navigate(route?.closed ? '/roteiros/encerrados' : '/roteiros')}
      />
      <div className={listStyles.area}>
        <div className={listStyles.content}>
          {notFound ? (
            <p className={listStyles.state}>
              Roteiro não encontrado. Ele pode ser de outra secretaria.
            </p>
          ) : null}
          {error ? <LoadError message={error} onRetry={() => void detail.refetch()} /> : null}
          {route ? (
            <div className={styles.layout}>
              <section aria-labelledby="route-stops-title">
                <h2 id="route-stops-title" ref={headingRef} tabIndex={-1} className={styles.srOnly}>
                  Paradas
                </h2>
                {route.instructions ? (
                  <div className={styles.instructions}>
                    <h3 className={styles.instructionsTitle}>Instruções para o agente</h3>
                    <p>{route.instructions}</p>
                  </div>
                ) : null}
                <ol className={styles.stops} aria-label="Paradas do roteiro">
                  {stops.map((stop) => {
                    const number = numberOf.get(stop.workOrderId);
                    const index = pending.indexOf(stop.workOrderId);
                    const isPending = stop.state === 'pending';
                    const stopTitle = (
                      <>
                        {/* O número já está no círculo (e no pino): aqui, só para o leitor. */}
                        {number ? (
                          <span className={styles.srOnly}>{`Parada ${number} ·`}</span>
                        ) : null}
                        {`${number ? ' ' : ''}${stop.categoryName} · ${stop.protocol}`}
                      </>
                    );
                    return (
                      <li
                        key={stop.workOrderId}
                        className={styles.stop}
                        data-out={number === undefined || undefined}
                        data-state={stop.state}
                      >
                        <span className={styles.number} aria-hidden="true">
                          {number ?? '–'}
                        </span>
                        {/* Duas linhas: o que é (abre a ocorrência) e onde, com a situação. */}
                        <div className={styles.body}>
                          <span className={styles.title}>
                            {stop.canOpen ? (
                              <button
                                type="button"
                                className={styles.titleButton}
                                onClick={() => open(stop)}
                              >
                                {stopTitle}
                                <span className={styles.srOnly}>: abrir ocorrência</span>
                              </button>
                            ) : (
                              <strong>{stopTitle}</strong>
                            )}
                            {stop.hasRisk ? <RiskBadge size="sm" /> : null}
                          </span>
                          <span className={styles.meta}>
                            <CardMeta
                              items={[
                                stop.address,
                                <Badge key="state" size="sm" tone={STOP_TONE[stop.state]}>
                                  {stopStateText(stop)}
                                </Badge>,
                              ]}
                            />
                          </span>
                        </div>
                        {isPending ? (
                          <span className={styles.actions}>
                            <button
                              type="button"
                              className={styles.move}
                              id={`up-${stop.workOrderId}`}
                              aria-label={`Subir ${stop.protocol}`}
                              aria-disabled={index <= 0}
                              onClick={() => {
                                // Focável na ponta (aria-disabled): o foco não cai no body.
                                if (index > 0) move(stop, -1);
                              }}
                            >
                              <ArrowUp size={16} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className={styles.move}
                              id={`down-${stop.workOrderId}`}
                              aria-label={`Descer ${stop.protocol}`}
                              aria-disabled={index === pending.length - 1}
                              onClick={() => {
                                if (index < pending.length - 1) move(stop, 1);
                              }}
                            >
                              <ArrowDown size={16} aria-hidden="true" />
                            </button>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={draft !== null}
                              onClick={() => setRemoving(stop)}
                            >
                              Tirar do roteiro
                            </Button>
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
                <p className={styles.srOnly} aria-live="polite">
                  {announce}
                </p>
                {draft ? (
                  <div className={styles.saveBar} role="region" aria-label="Nova ordem">
                    <p>
                      A ordem mudou. Salve para o agente ver a nova sequência. Para tirar uma
                      parada, salve ou descarte antes.
                    </p>
                    <Button variant="secondary" size="sm" onClick={() => setDraft(null)}>
                      Descartar
                    </Button>
                    <Button
                      size="sm"
                      disabled={save.isPending}
                      onClick={() => save.mutate(liveDraft ?? draft)}
                    >
                      Salvar ordem
                    </Button>
                  </div>
                ) : null}
              </section>
              <SelectionMap
                className={styles.map}
                label="Trajeto do roteiro"
                points={active.map((stop) => ({
                  id: stop.workOrderId,
                  location: stop.location,
                  tone: stop.state === 'impeded' ? ('warning' as const) : undefined,
                }))}
                selectedIds={new Set(pending)}
                order={active.map((stop) => stop.workOrderId)}
              />
            </div>
          ) : null}
        </div>
        <OccurrenceDrawer tenantId={tenantId} />
      </div>
      {removing && route ? (
        <ConfirmDialog
          title={`Tirar ${removing.protocol} do roteiro?`}
          text={`A atividade continua ${withTeam(route.teamName, 'com')}, com o mesmo prazo, como avulsa. O agente deixa de vê-la no roteiro ${route.name}.`}
          confirmLabel="Tirar do roteiro"
          tone="primary"
          pending={remove.isPending}
          onConfirm={() => remove.mutate(removing)}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </div>
  );
}

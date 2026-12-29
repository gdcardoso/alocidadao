import { ApiError } from '@alocidadao/api-client';
import type { StationInUse, StationRow } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../../../api';
import { errorCode } from '../../../occurrence/use-occurrence-actions';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Badge } from '../../../ui/Badge';
import { CardMeta } from '../../../ui/CardMeta';
import { Button } from '../../../ui/Button';
import { ConfirmDialog } from '../../../ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '../../../ui/DataTable';
import { Dialog } from '../../../ui/Dialog';
import { RowMenu } from '../../../ui/RowMenu';
import { useToast } from '../../../ui/Toast';
import { DEPARTMENT_CATALOG_KEY } from '../../department-catalog/catalog-queries';
import type { TenantTabProps } from '../tenant-tabs';
import { AddStationsDialog } from './AddStationsDialog';
import styles from './ReadOnlyTab.module.css';
import { StationDialog } from './StationDialog';
import { inUseLines, plural } from './station-in-use';
import tabStyles from './StationsTab.module.css';

type DialogState =
  | { kind: 'add' }
  | { kind: 'edit'; station: StationRow }
  | { kind: 'in-use'; station: StationRow; inUse: StationInUse; tried: boolean }
  | { kind: 'unlink'; station: StationRow };

/**
 * O que prende a secretaria, pelas contagens da própria linha (as mesmas da recusa
 * `station_in_use`); `null` quando nada prende.
 */
function inUseFromRow(station: StationRow): StationInUse | null {
  const inUse: StationInUse = {
    categories: station.activeCategoryCount,
    teams: station.teamCount,
    managers: station.managerCount,
    publishedWorkflows: station.publishedWorkflowCount,
  };
  return Object.values(inUse).some((count) => count > 0) ? inUse : null;
}

/**
 * Cartão do celular numa linha só: "7 atividades · 2 equipes ativas · 1 gestor · 1 workflow
 * ativo", no lugar de quatro linhas "Rótulo: n".
 */
function stationCardMeta(row: StationRow) {
  return (
    <CardMeta
      items={[
        plural(row.categoryCount, 'atividade', 'atividades'),
        plural(row.teamCount, 'equipe ativa', 'equipes ativas'),
        plural(row.managerCount, 'gestor', 'gestores'),
        plural(row.publishedWorkflowCount, 'workflow ativo', 'workflows ativos'),
      ]}
    />
  );
}

/** As contagens da recusa `station_in_use`. */
function inUseOf(error: unknown): StationInUse | undefined {
  if (!(error instanceof ApiError)) return undefined;
  return (error.body as { inUse?: StationInUse } | null)?.inUse;
}

/** O que ainda usa a secretaria: lista lida em ordem, cada item com o que fazer. */
function InUseDialog({
  station,
  inUse,
  tried,
  onClose,
}: {
  station: StationRow;
  inUse: StationInUse;
  /** Veio da recusa do servidor (a linha estava velha): diz que nada foi desligado. */
  tried: boolean;
  onClose: () => void;
}) {
  const lines = inUseLines(inUse);
  return (
    <Dialog
      title={`Não dá para desligar ${station.name}`}
      subtitle={
        tried
          ? 'Nesta prefeitura, a secretaria ainda está em uso. Resolva o que está abaixo e tente de novo.'
          : 'Nesta prefeitura, a secretaria ainda está em uso. Resolva o que está abaixo antes de desligar.'
      }
      onClose={onClose}
      footer={
        <Button size="sm" onClick={onClose}>
          Entendi
        </Button>
      }
    >
      <ul className={tabStyles.inUse}>
        {lines.map((line) => (
          <li key={line.key}>
            <strong>{line.count}</strong>: {line.fix}.
          </li>
        ))}
      </ul>
      {tried ? <p className={tabStyles.inUseNote}>Nada foi desligado.</p> : null}
    </Dialog>
  );
}

/**
 * Aba Secretarias: as secretarias do catálogo ligadas à prefeitura, mais a central. Só o Admin da
 * equipe liga (várias de uma vez ou uma nova), desliga e liga de novo; o suporte só vê.
 */
export function StationsTab({ tenant, isAdmin }: TenantTabProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const query = useQuery({
    queryKey: ['backoffice', 'stations', tenant.id],
    queryFn: () => session.withAuth(() => api.backofficeTenantStations(tenant.id)),
  });

  const setLinked = useMutation({
    mutationFn: ({ station, active }: { station: StationRow; active: boolean }) =>
      session.withAuth(() => api.backofficeUpdateStation(tenant.id, station.id, { active })),
    onSuccess: async (_data, { station, active }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['backoffice', 'stations', tenant.id] }),
        queryClient.invalidateQueries({ queryKey: DEPARTMENT_CATALOG_KEY }),
      ]);
      toast.show(active ? `${station.name} ligada de novo.` : `${station.name} desligada.`);
    },
    onError: (error, { station }) => {
      const code = errorCode(error);
      const inUse = inUseOf(error);
      if (code === 'station_in_use' && inUse) {
        setDialog({ kind: 'in-use', station, inUse, tried: true });
      } else if (code === 'catalog_entry_inactive') {
        toast.show(
          `${station.name} está desativada no catálogo. Reative-a na página Secretarias do menu antes de ligar de novo.`,
        );
      } else if (code === 'cannot_deactivate_central') {
        toast.show('A secretaria central não sai da prefeitura.');
      } else {
        toast.show(generalErrorMessage(error));
      }
    },
  });

  const rows = query.data?.items ?? [];
  const linkedCatalogIds = useMemo(
    () =>
      new Set(
        (query.data?.items ?? []).flatMap((row) =>
          row.active && row.catalogId ? [row.catalogId] : [],
        ),
      ),
    [query.data],
  );

  /**
   * Desligar: em uso, a recusa abre antes, com o que fazer; livre, pede confirmação (antes era um
   * clique só, A50).
   */
  function askUnlink(station: StationRow) {
    const inUse = inUseFromRow(station);
    setDialog(
      inUse ? { kind: 'in-use', station, inUse, tried: false } : { kind: 'unlink', station },
    );
  }

  function changeLink(station: StationRow, active: boolean) {
    // Um clique por vez: o segundo, com a chamada correndo, não manda outra.
    if (!setLinked.isPending) setLinked.mutate({ station, active });
  }

  const columns: DataTableColumn<StationRow>[] = [
    {
      key: 'name',
      header: 'Secretaria',
      width: 280,
      render: (row) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong className={row.active ? '' : styles.off}>{row.name}</strong>
            {row.kind === 'central' ? <Badge tone="primary">Central</Badge> : null}
            {!row.active ? <Badge tone="muted">Desligada</Badge> : null}
          </div>
          {row.description ? (
            <span className={styles.muted} style={{ fontSize: 13 }}>
              {row.description}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'categories',
      header: 'Atividades',
      width: 110,
      cardHide: true,
      render: (r) => r.categoryCount,
    },
    {
      key: 'teams',
      header: 'Equipes ativas',
      width: 120,
      cardHide: true,
      render: (r) => r.teamCount,
    },
    {
      key: 'managers',
      header: 'Gestores',
      width: 100,
      cardHide: true,
      render: (r) => r.managerCount,
    },
    {
      key: 'workflows',
      // Conta só os workflows publicados com etapa fixada nesta secretaria (o que prende o
      // desligar). O fluxo padrão segue a secretaria da atividade e não entra: "Workflows ativos
      // 0" parecia erro.
      header: 'Workflows com etapa fixa',
      width: 200,
      cardHide: true,
      render: (r) => r.publishedWorkflowCount,
    },
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: '',
            width: 60,
            stickyEnd: true,
            render: (row: StationRow) => (
              <RowMenu
                label={row.name}
                items={[
                  { label: 'Editar', onSelect: () => setDialog({ kind: 'edit', station: row }) },
                  ...(row.kind === 'central'
                    ? []
                    : [
                        row.active
                          ? {
                              label: 'Desligar',
                              tone: 'danger' as const,
                              onSelect: () => askUnlink(row),
                            }
                          : {
                              label: 'Ligar de novo',
                              onSelect: () => changeLink(row, true),
                            },
                      ]),
                ]}
              />
            ),
          } satisfies DataTableColumn<StationRow>,
        ]
      : []),
  ];

  return (
    <div className={styles.column}>
      <div className={styles.header}>
        <p className={styles.hint}>
          Secretarias do catálogo que esta prefeitura usa nas atividades, equipes e workflows, mais
          a central. A prefeitura consulta a lista em modo somente leitura.
        </p>
        {isAdmin ? (
          <Button
            size="sm"
            icon={<Plus size={16} aria-hidden="true" />}
            disabled={!query.data}
            onClick={() => setDialog({ kind: 'add' })}
          >
            Adicionar secretarias
          </Button>
        ) : null}
      </div>

      {query.isError ? (
        <div role="alert" className={styles.error}>
          <span>Não foi possível carregar as secretarias.</span>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : query.data ? (
        rows.length === 0 ? (
          <p className={styles.state}>Nenhuma secretaria ligada.</p>
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            rowLabel={(row) => row.name}
            cardMeta={stationCardMeta}
          />
        )
      ) : null}

      {dialog?.kind === 'add' ? (
        <AddStationsDialog
          tenantId={tenant.id}
          linkedCatalogIds={linkedCatalogIds}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'edit' ? (
        <StationDialog
          tenantId={tenant.id}
          station={dialog.station}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'in-use' ? (
        <InUseDialog
          station={dialog.station}
          inUse={dialog.inUse}
          tried={dialog.tried}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'unlink' ? (
        <ConfirmDialog
          title={`Desligar ${dialog.station.name}?`}
          text="Ela sai desta prefeitura e deixa de aparecer na escolha de secretaria de atividades, equipes, gestores e workflows. Dá para ligar de novo depois."
          confirmLabel="Desligar"
          tone="danger"
          pending={setLinked.isPending}
          onConfirm={() => {
            const station = dialog.station;
            setDialog(null);
            changeLink(station, false);
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

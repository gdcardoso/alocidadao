import type { StationRow } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../../api';
import { errorCode } from '../../../occurrence/use-occurrence-actions';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import { DataTable, type DataTableColumn } from '../../../ui/DataTable';
import { RowMenu } from '../../../ui/RowMenu';
import { useToast } from '../../../ui/Toast';
import type { TenantTabProps } from '../tenant-tabs';
import styles from './ReadOnlyTab.module.css';
import { StationDialog } from './StationDialog';

type DialogState = { kind: 'create' } | { kind: 'edit'; station: StationRow };

/** Aba Postos da P3: gestão dos postos da prefeitura (somente platform_admin edita). */
export function StationsTab({ tenant, isAdmin }: TenantTabProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const query = useQuery({
    queryKey: ['backoffice', 'stations', tenant.id],
    queryFn: () => session.withAuth(() => api.backofficeTenantStations(tenant.id)),
  });

  const mutateStation = useMutation({
    mutationFn: ({
      stationId,
      body,
    }: {
      stationId: string;
      body: Parameters<typeof api.backofficeUpdateStation>[2];
      message: string;
    }) => session.withAuth(() => api.backofficeUpdateStation(tenant.id, stationId, body)),
    onSuccess: async (_data, variables) => {
      await queryClient.invalidateQueries({ queryKey: ['backoffice', 'stations', tenant.id] });
      toast.show(variables.message);
    },
    onError: (error) => {
      const code = errorCode(error);
      if (code === 'station_in_use') {
        toast.show(
          'Secretaria em uso em um workflow publicado. Remova-a do workflow antes de desativar.',
        );
      } else if (code === 'cannot_deactivate_central') {
        toast.show(
          'Não é possível desativar a secretaria central. Promova outra secretaria primeiro.',
        );
      } else {
        toast.show(generalErrorMessage(error));
      }
    },
  });

  const rows = query.data?.items ?? [];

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
            {!row.active ? <Badge tone="muted">Inativo</Badge> : null}
          </div>
          {row.description ? (
            <span className={styles.muted} style={{ fontSize: 13 }}>
              {row.description}
            </span>
          ) : null}
        </div>
      ),
    },
    { key: 'categories', header: 'Categorias', width: 110, render: (r) => r.categoryCount },
    { key: 'teams', header: 'Equipes', width: 100, render: (r) => r.teamCount },
    { key: 'managers', header: 'Gestores', width: 100, render: (r) => r.managerCount },
    {
      key: 'workflows',
      header: 'Workflows ativos',
      width: 140,
      render: (r) => r.publishedWorkflowCount,
    },
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: '⋯',
            width: 60,
            stickyEnd: true,
            render: (row: StationRow) => (
              <RowMenu
                label={row.name}
                items={[
                  {
                    label: 'Editar',
                    onSelect: () => setDialog({ kind: 'edit', station: row }),
                  },
                  ...(row.kind !== 'central' && row.active
                    ? [
                        {
                          label: 'Definir como central',
                          onSelect: () =>
                            mutateStation.mutate({
                              stationId: row.id,
                              body: { kind: 'central' },
                              message: `Secretaria central: ${row.name}.`,
                            }),
                        },
                      ]
                    : []),
                  ...(row.active && row.kind !== 'central'
                    ? [
                        {
                          label: 'Desativar',
                          tone: 'danger' as const,
                          onSelect: () =>
                            mutateStation.mutate({
                              stationId: row.id,
                              body: { active: false },
                              message: `${row.name} desativado.`,
                            }),
                        },
                      ]
                    : []),
                  ...(!row.active
                    ? [
                        {
                          label: 'Reativar',
                          onSelect: () =>
                            mutateStation.mutate({
                              stationId: row.id,
                              body: { active: true },
                              message: `${row.name} reativado.`,
                            }),
                        },
                      ]
                    : []),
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
          Secretarias da prefeitura usadas nas etapas de workflows. A prefeitura consulta a lista em
          modo somente leitura.
        </p>
        {isAdmin ? (
          <Button
            size="sm"
            icon={<Plus size={16} aria-hidden="true" />}
            onClick={() => setDialog({ kind: 'create' })}
          >
            Nova secretaria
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
          <p className={styles.state}>Nenhuma secretaria cadastrada.</p>
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            rowLabel={(row) => row.name}
          />
        )
      ) : null}

      {dialog?.kind === 'create' ? (
        <StationDialog tenantId={tenant.id} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'edit' ? (
        <StationDialog
          tenantId={tenant.id}
          station={dialog.station}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

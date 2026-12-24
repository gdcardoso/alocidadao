import type { TeamSummary } from '@alocidadao/shared';
import { api } from '../../../api';
import { Badge } from '../../../ui/Badge';
import type { DataTableColumn } from '../../../ui/DataTable';
import type { ReadOnlyTabProps } from '../tenant-tabs';
import { ReadOnlyTab } from './ReadOnlyTab';
import styles from './ReadOnlyTab.module.css';

const columns: DataTableColumn<TeamSummary>[] = [
  { key: 'name', header: 'Equipe', width: 260, render: (row) => row.name },
  { key: 'department', header: 'Secretaria', width: 200, render: (row) => row.departmentName },
  {
    key: 'agents',
    header: 'Agentes',
    width: 200,
    render: (row) => (
      <span className={styles.muted}>
        {row.activeAgentCount} {row.activeAgentCount === 1 ? 'ativo' : 'ativos'} de {row.agentCount}
      </span>
    ),
  },
  {
    key: 'orders',
    header: 'Atividades abertas',
    width: 140,
    render: (row) => row.openWorkOrderCount,
  },
  {
    key: 'situation',
    header: 'Situação',
    width: 140,
    // Em texto, não só cor (#23). Desativada: fora da atribuição; muda no painel, pelo modo suporte.
    render: (row) =>
      row.active ? <Badge tone="success">Ativa</Badge> : <Badge tone="muted">Desativada</Badge>,
  },
];

/** Ativas primeiro; dentro de cada grupo, a ordem que a API manda. */
async function loadTeams(tenantId: string) {
  const result = await api.backofficeTenantTeams(tenantId);
  return { ...result, items: result.items.toSorted((a, b) => Number(b.active) - Number(a.active)) };
}

/** Aba Equipes e agentes da P3: só leitura; o cadastro e a edição são no painel. */
export function TeamsTab({ tenant, onOpenPanel }: ReadOnlyTabProps) {
  return (
    <ReadOnlyTab
      name="teams"
      tenantId={tenant.id}
      load={() => loadTeams(tenant.id)}
      columns={columns}
      rowKey={(row) => row.id}
      rowLabel={(row) => row.name}
      hint="Equipes da prefeitura, quantos agentes cada uma tem e se está ativa. Para mudar a secretaria ou desativar, abra o painel."
      emptyText="Nenhuma equipe cadastrada."
      create={{
        label: 'Cadastrar equipe',
        emptyText:
          'Equipes e agentes são cadastrados no painel da prefeitura. Comece pela equipe; os agentes são adicionados depois, dentro dela.',
      }}
      errorText="Não foi possível carregar as equipes."
      panelPath="/equipes"
      onOpenPanel={onOpenPanel}
    />
  );
}

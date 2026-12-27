import type { TeamSummary } from '@alocidadao/shared';
import { api } from '../../../api';
import { Badge } from '../../../ui/Badge';
import { CardMeta } from '../../../ui/CardMeta';
import type { DataTableColumn } from '../../../ui/DataTable';
import { agentsText } from '../../../teams/agents-text';
import type { ReadOnlyTabProps } from '../tenant-tabs';
import { ReadOnlyTab } from './ReadOnlyTab';
import styles from './ReadOnlyTab.module.css';

const columns: DataTableColumn<TeamSummary>[] = [
  {
    key: 'name',
    header: 'Equipe',
    width: 260,
    render: (row) => <span className={styles.title}>{row.name}</span>,
  },
  {
    key: 'department',
    header: 'Secretaria',
    cardHide: true,
    width: 200,
    render: (row) => row.departmentName,
  },
  {
    key: 'agents',
    header: 'Agentes',
    width: 200,
    cardHide: true,
    render: (row) => <span className={styles.muted}>{agentsText(row)}</span>,
  },
  {
    key: 'orders',
    header: 'Atividades abertas',
    width: 140,
    cardHide: true,
    render: (row) => row.openWorkOrderCount,
  },
  {
    key: 'situation',
    header: 'Situação',
    width: 140,
    cardHide: true,
    // Em texto, não só cor (#23). Desativada: fora da atribuição; muda no painel, pelo modo suporte.
    // Ativa sem agente ativo leva o mesmo selo de aviso do painel: ninguém recebe a atividade (A333).
    render: (row) =>
      !row.active ? (
        <Badge tone="muted">Desativada</Badge>
      ) : row.activeAgentCount === 0 ? (
        <Badge tone="warning">Sem agente ativo</Badge>
      ) : (
        <Badge tone="success">Ativa</Badge>
      ),
  },
];

/**
 * Cartão do celular: "Obras · 1 de 2 agentes ativos · 7 abertas", com o selo só para a desativada (ativa
 * é o comum).
 */
function teamCardMeta(row: TeamSummary) {
  return (
    <CardMeta
      items={[
        row.departmentName,
        agentsText(row),
        `${row.openWorkOrderCount} ${row.openWorkOrderCount === 1 ? 'aberta' : 'abertas'}`,
        !row.active ? (
          <Badge key="off" tone="muted">
            Desativada
          </Badge>
        ) : row.activeAgentCount === 0 ? (
          <Badge key="idle" tone="warning">
            Sem agente ativo
          </Badge>
        ) : null,
      ]}
    />
  );
}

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
      cardMeta={teamCardMeta}
      hint="Equipes da prefeitura, quantos agentes cada uma tem e se está ativa. Para mudar a secretaria ou desativar, abra o painel."
      emptyText="Nenhuma equipe cadastrada."
      create={{
        label: 'Nova equipe',
        emptyText:
          'Equipes e agentes são cadastrados no painel da prefeitura. Comece pela equipe; os agentes são adicionados depois, dentro dela.',
      }}
      errorText="Não foi possível carregar as equipes."
      panelPath="/equipes"
      panelLabel="Abrir Equipes no painel"
      onOpenPanel={onOpenPanel}
    />
  );
}

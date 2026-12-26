import type { AgentRow } from '@alocidadao/shared';
import { formatPhoneBR } from '@alocidadao/shared';
import { CircleCheck, CircleOff, Mail } from 'lucide-react';
import { formatLastActive } from '../format/last-active';
import { useNow } from '../format/use-now';
import { Badge } from '../ui/Badge';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { RowMenu, type RowMenuItem } from '../ui/RowMenu';
import { EmailText } from '../ui/EmailText';
import styles from './Teams.module.css';

export type AgentAction =
  | 'change_phone'
  | 'change_email'
  | 'resend_invite'
  | 'add_team'
  | 'remove_team'
  | 'deactivate'
  | 'reactivate';

export interface AgentsTableProps {
  agents: AgentRow[];
  /** Equipe aberta: as outras do agente aparecem como "também em". */
  teamId: string;
  /** Equipes do alcance de quem vê: "Adicionar a outra equipe" só se sobrar alguma. */
  scopeTeamIds: readonly string[];
  onAction: (action: AgentAction, agent: AgentRow) => void;
  /** Só com a prefeitura ativa o convite chega ao agente. */
  canInvite: boolean;
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

function statusBadge(status: AgentRow['status']) {
  if (status === 'active') {
    return (
      <Badge tone="success" icon={<CircleCheck aria-hidden="true" />}>
        Ativo
      </Badge>
    );
  }
  if (status === 'invited') {
    return (
      <Badge tone="muted" icon={<Mail aria-hidden="true" />}>
        Convidado
      </Badge>
    );
  }
  return (
    <Badge tone="muted" icon={<CircleOff aria-hidden="true" />}>
      Desativado
    </Badge>
  );
}

/** Ativos e convidados por nome, depois os desativados. */
function sortAgents(agents: readonly AgentRow[]): AgentRow[] {
  const rank = (agent: AgentRow) => (agent.status === 'inactive' ? 1 : 0);
  return agents.toSorted(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }),
  );
}

/** Desativar e reativar valem para a prefeitura toda: só com todas as equipes no alcance. */
const canToggleAgent = (agent: AgentRow) => agent.teams.every((team) => team.inScope);

function menuItems(
  agent: AgentRow,
  { onAction, canInvite, scopeTeamIds }: AgentsTableProps,
): RowMenuItem[] {
  const items: RowMenuItem[] = [];
  // Desativado não troca contato (nem número, nem e-mail): reativa primeiro.
  if (agent.status !== 'inactive') {
    if (agent.lastActiveAt === null) {
      items.push({ label: 'Trocar número', onSelect: () => onAction('change_phone', agent) });
    }
    items.push({ label: 'Trocar e-mail', onSelect: () => onAction('change_email', agent) });
    if (canInvite && agent.email) {
      items.push({ label: 'Reenviar convite', onSelect: () => onAction('resend_invite', agent) });
    }
  }
  const mine = new Set(agent.teams.map((team) => team.id));
  if (agent.status !== 'inactive' && scopeTeamIds.some((id) => !mine.has(id))) {
    items.push({ label: 'Adicionar a outra equipe', onSelect: () => onAction('add_team', agent) });
  }
  if (agent.teams.length > 1) {
    items.push({ label: 'Remover desta equipe', onSelect: () => onAction('remove_team', agent) });
  }
  if (canToggleAgent(agent)) {
    items.push(
      agent.status === 'inactive'
        ? { label: 'Reativar', onSelect: () => onAction('reactivate', agent) }
        : { label: 'Desativar', tone: 'danger', onSelect: () => onAction('deactivate', agent) },
    );
  }
  return items;
}

/** A ação mais comum da situação: o mesmo item do menu, à vista na linha. */
function quickAction(agent: AgentRow, props: AgentsTableProps): RowMenuItem | null {
  const label =
    agent.status === 'invited'
      ? 'Reenviar convite'
      : agent.status === 'inactive'
        ? 'Reativar'
        : null;
  return menuItems(agent, props).find((item) => item.label === label) ?? null;
}

/** Tabela de agentes da equipe (W6): sem a coluna "Em aberto". */
export function AgentsTable(props: AgentsTableProps) {
  const { agents, teamId } = props;
  const now = useNow();
  const columns: DataTableColumn<AgentRow>[] = [
    {
      key: 'agent',
      header: 'Agente',
      width: 210,
      render: (agent) => (
        <div className={styles.cell}>
          <span className={styles.avatar} aria-hidden="true">
            {initials(agent.name)}
          </span>
          <span className={styles.agentNames}>
            <span className={styles.name}>{agent.name}</span>
            {agent.teams.length > 1 ? (
              <span className={styles.alsoIn}>
                também em:{' '}
                {agent.teams
                  .filter((team) => team.id !== teamId)
                  .map((team) => team.name)
                  .join(', ')}
              </span>
            ) : null}
          </span>
        </div>
      ),
    },
    {
      // Celular (o login do app) em cima, e-mail embaixo: uma coluna em vez de duas.
      key: 'contact',
      header: 'Contato',
      width: 220,
      render: (agent) => (
        <div className={styles.contact}>
          <span>{agent.phone ? formatPhoneBR(agent.phone) : '—'}</span>
          <span className={styles.muted}>
            {agent.email ? <EmailText email={agent.email} /> : 'sem e-mail'}
          </span>
        </div>
      ),
    },
    // Cabe o selo mais longo ("Convidado") com o detalhe da equipe a 1024 (tabela de ~620).
    {
      key: 'status',
      header: 'Situação',
      width: 170,
      // A ação comum de cada situação fica à vista, embaixo do selo (antes, só no "⋯" e
      // explicada num parágrafo): convidado reenvia o convite; desativado reativa.
      render: (agent) => {
        const quick = quickAction(agent, props);
        return (
          <div className={styles.statusCell}>
            {statusBadge(agent.status)}
            {quick ? (
              <button
                type="button"
                className={styles.quickAction}
                aria-label={`${quick.label}: ${agent.name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  quick.onSelect();
                }}
              >
                {quick.label}
              </button>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'last',
      header: 'Último acesso',
      width: 140,
      render: (agent) => (
        <span className={styles.muted}>
          {formatLastActive(agent.lastActiveAt ? new Date(agent.lastActiveAt) : null, now)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: 64,
      stickyEnd: true,
      render: (agent) => <RowMenu label={agent.name} items={menuItems(agent, props)} />,
    },
  ];
  return (
    <DataTable
      columns={columns}
      rows={sortAgents(agents)}
      rowKey={(agent) => agent.userId}
      rowLabel={(agent) => agent.name}
    />
  );
}

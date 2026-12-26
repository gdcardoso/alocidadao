import type { AgentRow, TeamSummary } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, Pencil, Plus, Power, UserPlus } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../api';
import { errorCode } from '../occurrence/use-occurrence-actions';
import { useSession } from '../session/SessionProvider';
import { useCreateRequest } from '../shell/create-request';
import { usePanel } from '../shell/use-panel';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { inviteErrorMessage, inviteSentMessage } from '../ui/invite-errors';
import { Tabs } from '../ui/Tabs';
import { useToast } from '../ui/Toast';
import { TopBar } from '../ui/TopBar';
import {
  AddAgentDialog,
  AddToTeamDialog,
  ChangeEmailDialog,
  ChangePhoneDialog,
} from './AgentDialog';
import { AgentAppNotice } from './AgentAppNotice';
import { AgentsTable, type AgentAction } from './AgentsTable';
import { generalErrorMessage, OUT_OF_SCOPE_MESSAGE, teamRef, teamsLabel } from './team-errors';
import { agentsKey, teamsKey } from './team-keys';
import { TeamDialog } from './TeamDialog';
import { TeamHistory } from './TeamHistory';
import { DeactivateTeamDialog, ReactivateTeamDialog } from './TeamStateDialogs';
import { Switch } from '../ui/Switch';
import { agentsText } from './agents-text';
import styles from './Teams.module.css';

const plural = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count} ${many}`;

/**
 * Quem está em duas equipes conta uma vez no total (`activeAgentCount` da lista). As equipes
 * desativadas não entram na conta de equipes (#23).
 */
function subtitle(teams: TeamSummary[], activeAgents: number): string {
  const active = teams.filter((team) => team.active).length;
  return `${plural(active, 'equipe', 'equipes')} · ${plural(activeAgents, 'agente ativo', 'agentes ativos')}`;
}

/** Texto da confirmação de desativar: com mais de uma equipe, diz que sai de todas. */
function deactivateText(agent: AgentRow): string {
  if (agent.teams.length <= 1) {
    return `${agent.name} deixa de ver as atividades no app. Dá para reativar depois.`;
  }
  return `${agent.name} deixa de ver as atividades no app em todas as equipes (${agent.teams
    .map((team) => team.name)
    .join(', ')}). Dá para reativar depois.`;
}

function cardMeta(team: TeamSummary): string {
  if (!team.active) return [team.departmentName, agentsText(team)].join(' · ');
  return [
    team.departmentName,
    // Sem agente nenhum, o selo "Sem agente ativo" logo abaixo já diz: a linha não repete.
    team.agentCount === 0 ? null : agentsText(team),
    plural(team.openWorkOrderCount, 'atividade aberta', 'atividades abertas'),
  ]
    .filter(Boolean)
    .join(' · ');
}

type Dialogs =
  | { kind: 'create-team' }
  | { kind: 'edit-team' }
  | { kind: 'add-agent' }
  | { kind: 'change-phone'; agent: AgentRow }
  | { kind: 'change-email'; agent: AgentRow }
  | { kind: 'add-team'; agent: AgentRow }
  | { kind: 'remove-team'; agent: AgentRow; team: TeamSummary }
  | { kind: 'deactivate'; agent: AgentRow }
  | { kind: 'deactivate-team' }
  | { kind: 'reactivate-team' };

/** W6 · Equipes e agentes: lista de equipes à esquerda e a equipe aberta à direita. */
export function TeamsPage() {
  const { tenantId, context } = usePanel();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  useCreateRequest(() => setDialog({ kind: 'create-team' }));
  const [actionError, setActionError] = useState<string | null>(null);

  const teamsQuery = useQuery({
    queryKey: teamsKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelTeamsList(tenantId)),
  });
  const allTeams = (teamsQuery.data?.items ?? []).toSorted(
    (a, b) =>
      Number(b.active) - Number(a.active) ||
      a.departmentName.localeCompare(b.departmentName, 'pt-BR') ||
      a.name.localeCompare(b.name, 'pt-BR'),
  );
  const inactiveCount = allTeams.filter((team) => !team.active).length;
  const showInactive = params.get('desativadas') === '1';
  const requested = params.get('equipe');
  // A equipe aberta pela URL aparece mesmo desativada com o filtro desligado (ex.: logo depois de
  // desativá-la), para a tela não pular sozinha para outra.
  const teams = allTeams.filter((team) => team.active || showInactive || team.id === requested);
  // Sem `?equipe=`, abre na equipe com mais atividades abertas (o trabalho do dia), não na
  // primeira da ordem alfabética, que podia ser uma equipe parada (A277).
  const busiest = teams.reduce<(typeof teams)[number] | undefined>(
    (best, team) =>
      team.active && (!best || team.openWorkOrderCount > best.openWorkOrderCount) ? team : best,
    undefined,
  );
  const selected = teams.find((team) => team.id === requested) ?? busiest ?? teams[0];
  const activeTeams = allTeams.filter((team) => team.active);

  const agentsQuery = useQuery({
    queryKey: agentsKey(tenantId, selected?.id ?? ''),
    queryFn: () => session.withAuth(() => api.panelAgents(tenantId, selected?.id ?? '')),
    enabled: selected !== undefined,
  });

  function setShowInactive(show: boolean) {
    setParams(
      (previous) => {
        const search = new URLSearchParams(previous);
        if (show) search.set('desativadas', '1');
        else search.delete('desativadas');
        return search;
      },
      { replace: true },
    );
  }

  // No celular a lista e o detalhe empilham: tocar numa equipe leva até o detalhe dela (antes, ele
  // mudava fora da tela e parecia que nada tinha acontecido).
  const detailRef = useRef<HTMLElement>(null);
  function select(teamId: string) {
    setParams(
      (previous) => {
        const search = new URLSearchParams(previous);
        search.set('equipe', teamId);
        return search;
      },
      { replace: true },
    );
    if (window.matchMedia?.('(max-width: 767px)').matches) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      requestAnimationFrame(() =>
        detailRef.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' }),
      );
    }
  }

  const toggle = useMutation({
    mutationFn: (input: { agent: AgentRow; action: 'deactivate' | 'reactivate' }) =>
      session.withAuth(() =>
        api.panelUpdateAgent(tenantId, input.agent.userId, { action: input.action }),
      ),
    onSuccess: async (_row, input) => {
      await queryClient.invalidateQueries({ queryKey: teamsKey(tenantId) });
      toast.show(
        input.action === 'deactivate'
          ? `Acesso de ${input.agent.name} desativado.`
          : `Acesso de ${input.agent.name} reativado.`,
      );
      setDialog(null);
    },
    onError: (error) => {
      const code = errorCode(error);
      // Reativar agente que entrou na equipe Alô Cidadão: o banco recusa.
      setActionError(
        code === 'staff_account_not_allowed'
          ? 'Este número é de alguém da equipe Alô Cidadão. Use outro número.'
          : code === 'agent_out_of_scope'
            ? OUT_OF_SCOPE_MESSAGE
            : generalErrorMessage(error),
      );
      setDialog(null);
    },
  });

  const removeTeam = useMutation({
    mutationFn: (input: { agent: AgentRow; team: TeamSummary }) =>
      session.withAuth(() =>
        api.panelUpdateAgent(tenantId, input.agent.userId, {
          action: 'remove_team',
          teamId: input.team.id,
        }),
      ),
    onSuccess: async (_row, input) => {
      await queryClient.invalidateQueries({ queryKey: teamsKey(tenantId) });
      toast.show(`${input.agent.name} removido da ${teamRef(input.team.name)}.`);
      setDialog(null);
    },
    onError: (error, input) => {
      setActionError(
        errorCode(error) === 'agent_last_team'
          ? `${input.team.name} é a única equipe de ${input.agent.name}. Para tirá-lo do app, use "Desativar".`
          : generalErrorMessage(error),
      );
      setDialog(null);
    },
  });

  const resend = useMutation({
    mutationFn: (agent: AgentRow) =>
      session.withAuth(() => api.panelResendAgentInvite(tenantId, agent.userId)),
    onSuccess: (result) => toast.show(inviteSentMessage(result.maskedEmail)),
    onError: (error) => setActionError(inviteErrorMessage(error)),
  });

  function onAgentAction(action: AgentAction, agent: AgentRow) {
    setActionError(null);
    if (action === 'change_phone') setDialog({ kind: 'change-phone', agent });
    else if (action === 'change_email') setDialog({ kind: 'change-email', agent });
    else if (action === 'resend_invite') resend.mutate(agent);
    else if (action === 'add_team') setDialog({ kind: 'add-team', agent });
    else if (action === 'remove_team' && selected) {
      setDialog({ kind: 'remove-team', agent, team: selected });
    } else if (action === 'deactivate') setDialog({ kind: 'deactivate', agent });
    else toggle.mutate({ agent, action: 'reactivate' });
  }

  const tabs = [{ to: '/equipes', label: 'Equipes e agentes' }];
  if (context.role === 'tenant_admin') tabs.push({ to: '/equipes/gestores', label: 'Gestores' });

  const createButton = useRef<HTMLButtonElement>(null);
  // Diálogo aberto pela URL não tem botão de origem: ao fechar o cadastro, o foco vai para
  // "Nova equipe" (o lugar de onde ele se abre), e não para o começo da página.
  const close = () => {
    if (dialog?.kind === 'create-team') createButton.current?.focus();
    setDialog(null);
  };

  return (
    <div className={styles.page}>
      <TopBar
        title="Equipes e agentes"
        {...(teamsQuery.data
          ? { subtitle: subtitle(teams, teamsQuery.data.activeAgentCount) }
          : {})}
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<Plus size={16} aria-hidden="true" />}
            ref={createButton}
            onClick={() => setDialog({ kind: 'create-team' })}
          >
            Nova equipe
          </Button>
        }
      />
      <Tabs items={tabs} />
      <AgentAppNotice />
      <div className={styles.area}>
        {teamsQuery.isError ? (
          <p className={styles.state} role="alert">
            {generalErrorMessage(teamsQuery.error)}
          </p>
        ) : teamsQuery.data && allTeams.length === 0 ? (
          <p className={styles.state}>
            Nenhuma equipe cadastrada. Crie a primeira em "Nova equipe".
          </p>
        ) : (
          <>
            <div className={styles.listColumn}>
              {inactiveCount > 0 ? (
                <div className={styles.filter}>
                  <Switch
                    checked={showInactive}
                    onChange={setShowInactive}
                    label="Mostrar desativadas"
                  />
                  {/* O texto também liga a chave (o nome acessível fica na chave). */}
                  <span
                    aria-hidden="true"
                    className={styles.filterText}
                    onClick={() => setShowInactive(!showInactive)}
                  >
                    Mostrar desativadas ({inactiveCount})
                  </span>
                </div>
              ) : null}
              {teamsQuery.data && teams.length === 0 ? (
                <p className={styles.state}>
                  {inactiveCount === 1
                    ? 'Nenhuma equipe ativa. Ligue "Mostrar desativadas" para ver a equipe desativada.'
                    : `Nenhuma equipe ativa. Ligue "Mostrar desativadas" para ver as ${inactiveCount} equipes desativadas.`}
                </p>
              ) : (
                <ul className={styles.list} aria-label="Equipes">
                  {teams.map((team) => (
                    <li key={team.id}>
                      <button
                        type="button"
                        className={`${styles.card} ${team.id === selected?.id ? styles.cardSelected : ''}`}
                        aria-current={team.id === selected?.id ? 'true' : undefined}
                        onClick={() => select(team.id)}
                      >
                        <span className={styles.cardName}>{team.name}</span>
                        <span className={styles.cardMeta}>{cardMeta(team)}</span>
                        {/* O mesmo selo do diálogo de atribuir: aqui é onde dá para resolver. */}
                        {!team.active ? (
                          <span className={styles.cardBadge}>
                            <Badge tone="muted">Desativada</Badge>
                          </span>
                        ) : team.activeAgentCount === 0 ? (
                          <span className={styles.cardBadge}>
                            <Badge tone="warning">Sem agente ativo</Badge>
                          </span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {selected ? (
              <section ref={detailRef} className={styles.detail} aria-label={selected.name}>
                <div className={styles.detailHeader}>
                  <div className={styles.detailTitles}>
                    <h2 className={styles.detailTitle}>
                      {selected.name}
                      {selected.active ? null : (
                        <>
                          {' '}
                          <Badge tone="muted">Desativada</Badge>
                        </>
                      )}
                    </h2>
                    <p className={styles.detailMeta}>
                      {selected.baseAddress
                        ? `Secretaria: ${selected.departmentName} · base: ${selected.baseAddress}`
                        : `Secretaria: ${selected.departmentName} · sem base`}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Pencil size={14} aria-hidden="true" />}
                    onClick={() => setDialog({ kind: 'edit-team' })}
                  >
                    Editar
                  </Button>
                  {/* Um só botão para desativar e reativar: ao trocar de estado, o elemento é o
                      mesmo, e o foco volta a ele quando o diálogo fecha. */}
                  <Button
                    variant={selected.active ? 'secondary' : 'primary'}
                    size="sm"
                    icon={<Power size={14} aria-hidden="true" />}
                    onClick={() => {
                      // Grava a equipe na URL: aberta por padrão (sem `?equipe=`), ela sumiria
                      // da lista ao desativar e o detalhe pularia para outra equipe.
                      select(selected.id);
                      setDialog({ kind: selected.active ? 'deactivate-team' : 'reactivate-team' });
                    }}
                  >
                    {selected.active ? 'Desativar equipe' : 'Reativar'}
                  </Button>
                  {selected.active ? (
                    <Button
                      size="sm"
                      icon={<UserPlus size={14} aria-hidden="true" />}
                      onClick={() => setDialog({ kind: 'add-agent' })}
                    >
                      Adicionar agente
                    </Button>
                  ) : null}
                </div>
                {selected.active ? null : (
                  <p className={styles.note}>
                    <Info size={16} aria-hidden="true" />
                    Equipe desativada: não aparece nas opções de atribuição e não recebe agentes
                    novos.
                  </p>
                )}
                {actionError ? (
                  <p className={styles.error} role="alert">
                    {actionError}
                  </p>
                ) : null}
                {agentsQuery.isError ? (
                  <p className={styles.state} role="alert">
                    {generalErrorMessage(agentsQuery.error)}
                  </p>
                ) : agentsQuery.data && agentsQuery.data.items.length === 0 ? (
                  <p className={styles.state}>Nenhum agente nesta equipe.</p>
                ) : agentsQuery.data ? (
                  <AgentsTable
                    agents={agentsQuery.data.items}
                    teamId={selected.id}
                    // Só as ativas recebem agente: sem nenhuma a acrescentar, a ação some do menu.
                    scopeTeamIds={activeTeams.map((team) => team.id)}
                    onAction={onAgentAction}
                    canInvite={context.tenant.status === 'active'}
                  />
                ) : null}
                <p className={styles.note}>
                  <Info size={16} aria-hidden="true" />O agente entra no app com o celular
                  cadastrado aqui e pode estar em mais de uma equipe. As demais ações ficam em “⋯”.
                </p>
                <TeamHistory teamId={selected.id} />
              </section>
            ) : null}
          </>
        )}
      </div>

      {dialog?.kind === 'create-team' ? (
        <TeamDialog
          onClose={close}
          onSaved={(team) => {
            select(team.id);
            close();
          }}
        />
      ) : null}
      {dialog?.kind === 'edit-team' && selected ? (
        <TeamDialog team={selected} onClose={close} onSaved={close} />
      ) : null}
      {dialog?.kind === 'deactivate-team' && selected ? (
        <DeactivateTeamDialog team={selected} onClose={close} />
      ) : null}
      {dialog?.kind === 'reactivate-team' && selected ? (
        <ReactivateTeamDialog team={selected} onClose={close} />
      ) : null}
      {dialog?.kind === 'add-agent' && selected ? (
        <AddAgentDialog team={selected} onClose={close} />
      ) : null}
      {dialog?.kind === 'change-phone' ? (
        <ChangePhoneDialog agent={dialog.agent} onClose={close} />
      ) : null}
      {dialog?.kind === 'change-email' ? (
        <ChangeEmailDialog agent={dialog.agent} onClose={close} />
      ) : null}
      {dialog?.kind === 'add-team' ? (
        <AddToTeamDialog
          agent={dialog.agent}
          teams={activeTeams.filter(
            (team) => !dialog.agent.teams.some((item) => item.id === team.id),
          )}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'remove-team' ? (
        <ConfirmDialog
          title={`Remover ${dialog.agent.name} da ${teamRef(dialog.team.name)}?`}
          text={`${dialog.agent.name} deixa de ver as atividades da ${teamRef(dialog.team.name)} e continua na ${teamsLabel(
            dialog.agent.teams
              .filter((team) => team.id !== dialog.team.id)
              .map((team) => team.name),
          )}.`}
          confirmLabel="Remover"
          tone="danger"
          pending={removeTeam.isPending}
          onConfirm={() => removeTeam.mutate({ agent: dialog.agent, team: dialog.team })}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'deactivate' ? (
        <ConfirmDialog
          title={`Desativar ${dialog.agent.name}?`}
          text={deactivateText(dialog.agent)}
          confirmLabel="Desativar"
          tone="danger"
          pending={toggle.isPending}
          onConfirm={() => toggle.mutate({ agent: dialog.agent, action: 'deactivate' })}
          onClose={close}
        />
      ) : null}
    </div>
  );
}

import type { ManagerRow } from '@alocidadao/shared';
import { maskCpf } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleOff, Info, Mail, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../api';
import { errorCode } from '../occurrence/use-occurrence-actions';
import { useSession } from '../session/SessionProvider';
import { useCreateRequest } from '../shell/create-request';
import { usePanel } from '../shell/use-panel';
import { initialsOf } from '../shell/menu';
import { generalErrorMessage } from '../teams/team-errors';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { formatLastActive } from '../format/last-active';
import { useNow } from '../format/use-now';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { RowMenu } from '../ui/RowMenu';
import { inviteErrorMessage, inviteSentMessage } from '../ui/invite-errors';
import { Tabs } from '../ui/Tabs';
import { useToast } from '../ui/Toast';
import { TopBar } from '../ui/TopBar';
import { ManagerDialog } from './ManagerDialog';
import { departmentsKey, managersKey } from './managers-keys';
import { EmailText } from '../ui/EmailText';
import styles from './Managers.module.css';
import { SupportLinks } from '../support/SupportLinks';

const plural = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count} ${many}`;

/** Admins, gestores ativos e desativados; cada grupo por nome. */
function groupOf(row: ManagerRow): number {
  if (row.status === 'inactive') return 2;
  return row.role === 'tenant_admin' ? 0 : 1;
}

function sortRows(rows: ManagerRow[]): ManagerRow[] {
  return rows.toSorted((a, b) => groupOf(a) - groupOf(b) || a.name.localeCompare(b.name, 'pt-BR'));
}

function subtitle(rows: ManagerRow[]): string {
  const active = rows.filter((row) => row.status === 'active');
  const admins = active.filter((row) => row.role === 'tenant_admin').length;
  const managers = active.length - admins;
  return `${plural(managers, 'gestor', 'gestores')} · ${plural(admins, 'admin da prefeitura', 'admins da prefeitura')}`;
}

type Dialogs =
  | { kind: 'create' }
  | { kind: 'edit'; manager: ManagerRow }
  | { kind: 'deactivate'; manager: ManagerRow };

const TABS = [
  // A primeira aba não repete o título da página ("Equipes e agentes › Equipes e agentes", A331).
  { to: '/equipes', label: 'Equipes' },
  { to: '/equipes/gestores', label: 'Gestores' },
];

/** W6b · Gestores (aba da W6, só para o admin). */
export function ManagersPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  useCreateRequest(() => setDialog({ kind: 'create' }));
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: managersKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelManagers(tenantId)),
  });
  const rows = sortRows(query.data?.items ?? []);

  const toggle = useMutation({
    mutationFn: (input: { manager: ManagerRow; action: 'deactivate' | 'reactivate' }) =>
      session.withAuth(() =>
        api.panelUpdateManager(tenantId, input.manager.userId, { action: input.action }),
      ),
    onSuccess: async (_row, input) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: managersKey(tenantId) }),
        queryClient.invalidateQueries({ queryKey: departmentsKey(tenantId) }),
      ]);
      toast.show(
        input.action === 'deactivate'
          ? `Acesso de ${input.manager.name} desativado.`
          : `Acesso de ${input.manager.name} reativado.`,
      );
      setDialog(null);
    },
    onError: (error, input) => {
      // Reativar gestor que entrou na equipe Alô Cidadão: o banco recusa.
      const code = errorCode(error);
      setActionError(
        code === 'staff_account_not_allowed'
          ? 'Esta pessoa é da equipe Alô Cidadão. Use outro CPF.'
          : code === 'department_not_found'
            ? `Uma secretaria de ${input.manager.name} foi desligada pela equipe Alô Cidadão. Tire-a em Editar e reative de novo.`
            : generalErrorMessage(error),
      );
      setDialog(null);
    },
  });

  const resend = useMutation({
    mutationFn: (manager: ManagerRow) =>
      session.withAuth(() => api.panelResendManagerInvite(tenantId, manager.userId)),
    onSuccess: (result) => toast.show(inviteSentMessage(result.maskedEmail)),
    onError: (error) => setActionError(inviteErrorMessage(error)),
  });

  const now = useNow();
  const columns: DataTableColumn<ManagerRow>[] = [
    {
      key: 'name',
      header: 'Nome',
      width: 230,
      render: (row) => (
        <span className={styles.cell}>
          <span className={styles.avatar} aria-hidden="true">
            {initialsOf(row.name)}
          </span>
          <span className={`${styles.name} ${row.status === 'inactive' ? styles.inactive : ''}`}>
            {row.name}
          </span>
        </span>
      ),
    },
    {
      key: 'cpf',
      header: 'CPF',
      width: 150,
      // Sai no tablet (768–1279) para a tabela caber; o CPF continua no Editar.
      secondary: true,
      render: (row) => <span className={styles.muted}>{row.cpf ? maskCpf(row.cpf) : '—'}</span>,
    },
    {
      key: 'email',
      header: 'E-mail (recebe o código)',
      width: 270,
      render: (row) => (row.email ? <EmailText email={row.email} /> : '—'),
    },
    {
      key: 'departments',
      header: 'Secretarias',
      width: 200,
      render: (row) =>
        row.role === 'tenant_admin'
          ? 'Todas'
          : row.departments.length === 0
            ? '—'
            : row.departments.map((department) => department.name).join(', '),
    },
    {
      key: 'role',
      header: 'Papel',
      width: 130,
      render: (row) =>
        row.role === 'tenant_admin' ? (
          <span className={`${styles.badge} ${styles.admin}`}>Admin</span>
        ) : (
          <span className={styles.badge}>Gestor</span>
        ),
    },
    {
      // Como na tabela de agentes: quem já entra e quem ainda não usou o convite (A259).
      key: 'status',
      header: 'Situação',
      width: 170,
      stacked: true,
      cardLabel: false,
      render: (row) => (
        <span className={styles.status}>
          {row.status === 'inactive' ? (
            <Badge tone="muted" icon={<CircleOff aria-hidden="true" />}>
              Desativado
            </Badge>
          ) : row.lastActiveAt ? (
            <Badge tone="success" icon={<CircleCheck aria-hidden="true" />}>
              Ativo
            </Badge>
          ) : (
            <Badge tone="muted" icon={<Mail aria-hidden="true" />}>
              Convidado
            </Badge>
          )}
          {/* A ação comum da situação, à vista como em Agentes (A296): convidado reenvia o
              convite; desativado reativa. O admin da prefeitura só muda pelo suporte. */}
          {row.role === 'tenant_admin' ? null : row.status === 'inactive' ? (
            <button
              type="button"
              className={styles.quickAction}
              aria-label={`Reativar: ${row.name}`}
              onClick={() => {
                setActionError(null);
                toggle.mutate({ manager: row, action: 'reactivate' });
              }}
            >
              Reativar
            </button>
          ) : row.lastActiveAt ? null : (
            <button
              type="button"
              className={styles.quickAction}
              aria-label={`Reenviar convite: ${row.name}`}
              disabled={resend.isPending}
              onClick={() => {
                setActionError(null);
                resend.mutate(row);
              }}
            >
              Reenviar convite
            </button>
          )}
        </span>
      ),
    },
    {
      // No mesmo lugar que em Agentes: coluna própria (A296).
      key: 'last',
      header: 'Último acesso',
      width: 140,
      render: (row) => (
        <span className={styles.muted}>
          {formatLastActive(row.lastActiveAt ? new Date(row.lastActiveAt) : null, now)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      // O ⋯ tem 44 de toque: com 60, no tablet a coluna ficava com 47 e o botão passava dela.
      width: 80,
      stickyEnd: true,
      render: (row) =>
        row.role === 'tenant_admin' ? null : (
          <RowMenu
            label={row.name}
            items={[
              { label: 'Editar', onSelect: () => setDialog({ kind: 'edit', manager: row }) },
              // Convite só para quem ainda não entrou: quem já usa o painel não precisa (A259).
              ...(row.status === 'inactive' || row.lastActiveAt
                ? []
                : [
                    {
                      label: 'Reenviar convite',
                      onSelect: () => {
                        setActionError(null);
                        resend.mutate(row);
                      },
                    },
                  ]),
              row.status === 'inactive'
                ? {
                    label: 'Reativar',
                    onSelect: () => {
                      setActionError(null);
                      toggle.mutate({ manager: row, action: 'reactivate' });
                    },
                  }
                : {
                    label: 'Desativar',
                    tone: 'danger',
                    onSelect: () => {
                      setActionError(null);
                      setDialog({ kind: 'deactivate', manager: row });
                    },
                  },
            ]}
          />
        ),
    },
  ];

  const createButton = useRef<HTMLButtonElement>(null);
  // Diálogo aberto pela URL não tem botão de origem: ao fechar o cadastro, o foco vai para
  // "Novo gestor" (o lugar de onde ele se abre), e não para o começo da página.
  const close = () => {
    if (dialog?.kind === 'create') createButton.current?.focus();
    setDialog(null);
  };

  return (
    <div className={styles.page}>
      <TopBar
        title="Equipes e agentes"
        {...(query.data ? { subtitle: subtitle(rows) } : {})}
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<Plus size={16} aria-hidden="true" />}
            ref={createButton}
            onClick={() => setDialog({ kind: 'create' })}
          >
            Novo gestor
          </Button>
        }
      />
      <Tabs items={TABS} />
      <div className={styles.area}>
        {query.isError ? (
          <p className={styles.state} role="alert">
            {generalErrorMessage(query.error)}
          </p>
        ) : query.data ? (
          <>
            {actionError ? (
              <p className={styles.state} role="alert">
                {actionError}
              </p>
            ) : null}
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.userId}
              rowLabel={(row) => row.name}
            />
            <p className={styles.note}>
              <Info size={16} aria-hidden="true" />
              {/* Um só bloco de texto: a nota é flex, e os links virariam colunas soltas. */}
              <span>
                O gestor entra no painel com o CPF e recebe o código neste e-mail e vê só as
                ocorrências das secretarias marcadas. Quem muda o admin da prefeitura é o suporte do
                Alô Cidadão: <SupportLinks />.
              </span>
            </p>
          </>
        ) : null}
      </div>

      {dialog?.kind === 'create' ? <ManagerDialog onClose={close} /> : null}
      {dialog?.kind === 'edit' ? <ManagerDialog manager={dialog.manager} onClose={close} /> : null}
      {dialog?.kind === 'deactivate' ? (
        <ConfirmDialog
          title={`Desativar ${dialog.manager.name}?`}
          text={`${dialog.manager.name} deixa de entrar no painel. Dá para reativar depois.`}
          confirmLabel="Desativar"
          tone="danger"
          pending={toggle.isPending}
          onConfirm={() => toggle.mutate({ manager: dialog.manager, action: 'deactivate' })}
          onClose={close}
        />
      ) : null}
    </div>
  );
}

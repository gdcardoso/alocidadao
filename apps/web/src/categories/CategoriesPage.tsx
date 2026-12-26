import type { CategoryRow } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { departmentsKey } from '../managers/managers-keys';
import { generalErrorMessage } from '../teams/team-errors';
import { Button } from '../ui/Button';
import { CategorySquare } from '../ui/CategorySquare';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { Switch } from '../ui/Switch';
import { Tabs } from '../ui/Tabs';
import { errorCode, UNDO_WINDOW_MS } from '../occurrence/use-occurrence-actions';
import { useToast } from '../ui/Toast';
import { TopBar } from '../ui/TopBar';
import { CategoryEditor } from './CategoryEditor';
import { categoriesKey } from './category-keys';
import { CATEGORY_TABS } from './category-tabs';
import styles from './Categories.module.css';

type Editing = { kind: 'create' } | { kind: 'edit'; id: string };

/** W7 · Categorias: tabela com a chave "No app" e o painel de edição à direita. */
export function CategoriesPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Editing | null>(null);
  // Mudança não salva no editor: fechar ou abrir outra categoria pede confirmação.
  const dirtyRef = useRef(false);
  const onDirtyChange = useCallback((dirty: boolean) => {
    dirtyRef.current = dirty;
  }, []);
  const [discarding, setDiscarding] = useState<{ next: Editing | null } | null>(null);
  function changeEditing(next: Editing | null) {
    const same =
      next?.kind === editing?.kind &&
      (next?.kind !== 'edit' || (editing?.kind === 'edit' && editing.id === next.id));
    if (same) return;
    if (dirtyRef.current) {
      setDiscarding({ next });
      return;
    }
    setEditing(next);
  }
  const [actionError, setActionError] = useState<string | null>(null);
  // Mudança na espera do Desfazer: a chave já mostra o novo estado, mas nada foi enviado.
  const [pending, setPending] = useState<Record<string, boolean>>({});

  const query = useQuery({
    queryKey: categoriesKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelCategories(tenantId)),
  });
  const rows = (query.data?.items ?? []).toSorted((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const editedRow =
    editing?.kind === 'edit' ? rows.find((row) => row.id === editing.id) : undefined;

  const toggle = useMutation({
    mutationFn: (input: { category: CategoryRow; active: boolean }) =>
      session.withAuth(() =>
        api.panelUpdateCategory(tenantId, input.category.id, { active: input.active }),
      ),
    onSuccess: async (_row, input) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: categoriesKey(tenantId) }),
        queryClient.invalidateQueries({ queryKey: departmentsKey(tenantId) }),
      ]);
      toast.show(
        input.active
          ? `${input.category.name} aparece no app.`
          : `${input.category.name} não aparece mais no app.`,
      );
    },
    onError: (error, input) =>
      setActionError(
        errorCode(error) === 'department_not_found'
          ? `${input.category.name} é de uma secretaria desligada pela equipe Alô Cidadão. Mude a secretaria dela em Editar antes de ativar.`
          : generalErrorMessage(error),
      ),
  });

  const columns: DataTableColumn<CategoryRow>[] = [
    {
      key: 'name',
      header: 'Categoria',
      width: 210,
      render: (row) => (
        <span className={styles.cell}>
          <CategorySquare icon={row.icon ?? ''} iconGroup={row.iconGroup} size={32} />
          <span className={`${styles.name} ${row.active ? '' : styles.off}`}>{row.name}</span>
        </span>
      ),
    },
    {
      key: 'department',
      header: 'Secretaria responsável',
      width: 140,
      render: (r) => r.departmentName,
    },
    {
      key: 'radius',
      header: 'Raio para juntar',
      width: 150,
      render: (r) => `${r.clusterRadiusM} m`,
    },
    {
      key: 'active',
      header: 'No app',
      width: 80,
      render: (row) => (
        <Switch
          checked={pending[row.id] ?? row.active}
          label={`Mostrar ${row.name} no app`}
          disabled={toggle.isPending || row.id in pending}
          onChange={(active) => {
            setActionError(null);
            // Muda o que o cidadão vê no app: vai com Desfazer, como o Juntar (o envio espera).
            setPending((current) => ({ ...current, [row.id]: active }));
            const clear = () =>
              setPending((current) => {
                const next = { ...current };
                delete next[row.id];
                return next;
              });
            toast.show(
              active
                ? `${row.name} vai aparecer no app.`
                : `${row.name} vai sair do app dos cidadãos.`,
              {
                durationMs: UNDO_WINDOW_MS,
                action: {
                  label: 'Desfazer',
                  onClick: () => {
                    clear();
                    toast.show('Nada mudou no app.');
                  },
                },
                onExpire: () => toggle.mutate({ category: row, active }, { onSettled: clear }),
              },
            );
          }}
        />
      ),
    },
  ];

  return (
    <div className={styles.page}>
      <TopBar
        title="Categorias"
        subtitle="O que o cidadão pode escolher ao registrar uma solicitação"
        subtitleShort="O que o cidadão pode escolher."
        actions={
          // Contornado, como "Nova equipe" e "Novo gestor": criar é ação de configuração.
          <Button
            variant="secondary"
            size="sm"
            icon={<Plus size={16} aria-hidden="true" />}
            onClick={() => changeEditing({ kind: 'create' })}
          >
            Nova categoria
          </Button>
        }
      />
      <Tabs items={CATEGORY_TABS} />
      <div className={styles.area}>
        <div className={styles.list}>
          {query.isError ? (
            <p className={styles.state} role="alert">
              {generalErrorMessage(query.error)}
            </p>
          ) : null}
          {actionError ? (
            <p className={styles.state} role="alert">
              {actionError}
            </p>
          ) : null}
          {query.data ? (
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              rowLabel={(row) => `Editar ${row.name}`}
              onRowClick={(row) => changeEditing({ kind: 'edit', id: row.id })}
              openLabel="Editar"
              isSelected={(row) => editing?.kind === 'edit' && editing.id === row.id}
            />
          ) : null}
        </div>
        {editing?.kind === 'create' ? (
          <CategoryEditor
            key="new"
            onClose={() => changeEditing(null)}
            onDirtyChange={onDirtyChange}
          />
        ) : editedRow ? (
          <CategoryEditor
            key={editedRow.id}
            category={editedRow}
            onClose={() => changeEditing(null)}
            onDirtyChange={onDirtyChange}
          />
        ) : null}
      </div>
      {discarding ? (
        <ConfirmDialog
          title="Descartar as mudanças?"
          text={
            editing?.kind === 'create'
              ? 'A nova categoria ainda não foi criada. O que você preencheu se perde.'
              : 'As mudanças desta categoria ainda não foram salvas e se perdem.'
          }
          confirmLabel="Descartar"
          tone="danger"
          onClose={() => setDiscarding(null)}
          onConfirm={() => {
            dirtyRef.current = false;
            setEditing(discarding.next);
            setDiscarding(null);
          }}
        />
      ) : null}
    </div>
  );
}

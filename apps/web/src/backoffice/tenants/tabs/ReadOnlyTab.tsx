import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { useSession } from '../../../session/SessionProvider';
import { withCreateRequest } from '../../../shell/create-request';
import { Button } from '../../../ui/Button';
import { DataTable, type DataTableColumn } from '../../../ui/DataTable';
import styles from './ReadOnlyTab.module.css';

export interface ReadOnlyTabProps<T> {
  /** Parte da chave da consulta (`['backoffice', 'tenant', id, name]`). */
  name: string;
  tenantId: string;
  load: () => Promise<{ items: T[] }>;
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  rowLabel: (row: T) => string;
  hint: string;
  emptyText: string;
  errorText: string;
  panelPath: string;
  /** Rótulo do botão que entra no painel na seção certa ("Abrir Gestores no painel", A307). */
  panelLabel: string;
  onOpenPanel: (path: string) => void;
  /**
   * Cadastro que só existe no painel: o botão entra nele com o diálogo de cadastro aberto. Fica no
   * topo quando há linhas e no estado vazio, junto do texto que explica onde se cadastra.
   */
  create?: { label: string; emptyText: string };
  /** Texto extra acima da tabela (contagem, por exemplo). */
  children?: ReactNode;
  /** Linha de apoio do cartão do celular (`DataTable cardMeta`). */
  cardMeta?: (row: T) => ReactNode;
}

/** Lista só leitura de uma aba da P3: carrega, mostra a tabela e leva ao painel. */
export function ReadOnlyTab<T>({
  name,
  tenantId,
  load,
  columns,
  rowKey,
  rowLabel,
  hint,
  emptyText,
  errorText,
  panelPath,
  panelLabel,
  onOpenPanel,
  create,
  children,
  cardMeta,
}: ReadOnlyTabProps<T>) {
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['backoffice', 'tenant', tenantId, name],
    queryFn: () => session.withAuth(load),
  });
  const rows = query.data?.items ?? [];
  const empty = query.data !== undefined && rows.length === 0;
  const createButton = create ? (
    <Button
      size="sm"
      icon={<Plus size={16} aria-hidden="true" />}
      onClick={() => onOpenPanel(withCreateRequest(panelPath))}
    >
      {create.label}
    </Button>
  ) : null;

  return (
    <div className={styles.column}>
      <div className={styles.header}>
        <p className={styles.hint}>{hint}</p>
        <div className={styles.actions}>
          {/* Com a lista (ou o erro) na tela; sem linhas, o botão fica no estado vazio. */}
          {rows.length > 0 || query.isError ? createButton : null}
          <Button variant="secondary" size="sm" onClick={() => onOpenPanel(panelPath)}>
            {panelLabel}
          </Button>
        </div>
      </div>
      {query.isError ? (
        <div role="alert" className={styles.error}>
          <p>{errorText}</p>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : null}
      {children}
      {query.isPending ? <p className={styles.state}>Carregando…</p> : null}
      {empty ? (
        <div className={create ? styles.empty : undefined}>
          <p className={create ? styles.emptyTitle : styles.state}>{emptyText}</p>
          {create ? (
            <>
              <p className={styles.state}>{create.emptyText}</p>
              {createButton}
            </>
          ) : null}
        </div>
      ) : null}
      {rows.length > 0 ? (
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={rowKey}
          rowLabel={rowLabel}
          cardMeta={cardMeta}
        />
      ) : null}
    </div>
  );
}

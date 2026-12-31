import type { CSSProperties, ReactNode } from 'react';
import styles from './DataTable.module.css';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  /**
   * Título ordenável (#49), no lugar do texto de `header` no `<th>` (o `header` segue como rótulo
   * do cartão). Com `ariaSort`, a direção da coluna ativa para o leitor de tela.
   */
  sortHeader?: ReactNode;
  ariaSort?: 'ascending' | 'descending';
  /** Largura da coluna no desenho, em px; a tabela reparte o espaço nessa proporção. */
  width: number;
  render: (row: T) => ReactNode;
  /**
   * Presa à direita quando a tabela rola de lado (a coluna do ⋯): a ação da linha nunca some
   * atrás da rolagem.
   */
  stickyEnd?: boolean;
  /**
   * Coluna secundária: sai da tela entre 768 e 1279 (menu em trilho), onde não há espaço para
   * todas; no celular volta como linha do cartão.
   */
  secondary?: boolean;
  /**
   * Valor de várias linhas (prazo, atraso, desde quando): no cartão do celular, o rótulo fica na
   * altura da primeira linha, não no meio, onde parecia ser de outra linha.
   */
  stacked?: boolean;
  /**
   * Fica na tabela compacta ao lado da gaveta (de 1280 para cima, com `cards`). Se nenhuma coluna
   * marca, todas ficam; se alguma marca, as outras saem nessa faixa (no cartão, todas voltam).
   * `'wide'`: só a partir de 1440 (a 1280 a lista tem 536 e o "Abrir" seria cortado).
   */
  beside?: boolean | 'wide';
  /**
   * Largura (px) na tabela compacta ao lado da gaveta, quando difere de `width`: ali a coluna
   * principal precisa da sobra que as colunas de selo e prazo não usam.
   */
  besideWidth?: number;
  /**
   * No cartão (celular e tabela estreita), a coluna sai: o valor já vem na linha de apoio do
   * título (`cardMeta`), em vez de uma linha "Rótulo: valor" própria. O título do cartão é a
   * primeira coluna sem `cardHide`.
   */
  cardHide?: boolean;
  /**
   * `false`: no cartão, a célula vai sem o rótulo "Coluna:" (o conteúdo já se explica, como o selo
   * de status ou "Atrasada há 3 dias").
   */
  cardLabel?: boolean;
}

export interface DataTableProps<T> {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /**
   * Id posto na linha (`data-row-id`): a volta da tela cheia da ocorrência põe essa linha à vista
   * e devolve o foco a ela.
   */
  rowId?: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** Nome acessível da linha clicável. */
  rowLabel: (row: T) => string;
  /** Linhas de 48 px (registro de uma linha só, como a Auditoria); o padrão é 64. */
  dense?: boolean;
  /**
   * Rótulo da ação de linha, mostrado numa coluna no fim ("Abrir" por padrão; "Editar" onde a
   * linha abre um editor). A linha inteira continua clicável; o rótulo só deixa isso à vista.
   */
  openLabel?: string;
  /** Linha destacada (a da gaveta aberta). */
  isSelected?: (row: T) => boolean;
  /**
   * Modo cartão em qualquer largura: ao lado da gaveta, a tabela de 1440 ficava com 700 e as
   * colunas se espremiam (o "Abrir" cortava o Prazo).
   */
  cards?: boolean;
  /**
   * Linha de apoio sob o título, só no cartão ("Nenhuma prefeitura · Lista base · Ativa"): junta
   * numa leitura as colunas `cardHide`, e o cartão de ~150 px cai para ~70.
   */
  cardMeta?: (row: T) => ReactNode;
}

function cellClass<T>(column: DataTableColumn<T>, besideOnly: boolean): string | undefined {
  const classes = [
    column.stickyEnd && styles.stickyEnd,
    column.secondary && styles.secondary,
    column.stacked && styles.stacked,
    column.cardHide && styles.cardHide,
    besideOnly && !column.beside && styles.besideHide,
    column.beside === 'wide' && styles.besideWide,
  ];
  return classes.filter(Boolean).join(' ') || undefined;
}

/** Largura da coluna da ação de linha ("Abrir"). */
const OPEN_WIDTH = 96;

/**
 * Tabela do Pencil (W5): superfície com borda e raio 12, cabeçalho de 44, linhas de 64.
 * A linha clicável também é acessível pelo teclado (Enter e espaço).
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  rowId,
  onRowClick,
  rowLabel,
  dense = false,
  openLabel = 'Abrir',
  isSelected,
  cards = false,
  cardMeta,
}: DataTableProps<T>) {
  // Linha clicável sem coluna de ações: ganha a ação "Abrir" à vista, como a Triagem e a Fila.
  const besideOnly = columns.some((column) => column.beside);
  const showOpen = Boolean(onRowClick) && !columns.some((column) => column.stickyEnd);
  // Título do cartão: a primeira coluna que fica no cartão (o "#" de Interesse sai com `cardHide`).
  const titleIndex = Math.max(
    0,
    columns.findIndex((column) => !column.cardHide),
  );
  // As larguras do desenho viram proporções: a tabela ocupa a largura disponível e as colunas
  // apertam juntas. Abaixo de 70% da soma, ela para de apertar e rola de lado.
  const total =
    columns.reduce((sum, column) => sum + column.width, 0) + (showOpen ? OPEN_WIDTH : 0);
  // Entre 768 e 1279 as secundárias saem: o mínimo conta só as que ficam, senão a tabela rola
  // à toa e a coluna presa cobre a vizinha (o Prazo de Em atendimento a 820).
  const compact = total - columns.reduce((sum, c) => sum + (c.secondary ? c.width : 0), 0);
  // Ao lado da gaveta (1280+), as proporções contam só as colunas `beside`: senão o "Abrir"
  // ficava com a fatia de quando havia seis colunas e era cortado.
  const open = showOpen ? OPEN_WIDTH : 0;
  const besideOf = (c: DataTableColumn<T>) => c.besideWidth ?? c.width;
  const besideTotal = besideOnly
    ? columns.reduce((sum, c) => sum + (c.beside ? besideOf(c) : 0), 0) + open
    : total;
  // De 1280 a 1439 saem também as `'wide'`.
  const besideNarrowTotal = besideOnly
    ? columns.reduce((sum, c) => sum + (c.beside === true ? besideOf(c) : 0), 0) + open
    : total;
  const widths = (
    width: number,
    beside: DataTableColumn<T>['beside'] | 'open',
    besideWidth: number = width,
  ) =>
    ({
      '--col-w': `${(width / total) * 100}%`,
      '--col-w-beside':
        !besideOnly || beside
          ? `${((besideOnly ? besideWidth : width) / besideTotal) * 100}%`
          : '0%',
      '--col-w-beside-narrow':
        !besideOnly || beside === true || beside === 'open'
          ? `${((besideOnly ? besideWidth : width) / besideNarrowTotal) * 100}%`
          : '0%',
    }) as CSSProperties;
  return (
    <div
      className={[styles.wrap, cards && styles.cards, dense && styles.dense]
        .filter(Boolean)
        .join(' ')}
    >
      <table
        className={styles.table}
        style={
          {
            '--table-min': `${Math.round(total * 0.7)}px`,
            '--table-min-compact': `${Math.round(compact * 0.7)}px`,
          } as CSSProperties
        }
      >
        <colgroup>
          {columns.map((column) => (
            <col
              key={column.key}
              className={
                [
                  column.secondary && styles.secondary,
                  besideOnly && !column.beside && styles.besideHide,
                  column.beside === 'wide' && styles.besideWide,
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              style={widths(column.width, column.beside, column.besideWidth)}
            />
          ))}
          {showOpen ? <col style={widths(OPEN_WIDTH, 'open')} /> : null}
        </colgroup>
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cellClass(column, besideOnly)}
                aria-sort={column.ariaSort}
              >
                {/* Coluna de ações sem título à vista: o leitor de tela ouve "Ações". */}
                {column.sortHeader ??
                  (column.header || <span className={styles.srOnly}>Ações</span>)}
              </th>
            ))}
            {showOpen ? (
              <th scope="col" className={styles.stickyEnd}>
                <span className={styles.srOnly}>Ações</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              className={onRowClick ? styles.clickable : undefined}
              data-row-id={rowId?.(row)}
              data-selected={isSelected?.(row) ?? false}
              aria-current={isSelected?.(row) || undefined}
              tabIndex={onRowClick ? 0 : undefined}
              aria-label={onRowClick ? rowLabel(row) : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={
                onRowClick
                  ? (event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onRowClick(row);
                      }
                    }
                  : undefined
              }
            >
              {columns.map((column, index) => (
                <td
                  key={column.key}
                  className={
                    [cellClass(column, besideOnly), index === titleIndex && styles.cardTitle]
                      .filter(Boolean)
                      .join(' ') || undefined
                  }
                  data-label={column.cardLabel === false ? '' : column.header}
                >
                  {column.render(row)}
                  {index === titleIndex && cardMeta ? (
                    <span className={styles.cardMeta}>{cardMeta(row)}</span>
                  ) : null}
                </td>
              ))}
              {showOpen ? (
                // Só visual: o foco e o nome acessível ficam na linha (Enter abre).
                <td className={styles.stickyEnd}>
                  <span className={styles.open} aria-hidden="true">
                    {openLabel}
                  </span>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

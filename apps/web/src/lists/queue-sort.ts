import {
  DEFAULT_QUEUE_SORT,
  FIRST_SORT_ORDER,
  type QueueSort,
  type QueueSortChoice,
  type SortOrder,
} from '@alocidadao/shared';

/** Nome do critério na URL (`?ordem=prazo`): o painel fala português na barra de endereço. */
const URL_NAMES: Record<QueueSort, string> = { opened: 'abertura', stage: 'etapa', due: 'prazo' };

/** A ordem da URL; fora dos critérios da aba, a padrão (abertura mais recente). */
export function readQueueSort<S extends QueueSort>(
  params: URLSearchParams,
  allowed: readonly S[],
): QueueSortChoice<S | 'opened'> {
  const name = params.get('ordem');
  const sort = allowed.find((candidate) => URL_NAMES[candidate] === name);
  if (!sort) return { sort: 'opened', order: 'desc' };
  const direction = params.get('sentido');
  const order: SortOrder =
    direction === 'asc' || direction === 'desc' ? direction : FIRST_SORT_ORDER[sort];
  return { sort, order };
}

/** Grava a ordem na URL. A padrão não aparece, e a direção só quando difere do primeiro clique. */
export function writeQueueSort(search: URLSearchParams, choice: QueueSortChoice): void {
  const isDefault =
    choice.sort === DEFAULT_QUEUE_SORT.sort && choice.order === DEFAULT_QUEUE_SORT.order;
  if (isDefault) search.delete('ordem');
  else search.set('ordem', URL_NAMES[choice.sort]);
  if (isDefault || choice.order === FIRST_SORT_ORDER[choice.sort]) search.delete('sentido');
  else search.set('sentido', choice.order);
}

/** `aria-sort` do `<th>`: a coluna ativa diz a direção; as outras, nada. */
export function ariaSort(
  choice: QueueSortChoice,
  column: QueueSort,
): 'ascending' | 'descending' | undefined {
  if (choice.sort !== column) return undefined;
  return choice.order === 'asc' ? 'ascending' : 'descending';
}

/** Clique num título: a mesma coluna inverte; outra coluna começa na direção dela. */
export function nextQueueSort(current: QueueSortChoice, column: QueueSort): QueueSortChoice {
  if (current.sort === column) {
    return { sort: column, order: current.order === 'asc' ? 'desc' : 'asc' };
  }
  return { sort: column, order: FIRST_SORT_ORDER[column] };
}

const DESCRIPTIONS: Record<QueueSort, Record<SortOrder, string>> = {
  opened: { desc: 'abertura mais recente primeiro', asc: 'abertura mais antiga primeiro' },
  due: { asc: 'prazo mais próximo primeiro', desc: 'prazo mais distante primeiro' },
  stage: { asc: 'etapa de A a Z', desc: 'etapa de Z a A' },
};

/** A ordem ativa em poucas palavras, para o subtítulo: "abertura mais recente primeiro". */
export function describeQueueSort(choice: QueueSortChoice): string {
  return DESCRIPTIONS[choice.sort][choice.order];
}

const ANNOUNCEMENTS: Record<QueueSort, Record<SortOrder, string>> = {
  opened: { desc: 'abertura, mais recentes primeiro', asc: 'abertura, mais antigas primeiro' },
  due: { asc: 'prazo, mais próximos primeiro', desc: 'prazo, mais distantes primeiro' },
  stage: { asc: 'etapa atual, de A a Z', desc: 'etapa atual, de Z a A' },
};

/** O que a região viva diz quando a ordem muda: "Ordenado por abertura, mais recentes primeiro". */
export function announceQueueSort(choice: QueueSortChoice): string {
  return `Ordenado por ${ANNOUNCEMENTS[choice.sort][choice.order]}`;
}

/** O que a ordem precisa de cada linha para juntar as filas no cliente. */
export interface SortableRow {
  occurrenceId: string;
  protocol: string;
  openedAt: string;
  stepDueAt?: string | null;
  stepName?: string;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Comparador com as mesmas regras do `ORDER BY` da API (`panel/queue-order.ts`): a junção das
 * filas de várias secretarias, em Todas, sai na mesma ordem que uma fila só.
 */
export function compareQueueRows(
  choice: QueueSortChoice,
): (a: SortableRow, b: SortableRow) => number {
  const sign = choice.order === 'asc' ? 1 : -1;
  const byId = (a: SortableRow, b: SortableRow) => compareText(a.occurrenceId, b.occurrenceId);
  const byDueAsc = (a: SortableRow, b: SortableRow) => {
    const left = a.stepDueAt ?? null;
    const right = b.stepDueAt ?? null;
    if (left === right) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return compareText(left, right);
  };
  if (choice.sort === 'due') {
    return (a, b) => {
      const left = a.stepDueAt ?? null;
      const right = b.stepDueAt ?? null;
      if (left !== right) {
        // Sem prazo no fim, nas duas direções.
        if (left === null) return 1;
        if (right === null) return -1;
        return sign * compareText(left, right);
      }
      return -compareText(a.openedAt, b.openedAt) || byId(a, b);
    };
  }
  if (choice.sort === 'stage') {
    return (a, b) =>
      sign * compareText((a.stepName ?? '').toLowerCase(), (b.stepName ?? '').toLowerCase()) ||
      byDueAsc(a, b) ||
      byId(a, b);
  }
  return (a, b) =>
    sign * compareText(a.openedAt, b.openedAt) ||
    sign * compareText(a.protocol, b.protocol) ||
    byId(a, b);
}

const OPTION_LABELS: Record<QueueSort, Record<SortOrder, string>> = {
  opened: { desc: 'abertura mais recente', asc: 'abertura mais antiga' },
  due: { asc: 'prazo mais próximo', desc: 'prazo mais distante' },
  stage: { asc: 'etapa de A a Z', desc: 'etapa de Z a A' },
};

/** Opções do seletor "Ordenar por" das listas sem tabela: cada critério nas duas direções. */
export function queueSortOptions(
  allowed: readonly QueueSort[],
): { value: string; label: string }[] {
  return allowed.flatMap((sort) => {
    const first = FIRST_SORT_ORDER[sort];
    const second: SortOrder = first === 'asc' ? 'desc' : 'asc';
    return [first, second].map((order) => ({
      value: `${sort}-${order}`,
      label: OPTION_LABELS[sort][order],
    }));
  });
}

/** O valor de uma opção de `queueSortOptions` de volta para a escolha. */
export function parseQueueSortOption(value: string): QueueSortChoice {
  const [sort, order] = value.split('-') as [QueueSort, SortOrder];
  return { sort, order };
}

/** O texto da opção ativa: "abertura mais recente". */
export function queueSortLabel(choice: QueueSortChoice): string {
  return OPTION_LABELS[choice.sort][choice.order];
}

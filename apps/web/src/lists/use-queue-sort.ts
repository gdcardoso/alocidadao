import type { QueueSort, QueueSortChoice } from '@alocidadao/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { announceQueueSort, nextQueueSort, readQueueSort, writeQueueSort } from './queue-sort';

/**
 * A ordem de uma aba de "Minha fila", guardada na URL (`ordem` e `sentido`) com os filtros (#49).
 * `announcement` só existe depois de uma troca feita pela pessoa: abrir a página não anuncia nada.
 */
export function useQueueSort<S extends QueueSort>(allowed: readonly S[]) {
  const [params, setParams] = useSearchParams();
  const choice = readQueueSort(params, allowed);
  const [announcement, setAnnouncement] = useState('');
  function setSort(next: QueueSortChoice) {
    setParams(
      (previous) => {
        const search = new URLSearchParams(previous);
        writeQueueSort(search, next);
        return search;
      },
      { replace: true },
    );
    setAnnouncement(announceQueueSort(next));
  }
  /** Clique num título: a mesma coluna inverte; outra começa na direção dela. */
  function sortBy(column: QueueSort) {
    setSort(nextQueueSort(choice, column));
  }
  return { choice, sortBy, setSort, announcement };
}

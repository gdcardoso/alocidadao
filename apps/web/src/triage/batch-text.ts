import { withTeam } from '../format/team';

/** Textos do atribuir em lote da triagem. */

export function occurrencesLabel(count: number): string {
  return count === 1 ? '1 ocorrência' : `${count} ocorrências`;
}

/** Aviso do fim do lote: quantas foram e o que ficou para trás (e por quê). */
export function batchSummary(
  teamName: string,
  counts: { done: number; skipped: number; blocked?: number; failed: number },
): string {
  const parts: string[] = [];
  if (counts.done > 0) {
    parts.push(
      counts.done === 1
        ? `1 ocorrência atribuída ${withTeam(teamName, 'a')}.`
        : `${counts.done} ocorrências atribuídas ${withTeam(teamName, 'a')}.`,
    );
  }
  if (counts.skipped > 0) {
    parts.push(
      counts.skipped === 1
        ? '1 já tinha saído da triagem.'
        : `${counts.skipped} já tinham saído da triagem.`,
    );
  }
  const blocked = counts.blocked ?? 0;
  if (blocked > 0) {
    parts.push(
      blocked === 1
        ? '1 tem relato parecido sem decisão: continua na triagem.'
        : `${blocked} têm relato parecido sem decisão: continuam na triagem.`,
    );
  }
  if (counts.failed > 0) {
    parts.push(
      counts.failed === 1
        ? '1 não foi atribuída: continua na fila para tentar de novo.'
        : `${counts.failed} não foram atribuídas: continuam na fila para tentar de novo.`,
    );
  }
  return parts.join(' ');
}

import type { OccurrenceStepEventRow } from '@alocidadao/shared';

/** A contestação que ainda espera um novo atendimento (J01). */
export interface PendingContest {
  at: string;
  /** O que o cidadão escreveu ao contestar. */
  comment: string | null;
  /** O texto publicado antes da contestação: o atendimento que, para ele, não resolveu. */
  previousNote: string | null;
}

/**
 * A última contestação do cidadão, se nenhuma conclusão em campo veio depois dela (a mesma regra
 * do `contestedAt` da Triagem). Sem isso, a ocorrência contestada voltava à Triagem igual a um
 * relato novo, com o comentário só no fim do histórico recolhido.
 */
export function pendingContest(history: readonly OccurrenceStepEventRow[]): PendingContest | null {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const event = history[index]!;
    if (event.trigger === 'field_complete') return null;
    if (event.trigger !== 'citizen_contest') continue;
    const published = history
      .slice(0, index)
      .findLast((earlier) => earlier.visibleToCitizen && earlier.comment);
    return {
      at: event.createdAt,
      comment: event.comment,
      previousNote: published?.comment ?? null,
    };
  }
  return null;
}

/** Instruções sugeridas ao reatribuir uma ocorrência contestada: o agente vê a reclamação. */
export function contestInstructions(contest: PendingContest): string {
  const said = contest.comment ? `: “${contest.comment}”` : '.';
  return `Retorno: o cidadão contestou o atendimento anterior${said}`;
}

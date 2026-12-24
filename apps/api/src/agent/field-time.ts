/** Tolerância para a hora do campo à frente da chegada (relógios e rede nunca batem exato). */
export const FIELD_TIME_FUTURE_TOLERANCE_MS = 2 * 60_000;

export interface FieldTimeInput {
  /** Hora do aparelho quando o agente fez a ação. */
  occurredAt: Date;
  /** Hora do aparelho neste envio; null no app antigo, que não manda. */
  sentAt: Date | null;
  /** Hora do servidor na chegada. */
  receivedAt: Date;
  /** Hora do último evento da atividade (`coalesce(occurred_at, created_at)`); null sem evento. */
  previousEventAt: Date | null;
}

export interface FieldTime {
  /** Hora do campo a gravar em `status_events.occurred_at` e `completed_at`. */
  at: Date;
  /** A hora do aparelho foi desconsiderada e vale a chegada. */
  adjusted: boolean;
  /** Diferença de relógio medida (`receivedAt − sentAt`); null sem `sentAt`. */
  skewMs: number | null;
}

/**
 * Hora do campo de uma ação do agente (#22). Com `sentAt`, corrige o relógio do aparelho pela
 * diferença medida no envio: `campo = occurredAt + (receivedAt − sentAt)`. Assim um relógio
 * errado, mas estável, dá a hora certa. Sem `sentAt` (app antigo), vale `occurredAt` como veio.
 *
 * Limites: mais de 2 min à frente da chegada, ou antes do evento anterior da atividade (o relógio
 * mudou entre a ação e o envio), vale a chegada, com `adjusted`. Dentro da tolerância, a hora à
 * frente fica na chegada: o painel nunca mostra trabalho feito no futuro.
 */
export function resolveFieldTime(input: FieldTimeInput): FieldTime {
  const received = input.receivedAt.getTime();
  const skewMs = input.sentAt ? received - input.sentAt.getTime() : null;
  const field = input.occurredAt.getTime() + (skewMs ?? 0);

  const tooFarAhead = field > received + FIELD_TIME_FUTURE_TOLERANCE_MS;
  const beforePrevious = input.previousEventAt !== null && field < input.previousEventAt.getTime();
  if (Number.isNaN(field) || tooFarAhead || beforePrevious) {
    return { at: new Date(received), adjusted: true, skewMs };
  }
  return { at: new Date(Math.min(field, received)), adjusted: false, skewMs };
}

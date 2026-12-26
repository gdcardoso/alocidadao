import type { PanelChallengeResponse } from '@alocidadao/shared';

/**
 * O desafio do código em andamento, guardado na aba (`sessionStorage`): quem recarrega a página
 * na etapa do código, ao pedir de novo e cair no limite de reenvio, volta para digitar o código
 * que já chegou, em vez de esperar sem ter o que fazer (A256). Só o id do desafio e o e-mail
 * mascarado; o código nunca é guardado.
 */
const KEY = 'alocidadao:panel-challenge';

interface Stored {
  cpf: string;
  challenge: PanelChallengeResponse;
  expiresAt: number;
}

export function savePendingChallenge(
  cpf: string,
  challenge: PanelChallengeResponse,
  now: number,
): void {
  const stored: Stored = { cpf, challenge, expiresAt: now + challenge.expiresInSeconds * 1000 };
  try {
    sessionStorage.setItem(KEY, JSON.stringify(stored));
  } catch {
    // Sem armazenamento (modo privado restrito): segue sem a retomada.
  }
}

/** O desafio ainda válido deste CPF, com o tempo que resta, ou null. */
export function loadPendingChallenge(cpf: string, now: number): PanelChallengeResponse | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Stored;
    const left = Math.floor((stored.expiresAt - now) / 1000);
    if (stored.cpf !== cpf || left < 60) return null;
    return { ...stored.challenge, expiresInSeconds: left };
  } catch {
    return null;
  }
}

export function clearPendingChallenge(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nada a limpar.
  }
}

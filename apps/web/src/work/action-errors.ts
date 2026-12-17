import { ApiError } from '@alocidadao/api-client';

/**
 * Falha de uma ação: diz o que não aconteceu (nada foi aplicado) e o que fazer. Erro da API,
 * tentar de novo; sem resposta (rede), conferir a internet antes.
 * Ex.: `A ocorrência não foi atribuída. Tente de novo.`
 */
export function actionFailedMessage(notDone: string, error: unknown): string {
  return error instanceof ApiError
    ? `${notDone} Tente de novo.`
    : `${notDone} Confira sua internet e tente de novo.`;
}

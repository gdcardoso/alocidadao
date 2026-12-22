import { ApiError } from '@alocidadao/api-client';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';

/** Campo extra de texto do corpo de um `ApiError` (ex.: `teamName`). */
export function apiErrorField(error: unknown, key: string): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const value = (error.body as Record<string, unknown> | null)?.[key];
  return typeof value === 'string' ? value : undefined;
}

/** Mensagem geral para falhas que o diálogo não trata no campo. */
export function generalErrorMessage(error: unknown): string {
  return error instanceof ApiError ? UNEXPECTED_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE;
}

/** "equipe X" ou "equipes X e Y". */
export function teamsLabel(names: readonly string[]): string {
  if (names.length === 1) return `equipe ${names[0]}`;
  return `equipes ${new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(names)}`;
}

/** Recusa de desativar, reativar ou cadastrar de novo quem tem equipe fora do alcance. */
export const OUT_OF_SCOPE_MESSAGE =
  'Este agente também está em equipes de outras secretarias. Só o admin da prefeitura pode desativá-lo ou reativá-lo.';

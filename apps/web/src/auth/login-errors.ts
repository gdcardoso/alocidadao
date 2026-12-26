import { ApiError } from '@alocidadao/api-client';

export const INVALID_CPF_MESSAGE = 'Confira o CPF.';
export const NETWORK_ERROR_MESSAGE =
  'Não foi possível conectar. Confira sua internet e tente de novo.';
export const UNEXPECTED_ERROR_MESSAGE = 'Não foi possível concluir. Tente de novo.';

const MESSAGES: Record<string, string> = {
  panel_access_not_found:
    'Não encontramos acesso ao painel para este CPF. Fale com o administrador do Alô Cidadão na sua prefeitura.',
  code_invalid: 'Código incorreto. Confira e tente de novo.',
  code_expired: 'O código expirou. Peça um novo.',
  code_locked: 'Muitas tentativas. Peça um novo código.',
};

/** `m:ss`, como na contagem do reenvio (`0:45`). */
export function formatCountdown(totalSeconds: number): string {
  const seconds = Math.max(0, Math.ceil(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function errorCode(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || !('code' in body)) return undefined;
  return typeof body.code === 'string' ? body.code : undefined;
}

function retryAfter(body: unknown): number {
  if (typeof body !== 'object' || body === null || !('retryAfterSeconds' in body)) return 0;
  return typeof body.retryAfterSeconds === 'number' ? body.retryAfterSeconds : 0;
}

/**
 * Aviso do 429 no pedido de código. "Aguarde 18:50" parecia um horário e não dizia o motivo:
 * agora diz que foram vários pedidos e quando dá para pedir de novo, em minutos ou segundos.
 */
export function codeRateLimitMessage(error: ApiError): string {
  const seconds = Math.max(1, Math.ceil(retryAfter(error.body)));
  // A contagem já está no botão ("Enviar código em 45 s"): aqui, o que fazer enquanto isso (A282).
  if (seconds < 60) return 'Um código foi pedido há pouco para este CPF. Confira o e-mail.';
  return `Você já pediu vários códigos. Peça outro em ${Math.ceil(seconds / 60)} min.`;
}

/** Segundos até poder pedir outro código (429), ou 0. */
export function codeRateLimitSeconds(error: unknown): number {
  return isCodeRateLimit(error) ? Math.max(1, Math.ceil(retryAfter((error as ApiError).body))) : 0;
}

/** Quanto falta, no botão: "em 45 s", "em 19 min" (m:ss parecia horário). */
export function waitLabel(seconds: number): string {
  return seconds < 60 ? `em ${seconds} s` : `em ${Math.ceil(seconds / 60)} min`;
}

/** Espera por limite de pedidos: não é erro do que a pessoa digitou, e o campo não fica inválido. */
export function isCodeRateLimit(error: unknown): boolean {
  return error instanceof ApiError && error.status === 429;
}

/** Mensagem do login para um erro do pedido de código ou da verificação. */
export function loginErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return NETWORK_ERROR_MESSAGE;
  if (error.status === 429) return codeRateLimitMessage(error);
  const code = errorCode(error.body);
  return (code && MESSAGES[code]) ?? UNEXPECTED_ERROR_MESSAGE;
}

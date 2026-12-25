/** O número do protocolo tem 6 dígitos (`2026-000007`). */
const PROTOCOL_DIGITS = 6;
const PROTOCOL_WITH_YEAR = /^\d{4}-\d{1,6}$/;
const PROTOCOL_NUMBER = /^0*[1-9]\d{0,5}$/;
/** Abaixo disso a API não procura no endereço. */
const MIN_ADDRESS_LENGTH = 3;

/** Só o número do protocolo ("7", "000120"), sem os zeros à esquerda; undefined se não for. */
function spokenNumber(term: string): string | undefined {
  return PROTOCOL_NUMBER.test(term) ? String(Number(term)) : undefined;
}

/**
 * O que dizer quando a busca não acha nada. Com cara de protocolo, fala do protocolo (a pessoa
 * já buscou pelo número; mandar buscar pelo número de novo não ajuda); senão, ensina o formato.
 */
export function emptySearchText(term: string): { title: string; help: string } {
  const spoken = spokenNumber(term);
  if (spoken) {
    const address = term.length >= MIN_ADDRESS_LENGTH ? ` nem endereço com “${term}”` : '';
    return {
      title: `Nenhum protocolo com o número ${spoken}${address}.`,
      help: 'Confira o número com quem relatou ou busque pelo endereço.',
    };
  }
  if (PROTOCOL_WITH_YEAR.test(term)) {
    return {
      title: `Nenhum protocolo ${term}.`,
      help: 'Confira o número com quem relatou ou busque pelo endereço.',
    };
  }
  return {
    title: `Nada encontrado para “${term}”.`,
    help: 'Busque pelo número do protocolo (7 ou 2026-000007) ou pelo endereço.',
  };
}

/**
 * Um número que achou só endereços ("120" achou a Rua 3, 120): diz que não há protocolo com ele,
 * para a pessoa não abrir um endereço achando que é o protocolo. Undefined quando um dos
 * resultados é o protocolo ou quando o texto não é um número.
 */
export function addressOnlyNote(term: string, protocols: readonly string[]): string | undefined {
  const spoken = spokenNumber(term);
  if (!spoken || protocols.length === 0) return undefined;
  const suffix = `-${spoken.padStart(PROTOCOL_DIGITS, '0')}`;
  if (protocols.some((protocol) => protocol.endsWith(suffix))) return undefined;
  return `Nenhum protocolo com o número ${spoken}. Endereços com “${term}”:`;
}

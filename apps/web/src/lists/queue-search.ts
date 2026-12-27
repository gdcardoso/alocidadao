import { normalizeSearch } from '../map/search-filter';

/**
 * Busca nas filas que já vêm inteiras (Em atendimento, Minha fila; até 200 linhas): o protocolo
 * pelo número que se fala ao telefone, como na busca do mapa ("7", "000007" e "2026-7" acham a
 * 2026-000007), ou um trecho do endereço, sem acento nem caixa (A324).
 */
export function matchesQueueSearch(
  row: { protocol: string; address: string | null },
  term: string,
): boolean {
  const query = term.trim();
  if (!query) return true;
  const spoken = /^(?:(\d{4})-)?0*(\d+)$/.exec(query);
  if (spoken) {
    const [, year, number] = spoken;
    const protocol = /^(\d{4})-0*(\d+)$/.exec(row.protocol);
    if (protocol && protocol[2] === number && (!year || protocol[1] === year)) return true;
  }
  return normalizeSearch(row.address ?? '').includes(normalizeSearch(query));
}

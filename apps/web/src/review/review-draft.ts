/**
 * Rascunho da Revisão por atividade: o texto para o cidadão e as fotos marcadas sobrevivem à
 * troca de item na fila (e a recarregar a aba). Some quando a decisão é enviada. Fica no
 * `sessionStorage` desta aba; sem ele (modo privado, bloqueado), só na memória.
 */
export interface ReviewDraft {
  note: string;
  checked: string[];
}

const memory = new Map<string, ReviewDraft>();
const storageKey = (tenantId: string, workOrderId: string) =>
  `revisao:rascunho:${tenantId}:${workOrderId}`;

export function loadReviewDraft(tenantId: string, workOrderId: string): ReviewDraft | null {
  const key = storageKey(tenantId, workOrderId);
  let raw: string | null;
  try {
    raw = sessionStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null; // Sem armazenamento: vale a memória.
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ReviewDraft>;
    if (typeof parsed.note !== 'string' || !Array.isArray(parsed.checked)) return null;
    return { note: parsed.note, checked: parsed.checked.filter((id) => typeof id === 'string') };
  } catch {
    return null;
  }
}

export function saveReviewDraft(tenantId: string, workOrderId: string, draft: ReviewDraft) {
  const key = storageKey(tenantId, workOrderId);
  memory.set(key, draft);
  try {
    sessionStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // Cheio ou bloqueado: fica só na memória.
  }
}

export function clearReviewDraft(tenantId: string, workOrderId: string) {
  const key = storageKey(tenantId, workOrderId);
  memory.delete(key);
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Nada a limpar.
  }
}

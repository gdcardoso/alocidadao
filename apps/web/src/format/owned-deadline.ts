/**
 * Dá dono ao prazo de uma fila: "Atrasada há 44 dias" vira "Revisão atrasada há 44 dias" e
 * "Vence amanhã", "Revisão vence amanhã". Na Revisão e no Impedimento o prazo é o da etapa
 * atual, a decisão de quem está no painel: sem o dono, ao lado de "concluída há 47 dias",
 * parecia o atraso da equipe. `subject` é feminino ("Revisão", "Decisão"), como a etiqueta.
 */
export function ownedDeadline(subject: string, tag: string): string {
  return `${subject} ${tag.charAt(0).toLowerCase()}${tag.slice(1)}`;
}

/**
 * Dono do prazo pela situação da atividade, onde a lista mistura situações (Em atendimento, a
 * Fila): aguardando revisão, o prazo é o da revisão; impedida, o da decisão. Nos dois a etapa
 * atual é de quem está no painel. Com a equipe (ou sem atividade), sem dono: fica como está.
 */
export function deadlineOwner(workOrderStatus: string | null | undefined): string | null {
  if (workOrderStatus === 'awaiting_review') return 'Revisão';
  if (workOrderStatus === 'impeded') return 'Decisão';
  return null;
}

/** A etiqueta do prazo com o dono, se a situação tiver um (senão, a etiqueta como veio). */
export function deadlineFor(workOrderStatus: string | null | undefined, tag: string): string {
  const owner = deadlineOwner(workOrderStatus);
  return owner ? ownedDeadline(owner, tag) : tag;
}

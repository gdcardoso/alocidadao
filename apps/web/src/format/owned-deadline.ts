/**
 * Dá dono ao prazo de uma fila: "Atrasada há 44 dias" vira "Revisão atrasada há 44 dias" e
 * "Vence amanhã", "Revisão vence amanhã". Na Revisão e no Impedimento o prazo é o da etapa
 * atual, a decisão de quem está no painel: sem o dono, ao lado de "concluída há 47 dias",
 * parecia o atraso da equipe. `subject` é feminino ("Revisão", "Decisão"), como a etiqueta.
 */
export function ownedDeadline(subject: string, tag: string): string {
  return `${subject} ${tag.charAt(0).toLowerCase()}${tag.slice(1)}`;
}

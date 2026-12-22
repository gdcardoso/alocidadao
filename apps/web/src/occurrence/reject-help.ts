import { withTeam } from '../format/team';

/**
 * O efeito da recusa, igual em todo lugar (gaveta, Revisão, Impedimentos): o que acontece com a
 * atividade e o que os cidadãos veem, sempre terminando em "Não dá para desfazer.".
 */
export function rejectEffect(teamName: string | null, count: number): string {
  const see = `${citizensWho(count)} ${count === 1 ? 'vê' : 'veem'} "Recusada"`;
  return `${
    teamName
      ? `A atividade ${withTeam(teamName, 'de')} é cancelada, a ocorrência sai das filas e ${see}.`
      : `A ocorrência sai das filas e ${see}.`
  } Não dá para desfazer.`;
}

/** Quem relatou, concordando com a contagem: "o cidadão" ou "os cidadãos". */
export function citizensWho(count: number): string {
  return count === 1 ? 'o cidadão' : 'os cidadãos';
}

/** Ajuda do campo de motivo da recusa: quem recebe o texto. */
export function rejectHelp(count: number): string {
  return count === 1
    ? 'O cidadão que relatou recebe este texto.'
    : `Os ${count} cidadãos que relataram recebem este texto.`;
}

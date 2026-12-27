import {
  REQUEST_STATUS_LABELS,
  type OccurrenceStatus,
  type RequestStatus,
  type WorkOrderStatus,
  type WorkflowStepType,
} from '@alocidadao/shared';
import { formatDayMonth } from '../format/date';
import { todayInSaoPaulo } from '../format/due-date';
import { teamSubject, withTeam } from '../format/team';
import { citizensWho } from './reject-help';

/**
 * As frases de efeito e do que falta, iguais em todo lugar (gaveta, Triagem, Impedimentos,
 * lote): quem fica com a atividade e o que os cidadãos veem. Um texto por situação.
 */
export const MISSING_TEAM = 'Escolha a equipe.';
export const MISSING_DUE = 'Escolha um prazo de hoje em diante.';
export const MISSING_NEW_DUE = 'Escolha uma data diferente do prazo combinado.';

/** Mudar prazo e Reagendar: a mesma equipe segue, com o prazo novo. */
export function rescheduleEffect(teamName: string): string {
  return `${teamSubject(teamName)} continua com a atividade e vê o novo prazo combinado.`;
}
/** Roteiro de que a atividade é parada (#13), no que os diálogos precisam dizer. */
export interface StopRoute {
  name: string;
  dueAt: string;
  stopNumber: number;
}

/**
 * O que acontece com a parada de roteiro: reatribuir cancela a atividade (a parada sai do
 * roteiro e a nova equipe a recebe avulsa); mudar o prazo vale só para ela (o roteiro segue com
 * o prazo dele). `null` fora de roteiro.
 */
export function routeStopEffect(
  kind: 'reassign' | 'reschedule',
  route: StopRoute | null | undefined,
  now: Date = new Date(),
): string | null {
  if (!route) return null;
  if (kind === 'reassign') {
    return `É a parada ${route.stopNumber} do roteiro ${route.name}: sai dele e chega à equipe nova como avulsa.`;
  }
  const due = formatDayMonth(new Date(route.dueAt)).replace(' ', '\u00a0');
  // Roteiro vencido: "segue até" uma data passada soaria como prazo futuro.
  if (todayInSaoPaulo(new Date(route.dueAt)) < todayInSaoPaulo(now)) {
    return `É a parada ${route.stopNumber} do roteiro ${route.name}: o novo prazo vale só para ela; o roteiro venceu em ${due}.`;
  }
  return `É a parada ${route.stopNumber} do roteiro ${route.name}: o novo prazo vale só para ela, e o roteiro segue até ${due}.`;
}

export const LOADING_TEAMS = 'Carregando as equipes…';
export const TEAMS_FAILED = 'As equipes não carregaram.';

/**
 * Ainda não dá para escolher equipe: carregando, falhou ou o posto não tem nenhuma. `null`
 * quando há equipes. O rodapé diz só a consequência ("Não dá para atribuir."), no lugar do
 * efeito; o motivo e a saída (tentar de novo, cadastrar em Equipes e agentes) ficam no grupo,
 * uma vez só, e o botão lê os dois.
 */
export function teamsUnavailable(
  data: { items: readonly unknown[] } | undefined,
  error: unknown,
  action: string,
): string | null {
  if (!data && !error) return LOADING_TEAMS;
  if (!data || data.items.length === 0) return `Não dá para ${action}.`;
  return null;
}

/** O que o cidadão vê hoje, pelo status da ocorrência (`null` quando não acompanha mais). */
export function publicStatusOf(status: OccurrenceStatus): RequestStatus | null {
  switch (status) {
    case 'triage':
      return 'open';
    case 'merged':
      return null;
    default:
      return status;
  }
}

/** Concordância pelo número de relatos: "vê"/"veem", "passa"/"passam"… */
function verb(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural;
}

/** O que os cidadãos passam a ver (ou continuam vendo), com o sujeito: "; o cidadão passa a ver…". */
function citizensClause(
  current: RequestStatus | null,
  next: RequestStatus | null,
  count: number,
): string {
  if (next === null) return '';
  const who = citizensWho(count);
  const label = REQUEST_STATUS_LABELS[next];
  return next === current
    ? `; ${who} ${verb(count, 'continua', 'continuam')} vendo "${label}"`
    : `; ${who} ${verb(count, 'passa', 'passam')} a ver "${label}"`;
}

/**
 * A atividade atual segue sem escolher equipe ao entrar numa etapa de campo: da revisão, volta
 * para a mesma equipe ajustar; impedida, é reagendada com a mesma equipe (regra do motor). Fora
 * disso, entrar em campo sem equipe deixaria a ocorrência sem atividade: a equipe é obrigatória.
 */
export function activityContinues(
  activeWorkOrder: { status: WorkOrderStatus } | null,
  toStepType: WorkflowStepType,
): boolean {
  return (
    toStepType === 'field' &&
    (activeWorkOrder?.status === 'awaiting_review' || activeWorkOrder?.status === 'impeded')
  );
}

/**
 * Devolver ao agente (da revisão): a mesma frase do ajuste na gaveta, com quem recebe a
 * mensagem. O cidadão continua vendo "Em atendimento".
 */
export function reworkEffect({
  teamName,
  agentName,
  count,
}: {
  teamName: string;
  agentName: string | null;
  count: number;
}): string {
  const who = agentName ? `, e ${agentName} recebe a sua mensagem` : '';
  return `A atividade volta para ${withTeam(teamName)} ajustar${who}${citizensClause('in_progress', 'in_progress', count)}.`;
}

export interface TransitionEffectInput {
  /** Atividade ativa da ocorrência, se houver. */
  activeWorkOrder: { status: WorkOrderStatus; teamId: string; teamName: string } | null;
  to: {
    stepType: WorkflowStepType;
    stepName: string;
    departmentName?: string | null;
    publicStatus: RequestStatus | null;
  };
  /**
   * Equipe escolhida no diálogo (etapa de campo), se houver. `idle`: sem agente ativo, a atividade
   * só chega quando um agente entrar no app (como no Atribuir, A316).
   */
  newTeam?: { id: string; name: string; idle?: boolean } | null;
  /** O que o cidadão vê hoje. */
  currentPublicStatus: RequestStatus | null;
  /** Relatos ativos: decide o singular ou o plural. */
  count: number;
  /** O texto escrito chega aos cidadãos (mensagem pública ou motivo visível). */
  citizensRead?: boolean;
}

/**
 * Efeito de uma transição do fluxo, com a mesma regra do motor (`executeWorkflowTransition`):
 * revisão para campo sem equipe pede ajuste à mesma equipe; revisão para a etapa do cidadão (ou
 * final concluída) publica o serviço; impedida para campo com a mesma equipe é reagendamento;
 * qualquer outra saída cancela a atividade ativa.
 */
export function transitionEffect(input: TransitionEffectInput): string {
  const { activeWorkOrder: wo, to, newTeam, count } = input;
  // Etapa cujo nome já termina em parênteses ("Pendente (concessionária)") leva a secretaria
  // depois de um ponto, como na lista de opções, em vez de "(concessionária) (Obras)".
  const dest = !to.departmentName
    ? to.stepName
    : to.stepName.endsWith(')')
      ? `${to.stepName} · ${to.departmentName}`
      : `${to.stepName} (${to.departmentName})`;
  let start: string;
  let cancelled = false;
  if (!wo) {
    start = `A ocorrência vai para ${dest}`;
  } else if (wo.status === 'awaiting_review' && to.stepType === 'field' && !newTeam) {
    start = `A atividade volta para ${withTeam(wo.teamName)} ajustar e a ocorrência vai para ${dest}`;
  } else if (
    wo.status === 'awaiting_review' &&
    (to.stepType === 'citizen' || (to.stepType === 'final' && to.publicStatus === 'completed'))
  ) {
    start = `O serviço registrado ${withTeam(wo.teamName, 'por')} é publicado e a ocorrência vai para ${dest}`;
  } else if (
    wo.status === 'impeded' &&
    to.stepType === 'field' &&
    (!newTeam || newTeam.id === wo.teamId)
  ) {
    start = `${teamSubject(wo.teamName)} continua com a atividade e a ocorrência vai para ${dest}`;
  } else {
    start = `A atividade ${withTeam(wo.teamName, 'de')} é cancelada e a ocorrência vai para ${dest}`;
    cancelled = true;
  }
  // Em campo com equipe escolhida, o motor cria a atividade: inclusive para a mesma equipe
  // (a anterior foi cancelada), que recebe uma nova.
  const receives =
    to.stepType === 'field' && newTeam && (newTeam.id !== wo?.teamId || cancelled)
      ? newTeam.idle
        ? `, e ${withTeam(newTeam.name)} fica com ${
            newTeam.id === wo?.teamId ? 'uma nova atividade' : 'a atividade'
          }, que só chega quando um agente entrar no app`
        : `, e ${withTeam(newTeam.name)} recebe ${
            newTeam.id === wo?.teamId ? 'uma nova atividade' : 'a atividade'
          }`
      : '';
  const citizens = citizensClause(input.currentPublicStatus, to.publicStatus, count);
  const reads = input.citizensRead
    ? `${citizens ? ' e' : `; ${citizensWho(count)}`} ${verb(count, 'recebe', 'recebem')} o texto`
    : '';
  return `${start}${receives}${citizens}${reads}.`;
}

/**
 * Efeito de atribuir ou reatribuir a uma equipe. Sem equipe escolhida, o que vai acontecer em
 * geral; com equipe sem agente ativo, o nome dela e que a atividade só chega quando um agente
 * entrar no app (o único aviso por extenso: o grupo tem o selo e o botão diz "mesmo assim").
 */
export function assignEffect(input: {
  /** Equipe que hoje tem a atividade (reatribuir); `null` ao atribuir. */
  fromTeam: string | null;
  team: { name: string; idle: boolean } | null;
  count: number;
  /** Atividades criadas de uma vez (lote); 1 quando omitido. */
  activities?: number;
}): string {
  const { fromTeam, team, count, activities = 1 } = input;
  const theActivity = activities === 1 ? 'a atividade' : `as ${activities} atividades`;
  const itArrives = activities === 1 ? 'ela só chega' : 'elas só chegam';
  const who = citizensWho(count);
  if (fromTeam) {
    const leaves = `A atividade sai ${withTeam(fromTeam, 'de')}`;
    if (!team) return `${leaves} e vai para a equipe que você escolher.`;
    return team.idle
      ? `${leaves} e vai para ${withTeam(team.name)}, que não tem agente ativo: a atividade só chega quando um agente entrar no app.`
      : `${leaves} e ${withTeam(team.name)} recebe um aviso.`;
  }
  const sees = `${who} ${verb(count, 'passa', 'passam')} a ver "Em atendimento"`;
  if (!team) return `A equipe que você escolher recebe ${theActivity} e ${sees}.`;
  return team.idle
    ? `${teamSubject(team.name)} fica com ${theActivity}, mas ${itArrives} quando um agente entrar no app; ${sees}.`
    : `${teamSubject(team.name)} recebe um aviso e ${sees}.`;
}

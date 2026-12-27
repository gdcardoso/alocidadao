import { describe, expect, it } from 'vitest';
import { activityContinues, assignEffect, routeStopEffect, transitionEffect } from './effect-text';

const centro = { teamId: 't1', teamName: 'Equipe Obras – Centro' };

describe('transitionEffect', () => {
  it('says the activity is cancelled and what citizens see, like the Impediments footer', () => {
    expect(
      transitionEffect({
        activeWorkOrder: { status: 'assigned', ...centro },
        to: { stepType: 'review', stepName: 'Triagem', publicStatus: 'open' },
        currentPublicStatus: 'in_progress',
        count: 2,
      }),
    ).toBe(
      'A atividade da Equipe Obras – Centro é cancelada e a ocorrência vai para Triagem; os cidadãos passam a ver "Aberta".',
    );
  });

  it('entering the utility pending step cancels the field activity and says the new status (#14)', () => {
    expect(
      transitionEffect({
        activeWorkOrder: { status: 'in_execution', ...centro },
        to: {
          stepType: 'review',
          stepName: 'Pendente (concessionária)',
          publicStatus: 'pending_utility',
        },
        currentPublicStatus: 'in_progress',
        count: 1,
        citizensRead: true,
      }),
    ).toBe(
      'A atividade da Equipe Obras – Centro é cancelada e a ocorrência vai para Pendente (concessionária); o cidadão passa a ver "Pendente (concessionária)" e recebe o texto.',
    );
  });

  it('a step name ending in parentheses takes the department after a dot (#14 QA)', () => {
    expect(
      transitionEffect({
        activeWorkOrder: null,
        to: {
          stepType: 'review',
          stepName: 'Pendente (concessionária)',
          departmentName: 'Obras',
          publicStatus: 'pending_utility',
        },
        currentPublicStatus: 'open',
        count: 1,
      }),
    ).toBe(
      'A ocorrência vai para Pendente (concessionária) · Obras; o cidadão passa a ver "Pendente (concessionária)".',
    );
  });

  it('follows the engine: rework keeps the team, review to citizen publishes', () => {
    const review = { status: 'awaiting_review' as const, ...centro };
    expect(
      transitionEffect({
        activeWorkOrder: review,
        to: { stepType: 'field', stepName: 'Execução', publicStatus: 'in_progress' },
        currentPublicStatus: 'in_progress',
        count: 1,
      }),
    ).toBe(
      'A atividade volta para a Equipe Obras – Centro ajustar e a ocorrência vai para Execução; o cidadão continua vendo "Em atendimento".',
    );
    expect(
      transitionEffect({
        activeWorkOrder: review,
        to: { stepType: 'citizen', stepName: 'Confirmação', publicStatus: 'awaiting_confirmation' },
        currentPublicStatus: 'in_progress',
        count: 1,
        citizensRead: true,
      }),
    ).toBe(
      'O serviço registrado pela Equipe Obras – Centro é publicado e a ocorrência vai para Confirmação; o cidadão passa a ver "Aguardando confirmação" e recebe o texto.',
    );
  });

  it('names the team that receives the activity in a field step', () => {
    expect(
      transitionEffect({
        activeWorkOrder: null,
        to: { stepType: 'field', stepName: 'Execução', publicStatus: 'in_progress' },
        newTeam: { id: 't2', name: 'Equipe Obras – Norte' },
        currentPublicStatus: 'open',
        count: 1,
      }),
    ).toBe(
      'A ocorrência vai para Execução, e a Equipe Obras – Norte recebe a atividade; o cidadão passa a ver "Em atendimento".',
    );
  });

  it('says nobody receives it yet when the team has no active agent (A316)', () => {
    expect(
      transitionEffect({
        activeWorkOrder: null,
        to: { stepType: 'field', stepName: 'Execução', publicStatus: 'in_progress' },
        newTeam: { id: 't2', name: 'Equipe Obras – Norte', idle: true },
        currentPublicStatus: 'open',
        count: 1,
      }),
    ).toContain(
      'e a Equipe Obras – Norte fica com a atividade, que só chega quando um agente entrar no app',
    );
  });
});

describe('activityContinues', () => {
  it('only rework and reschedule keep the activity without choosing a team', () => {
    expect(activityContinues({ status: 'awaiting_review' }, 'field')).toBe(true);
    expect(activityContinues({ status: 'impeded' }, 'field')).toBe(true);
    expect(activityContinues({ status: 'assigned' }, 'field')).toBe(false);
    expect(activityContinues(null, 'field')).toBe(false);
    expect(activityContinues({ status: 'impeded' }, 'review')).toBe(false);
  });

  it('says the same team gets a new activity when the current one is cancelled', () => {
    expect(
      transitionEffect({
        activeWorkOrder: { status: 'assigned', ...centro },
        to: { stepType: 'field', stepName: 'Execução', publicStatus: 'in_progress' },
        newTeam: { id: 't1', name: 'Equipe Obras – Centro' },
        currentPublicStatus: 'in_progress',
        count: 1,
      }),
    ).toBe(
      'A atividade da Equipe Obras – Centro é cancelada e a ocorrência vai para Execução, e a Equipe Obras – Centro recebe uma nova atividade; o cidadão continua vendo "Em atendimento".',
    );
  });
});

describe('assignEffect', () => {
  it('counts the activities in a batch', () => {
    expect(
      assignEffect({
        fromTeam: null,
        team: { name: 'Equipe Obras – Norte', idle: true },
        count: 3,
        activities: 3,
      }),
    ).toBe(
      'A Equipe Obras – Norte fica com as 3 atividades, mas elas só chegam quando um agente entrar no app; os cidadãos passam a ver "Em atendimento".',
    );
    expect(assignEffect({ fromTeam: null, team: null, count: 2, activities: 2 })).toBe(
      'A equipe que você escolher recebe as 2 atividades e os cidadãos passam a ver "Em atendimento".',
    );
  });

  it('names an idle team instead of "a nova equipe"', () => {
    expect(
      assignEffect({
        fromTeam: 'Equipe Obras – Centro',
        team: { name: 'Equipe Obras – Norte', idle: true },
        count: 1,
      }),
    ).toBe(
      'A atividade sai da Equipe Obras – Centro e vai para a Equipe Obras – Norte, que não tem agente ativo: a atividade só chega quando um agente entrar no app.',
    );
  });
});

describe('routeStopEffect', () => {
  const route = { name: 'Setor Norte', dueAt: '2026-12-27T02:59:59Z', stopNumber: 2 };
  it('fora de roteiro, nada', () => {
    expect(routeStopEffect('reassign', null)).toBeNull();
  });
  it('reatribuir tira a parada do roteiro; mudar prazo vale só para ela', () => {
    expect(routeStopEffect('reassign', route)).toBe(
      'É a parada 2 do roteiro Setor Norte: sai dele e chega à equipe nova como avulsa.',
    );
    expect(routeStopEffect('reschedule', route, new Date('2026-12-25T12:00:00Z'))).toBe(
      'É a parada 2 do roteiro Setor Norte: o novo prazo vale só para ela, e o roteiro segue até 26\u00a0dez.',
    );
  });
  it('roteiro vencido não "segue até" uma data passada', () => {
    expect(routeStopEffect('reschedule', route, new Date('2026-12-28T12:00:00Z'))).toBe(
      'É a parada 2 do roteiro Setor Norte: o novo prazo vale só para ela; o roteiro venceu em 26\u00a0dez.',
    );
  });
});

import { describe, expect, it } from 'vitest';
import { assignEffect, transitionEffect } from './effect-text';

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
});

describe('assignEffect', () => {
  it('names an idle team instead of "a nova equipe"', () => {
    expect(
      assignEffect({
        fromTeam: 'Equipe Obras – Centro',
        team: { name: 'Equipe Obras – Norte', idle: true },
        count: 1,
      }),
    ).toBe(
      'A atividade sai da Equipe Obras – Centro e vai para a Equipe Obras – Norte, que ainda não tem agente ativo: ninguém recebe até alguém entrar no app.',
    );
  });
});

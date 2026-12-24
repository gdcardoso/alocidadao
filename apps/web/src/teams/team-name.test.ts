import { describe, expect, it } from 'vitest';
import { capitalize, teamRef, teamsLabel } from './team-errors';

describe('nome da equipe na frase (A52)', () => {
  it('acrescenta "equipe" só quando o nome não começa por ela', () => {
    expect(teamRef('Obras · Centro')).toBe('equipe Obras · Centro');
    expect(teamRef('Equipe Obras – Centro')).toBe('Equipe Obras – Centro');
    expect(teamRef('equipe sul')).toBe('equipe sul');
    // "Equipes" não é o prefixo.
    expect(teamRef('Equipesul')).toBe('equipe Equipesul');
    expect(capitalize(teamRef('Obras · Centro'))).toBe('Equipe Obras · Centro');
  });

  it('lista sem repetir "Equipe" quando todos os nomes já a trazem', () => {
    expect(teamsLabel(['Equipe Obras – Centro'])).toBe('Equipe Obras – Centro');
    expect(teamsLabel(['Equipe Obras – Centro', 'Equipe Obras – Norte'])).toBe(
      'equipes Obras – Centro e Obras – Norte',
    );
    expect(teamsLabel(['Obras · Centro', 'Equipe Sul'])).toBe(
      'equipes Obras · Centro e Equipe Sul',
    );
  });
});

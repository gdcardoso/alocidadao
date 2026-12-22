import { describe, expect, it } from 'vitest';
import { teamSubject, withTeam } from './team';

describe('team', () => {
  it('uses the article with names that already say "Equipe"', () => {
    expect(withTeam('Equipe Obras – Centro', 'de')).toBe('da Equipe Obras – Centro');
    expect(withTeam('Equipe Obras – Centro', 'por')).toBe('pela Equipe Obras – Centro');
    expect(withTeam('Equipe Obras – Centro', 'a')).toBe('à Equipe Obras – Centro');
    expect(withTeam('Equipe Obras – Centro', 'com')).toBe('com a Equipe Obras – Centro');
  });

  it('adds "equipe" to bare names so the article agrees', () => {
    expect(withTeam('Norte', 'de')).toBe('da equipe Norte');
    expect(teamSubject('Norte')).toBe('A equipe Norte');
    expect(teamSubject('Equipe Sul')).toBe('A Equipe Sul');
  });
});

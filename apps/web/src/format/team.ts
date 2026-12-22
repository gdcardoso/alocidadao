/**
 * O nome da equipe numa frase, com artigo: "a Equipe Obras – Centro", "da Equipe…", "pela…",
 * "à…". Nome sem a palavra "Equipe" (a prefeitura escolhe o nome) ganha "equipe" antes, para o
 * artigo concordar: "da equipe Norte". Sem isso a frase soa traduzida ("A atividade de Equipe…").
 */
type Preposition = 'de' | 'por' | 'a' | 'com';

const CONTRACTION: Record<Preposition | 'none', string> = {
  none: 'a',
  de: 'da',
  por: 'pela',
  a: 'à',
  com: 'com a',
};

export function withTeam(name: string, preposition?: Preposition): string {
  const noun = /^equipe\b/i.test(name.trim()) ? name.trim() : `equipe ${name.trim()}`;
  return `${CONTRACTION[preposition ?? 'none']} ${noun}`;
}

/** No começo da frase: "A Equipe Obras – Centro continua com a atividade…". */
export function teamSubject(name: string): string {
  const phrase = withTeam(name);
  return phrase.charAt(0).toUpperCase() + phrase.slice(1);
}

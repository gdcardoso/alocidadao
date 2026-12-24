import type { WorkflowValidationIssue } from '@alocidadao/shared';

/** Etapa ou transição do formulário, pelo `uid` (estável enquanto a chave muda com o nome). */
export interface BuilderTarget {
  kind: 'step' | 'transition';
  uid: string;
}

/**
 * Problema em frase para quem edita, com o item a que se refere quando dá para saber. `field` é o
 * campo do item (nome do campo no corpo enviado), quando o problema é de um campo só.
 */
export interface GraphProblem {
  message: string;
  target: (BuilderTarget & { field?: string }) | null;
}

interface UidItem {
  uid: string;
  key: string;
}

interface UidGraph {
  steps: readonly UidItem[];
  transitions: readonly (UidItem & { fromStepKey: string })[];
}

/** Problema sem item (do formulário todo, ou de item que não existe mais). */
export function generalProblem(message: string): GraphProblem {
  return { message, target: null };
}

/** Alvo pela posição do item na ordem do formulário (a mesma do corpo enviado à API). */
export function targetAt(
  graph: UidGraph,
  {
    kind,
    index,
    field,
  }: { kind: BuilderTarget['kind']; index: number | undefined; field?: string },
): GraphProblem['target'] {
  if (index === undefined) return null;
  const item = kind === 'step' ? graph.steps[index] : graph.transitions[index];
  if (!item) return null;
  return field ? { kind, uid: item.uid, field } : { kind, uid: item.uid };
}

/**
 * Alvo de um problema do Validar ou do publicar, que vêm com a chave do item (não a posição, que
 * se refere à versão salva). A chave da transição só é única entre as que saem da mesma etapa;
 * sem a etapa no problema, só casa quando não há dúvida. Chave que não existe mais: sem alvo.
 */
export function targetForIssue(
  graph: UidGraph,
  issue: WorkflowValidationIssue,
): GraphProblem['target'] {
  if (issue.transitionKey) {
    const matches = graph.transitions.filter(
      (t) => t.key === issue.transitionKey && (!issue.stepKey || t.fromStepKey === issue.stepKey),
    );
    return matches.length === 1 ? { kind: 'transition', uid: matches[0]!.uid } : null;
  }
  if (issue.stepKey) {
    const step = graph.steps.find((s) => s.key === issue.stepKey);
    return step ? { kind: 'step', uid: step.uid } : null;
  }
  return null;
}

/** Os mesmos problemas, sem repetir a frase (a primeira ocorrência fica com o alvo). */
export function uniqueProblems(problems: readonly GraphProblem[]): GraphProblem[] {
  const seen = new Set<string>();
  return problems.filter((problem) => {
    if (seen.has(problem.message)) return false;
    seen.add(problem.message);
    return true;
  });
}

/** `uid`s com problema, para marcar a caixa, a linha do índice e o painel. */
export function problemUids(problems: readonly GraphProblem[]): Set<string> {
  return new Set(problems.flatMap((p) => (p.target ? [p.target.uid] : [])));
}

/** Problemas de um item, para o painel dele. */
export function problemsOf(problems: readonly GraphProblem[], uid: string): GraphProblem[] {
  return problems.filter((p) => p.target?.uid === uid);
}

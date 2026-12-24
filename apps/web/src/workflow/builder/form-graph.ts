import { buildWorkflowKey, type PanelTransitionKey } from '@alocidadao/shared';

/**
 * Item do formulário. `uid` é a `key` do React do cartão: a chave interna muda enquanto a pessoa
 * digita o nome de um item novo e não pode ser usada para isso. `keyLocked` marca o item que veio
 * do servidor: a chave dele nunca é regenerada, porque o painel e o motor dependem de chaves fixas.
 */
export type FormItem<T> = T & {
  uid: string;
  keyLocked: boolean;
  /**
   * Só em transição nova: ação do painel escolhida. Ela fixa a chave reservada que o botão
   * próprio do painel procura; sem ação, a chave sai do rótulo e nunca é uma das reservadas.
   */
  panelAction?: PanelTransitionKey | null;
};

export interface KeyedStep {
  key: string;
  name: string;
}

export interface KeyedTransition {
  key: string;
  label: string;
  fromStepKey: string;
  toStepKey: string;
}

/** Etapas e transições do formulário, nos dois editores (workflow da prefeitura e template). */
export interface FormGraph<S extends KeyedStep, T extends KeyedTransition> {
  steps: FormItem<S>[];
  transitions: FormItem<T>[];
}

export function newUid(): string {
  return crypto.randomUUID();
}

/** Chave de etapa gerada do nome e livre entre as etapas dadas. */
export function stepKeyFor(steps: readonly KeyedStep[], name: string): string {
  return buildWorkflowKey({
    source: name,
    takenKeys: steps.map((s) => s.key),
    fallbackPrefix: 'etapa',
  });
}

/** Etapa nova, com a chave gerada do nome e livre entre as etapas do formulário. */
export function newStepItem<S extends KeyedStep>(
  steps: readonly KeyedStep[],
  fields: Omit<S, 'key'>,
): FormItem<S> {
  const key = stepKeyFor(steps, fields.name);
  return { ...fields, key, uid: newUid(), keyLocked: false } as FormItem<S>;
}

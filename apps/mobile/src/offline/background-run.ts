// A tarefa em segundo plano e quando registrá-la, sem nada nativo (testável no Node).

export interface BackgroundRunDeps {
  /** Há sessão no aparelho (token de renovação guardado). */
  isSignedIn(): Promise<boolean>;
  /** Uma passada pela fila de envios. */
  sync(): Promise<void>;
  /** Atualiza as atividades do agente (e as fotos delas); só para quem é agente. */
  refreshAgent(): Promise<void>;
}

/**
 * Uma execução da tarefa: sem sessão, nada; com sessão, envia o que está pendente e depois
 * atualiza as atividades. Uma parte que falha não impede a outra; erros só no log. O resultado
 * é informativo: o sistema chama de novo no próximo intervalo de qualquer jeito.
 */
export async function runBackgroundSync(deps: BackgroundRunDeps): Promise<'success' | 'failed'> {
  let signedIn: boolean;
  try {
    signedIn = await deps.isSignedIn();
  } catch (error) {
    console.warn('Segundo plano: falha ao ler a sessão', error);
    return 'failed';
  }
  if (!signedIn) return 'success';
  let ok = true;
  try {
    await deps.sync();
  } catch (error) {
    ok = false;
    console.warn('Segundo plano: falha ao enviar', error);
  }
  try {
    await deps.refreshAgent();
  } catch (error) {
    ok = false;
    console.warn('Segundo plano: falha ao atualizar as atividades', error);
  }
  return ok ? 'success' : 'failed';
}

/**
 * A tarefa fica registrada enquanto houver o que fazer: sessão de agente (atividades para
 * manter prontas) ou envios esperando. Sem sessão, nunca.
 */
export function shouldRunInBackground(state: {
  signedIn: boolean;
  isAgent: boolean;
  waitingSends: number;
}): boolean {
  return state.signedIn && (state.isAgent || state.waitingSends > 0);
}

export interface BackgroundRegistry {
  isRegistered(): Promise<boolean>;
  register(): Promise<void>;
  unregister(): Promise<void>;
}

/** Registra ou cancela a tarefa só quando o estado muda (registrar de novo não adianta nada). */
export async function applyBackgroundRegistration(
  enabled: boolean,
  registry: BackgroundRegistry,
): Promise<void> {
  const registered = await registry.isRegistered();
  if (enabled && !registered) await registry.register();
  else if (!enabled && registered) await registry.unregister();
}

/**
 * Uma mudança de registro por vez, na ordem pedida: o cancelamento da saída da conta não pode
 * ser passado por um registro que ainda estava em andamento.
 */
export function createRegistrationQueue(registry: BackgroundRegistry) {
  let chain: Promise<void> = Promise.resolve();
  return (enabled: boolean): Promise<void> => {
    const run = chain.then(() => applyBackgroundRegistration(enabled, registry));
    chain = run.catch(() => undefined);
    return run;
  };
}

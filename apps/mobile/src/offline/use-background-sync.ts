import { useEffect } from 'react';
import { shouldRunInBackground } from './background-run';
import { setBackgroundSync } from './background-sync';
import { useOutbox } from './use-outbox-sync';

/**
 * Mantém a tarefa em segundo plano registrada enquanto houver o que fazer: sessão de agente ou
 * envios esperando. Montado no layout de quem está logado; a saída da conta cancela à parte.
 */
export function useBackgroundSync({
  enabled,
  isAgent,
}: {
  enabled: boolean;
  /** `null`: ainda não se sabe (sem `me`, app aberto sem rede): o registro fica como está. */
  isAgent: boolean | null;
}) {
  const { items, loaded } = useOutbox();
  const waitingSends = items.filter(
    (item) => item.status === 'pending' || item.status === 'sending',
  ).length;
  // Antes de ler a fila, ou sem saber se é agente, não há como decidir: não mexe no registro.
  const run =
    loaded && isAgent !== null
      ? shouldRunInBackground({ signedIn: enabled, isAgent, waitingSends })
      : null;
  useEffect(() => {
    if (run === null) return;
    setBackgroundSync(run).catch((error: unknown) =>
      console.warn('Falha ao registrar o envio em segundo plano', error),
    );
  }, [run]);
}

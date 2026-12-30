import { Stack } from 'expo-router';
import { NewRequestProvider } from '../../../citizen/new-request-context';
import { stackHeaderOptions } from '../../../ui/stack-header-options';
import { useColors } from '../../../ui/theme';

/**
 * Nova solicitação: pilha própria, com o estado compartilhado entre os passos. Sair da pilha
 * (fechar, enviar, "não atende") desmonta o provider e descarta o rascunho.
 */
export default function NewRequestLayout() {
  const colors = useColors();
  return (
    <NewRequestProvider>
      <Stack
        screenOptions={{
          ...stackHeaderOptions(colors),
          contentStyle: { backgroundColor: colors.bg },
        }}
      />
    </NewRequestProvider>
  );
}

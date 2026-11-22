import { Stack } from 'expo-router';
import { useColors } from '../../ui/theme';
import { stackHeaderOptions } from '../../ui/stack-header-options';

/** Telas de quem ainda não entrou: celular, código, cadastro e verificação por e-mail. */
export default function AuthLayout() {
  const colors = useColors();
  return (
    <Stack
      screenOptions={{
        ...stackHeaderOptions(colors),
        contentStyle: { backgroundColor: colors.bg },
      }}
    />
  );
}

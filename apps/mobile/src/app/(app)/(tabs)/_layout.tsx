import { NativeTabs } from 'expo-router/native-tabs';
import { useColors } from '../../../ui/theme';

/**
 * Abas do cidadão (telas 4 e 8) com a barra nativa de cada sistema: Solicitações e Perfil. A
 * ação Nova não é aba (o iOS reserva a barra para seções): fica na própria lista, ver
 * `NewRequestAction`.
 */
export default function TabsLayout() {
  const colors = useColors();
  return (
    <NativeTabs
      tintColor={colors.primary}
      backgroundColor={colors.surface}
      indicatorColor={colors.primarySoft}
      iconColor={{ default: colors.textSecondary, selected: colors.primary }}
      labelStyle={{
        default: { color: colors.textSecondary },
        selected: { color: colors.primary },
      }}
    >
      <NativeTabs.Trigger name="solicitacoes" contentStyle={{ backgroundColor: colors.bg }}>
        <NativeTabs.Trigger.Icon sf="list.bullet" md="list" />
        <NativeTabs.Trigger.Label>Solicitações</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="perfil" contentStyle={{ backgroundColor: colors.bg }}>
        <NativeTabs.Trigger.Icon sf={{ default: 'person', selected: 'person.fill' }} md="person" />
        <NativeTabs.Trigger.Label>Perfil</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

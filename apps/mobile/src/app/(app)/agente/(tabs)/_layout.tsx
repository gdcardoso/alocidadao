import { NativeTabs } from 'expo-router/native-tabs';
import { useColors } from '../../../../ui/theme';

/** Abas do agente (A1 e Perfil) com a barra nativa de cada sistema. */
export default function AgentTabsLayout() {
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
      <NativeTabs.Trigger name="atividades" contentStyle={{ backgroundColor: colors.bg }}>
        <NativeTabs.Trigger.Icon sf="list.clipboard" md="assignment" />
        <NativeTabs.Trigger.Label>Atividades</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="perfil" contentStyle={{ backgroundColor: colors.bg }}>
        <NativeTabs.Trigger.Icon sf={{ default: 'person', selected: 'person.fill' }} md="person" />
        <NativeTabs.Trigger.Label>Perfil</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

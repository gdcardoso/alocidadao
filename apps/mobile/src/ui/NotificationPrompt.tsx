import * as Notifications from 'expo-notifications';
import { Bell } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { registerDevice } from '../lib/register-device';
import { secureStore } from '../lib/secure-store';
import { SecondaryButton, TextButton } from './Button';
import { fonts, radius, makeStyles, useColors } from './theme';

const DISMISSED_KEY = 'notification_prompt_dismissed';

const TEXTS = {
  citizen: 'Ative os avisos para saber quando a prefeitura atender ou concluir sua solicitação.',
  agent: 'Ative os avisos para saber na hora quando chegar uma atividade nova para a sua equipe.',
} as const;

/**
 * Pedido de notificação com contexto (M06): antes, o sistema perguntava logo depois do login,
 * sem dizer para quê. Aparece no topo da lista enquanto a permissão não foi decidida e a pessoa
 * não tocou em "Agora não". Negada no sistema, some (o Android não pergunta de novo).
 */
export function NotificationPrompt({ mode }: { mode: 'citizen' | 'agent' }) {
  const styles = useStyles();
  const colors = useColors();
  const [visible, setVisible] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [permission, dismissed] = await Promise.all([
        Notifications.getPermissionsAsync(),
        secureStore.getItem(DISMISSED_KEY),
      ]);
      if (active) setVisible(!permission.granted && permission.canAskAgain && dismissed !== '1');
    })().catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  if (!visible) return null;

  const enable = async () => {
    setAsking(true);
    // Registra o aparelho de novo, agora pedindo a permissão: o token sai junto.
    await registerDevice({ askPermission: true });
    setAsking(false);
    setVisible(false);
  };
  const dismiss = () => {
    setVisible(false);
    void secureStore.setItem(DISMISSED_KEY, '1').catch(() => undefined);
  };

  return (
    <View style={styles.card} accessible={false}>
      <View style={styles.top}>
        <Bell size={20} color={colors.primary} />
        <Text style={styles.text}>{TEXTS[mode]}</Text>
      </View>
      <View style={styles.actions}>
        <SecondaryButton
          label="Ativar avisos"
          size="medium"
          loading={asking}
          onPress={() => void enable()}
        />
        <TextButton label="Agora não" onPress={dismiss} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    borderRadius: radius.card,
    padding: 16,
    gap: 12,
    backgroundColor: colors.primarySoft,
    marginBottom: 12,
  },
  top: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  text: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: colors.textPrimary,
  },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
}));

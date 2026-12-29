import { CircleAlert, Inbox } from 'lucide-react-native';
import { Text, View } from 'react-native';
import type { AgentNoticeAction, AgentQueueNotice } from '../../agent/agent-view';
import { TextButton } from '../Button';
import { fonts, radius, makeStyles, useColors } from '../theme';
import { useAnnounce } from '../use-announce';

export interface QueueNoticeProps {
  notice: AgentQueueNotice;
  /** `text` (com a atividade, na lista) ou `shortText` (no detalhe). */
  variant: 'list' | 'detail';
  onAction: (action: AgentNoticeAction) => void;
}

/**
 * Envio que o servidor não aplicou. Problema: `danger-soft`, com "Tentar de novo" e/ou
 * "Remover envio". Entregue ao gestor (#22): `primary-soft`, com "Ok, entendi".
 */
export function QueueNotice({ notice, variant, onAction }: QueueNoticeProps) {
  const styles = useStyles();
  const colors = useColors();
  const delivered = notice.tone === 'delivered';
  const Icon = delivered ? Inbox : CircleAlert;
  const text = variant === 'list' ? notice.text : notice.shortText;
  useAnnounce(text);
  return (
    <View style={[styles.notice, delivered ? styles.delivered : styles.problem]}>
      <View
        style={styles.row}
        accessible
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
      >
        <Icon size={20} color={delivered ? colors.primary : colors.danger} />
        <Text style={styles.text}>{text}</Text>
      </View>
      <View style={styles.actions}>
        {notice.actions.map((action) => (
          <TextButton
            key={action.kind}
            label={action.label}
            variant={action.kind === 'remove' ? 'danger' : 'default'}
            onPress={() => onAction(action)}
          />
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  notice: { padding: 14, paddingBottom: 4, gap: 4, borderRadius: radius.card },
  problem: { backgroundColor: colors.dangerSoft },
  delivered: { backgroundColor: colors.primarySoft },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  text: { flex: 1, fontFamily: fonts.body, fontSize: 15, color: colors.textPrimary },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap' },
}));

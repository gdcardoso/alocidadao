import { MessageSquareWarning } from 'lucide-react-native';
import { Text, View } from 'react-native';
import type { ContestView } from '../../agent/detail-view';
import { fonts, radius, makeStyles, useColors } from '../theme';

/**
 * Retorno de contestação (M03), no topo do detalhe: o cidadão disse que não resolveu. Mostra o
 * que ele disse e o que a equipe tinha registrado, para o agente não repetir o mesmo serviço.
 * Mesmo tom do pedido de ajuste (`warning-soft`): é um atendimento que voltou.
 */
export function ContestCard({ view }: { view: ContestView }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.card} accessible>
      <View style={styles.top}>
        <MessageSquareWarning size={20} color={colors.warning} />
        <Text style={styles.title} accessibilityRole="header">
          Retorno: o cidadão contestou
        </Text>
      </View>
      <Text style={styles.meta}>{view.date} · disse que o atendimento anterior não resolveu</Text>
      {view.comment ? <Text style={styles.text}>“{view.comment}”</Text> : null}
      {view.previousNote ? (
        <Text style={styles.previous}>
          <Text style={styles.previousLabel}>Feito antes: </Text>
          {view.previousNote}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    borderRadius: radius.card,
    padding: 16,
    gap: 8,
    borderWidth: 1,
    backgroundColor: colors.warningSoft,
    borderColor: colors.warning,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 16, color: colors.warningStrong },
  meta: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondary },
  text: { fontFamily: fonts.body, fontSize: 16, lineHeight: 23, color: colors.textPrimary },
  previous: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  previousLabel: { fontFamily: fonts.bodySemibold, color: colors.textPrimary },
}));

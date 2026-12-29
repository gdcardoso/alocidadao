import { ANONYMOUS_CITIZEN_LABEL } from '@alocidadao/shared';
import { Text, View } from 'react-native';
import type { ReportView } from '../../agent/detail-view';
import { fonts, radius, makeStyles } from '../theme';

/** Relatos dos cidadãos em cartão com linhas divididas (sem nome: anônimos para o agente). */
export function ReportList({ reports }: { reports: readonly ReportView[] }) {
  const styles = useStyles();
  return (
    <View style={styles.card}>
      {reports.map((report, index) => (
        <ReportRow
          // A lista não muda de ordem; o índice basta.
          // oxlint-disable-next-line react/no-array-index-key
          key={index}
          report={report}
          last={index === reports.length - 1}
        />
      ))}
    </View>
  );
}

/**
 * Um relato. Fora do `ReportList`, numa lista virtualizada (todos os relatos, P9): `first` e
 * `last` desenham as bordas do cartão em volta das linhas.
 */
export function ReportRow({
  report,
  first = false,
  last = false,
  framed = false,
}: {
  report: ReportView;
  first?: boolean;
  last?: boolean;
  /** Linha solta: ela mesma desenha a parte dela do cartão. */
  framed?: boolean;
}) {
  const styles = useStyles();
  return (
    <View
      style={[
        styles.row,
        !last && styles.divider,
        framed && styles.framed,
        framed && first && styles.framedFirst,
        framed && last && styles.framedLast,
      ]}
      accessible
    >
      <Text style={[styles.text, report.empty && styles.empty]}>{report.text}</Text>
      {/* Problema e respostas da abertura: a de risco em `danger`, com "indica risco" escrito. */}
      {report.answers.map((item) => (
        <Text key={item.key} style={[styles.answer, item.risky && styles.risky]}>
          {item.question} <Text style={styles.answerValue}>{item.answer}</Text>
          {item.risky ? ' · indica risco' : ''}
        </Text>
      ))}
      <Text style={styles.date}>
        {report.anonymous ? `${report.date} · ${ANONYMOUS_CITIZEN_LABEL}` : report.date}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: { padding: 16, gap: 4 },
  divider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  framed: {
    backgroundColor: colors.surface,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
  },
  framedFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  framedLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: radius.card,
    borderBottomRightRadius: radius.card,
  },
  text: { fontFamily: fonts.body, fontSize: 16, color: colors.textPrimary },
  empty: { color: colors.textSecondary },
  date: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondary },
  answer: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.textSecondary },
  answerValue: { fontFamily: fonts.bodySemibold, color: colors.textPrimary },
  risky: { color: colors.danger },
}));

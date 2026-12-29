import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, FlatList, Text, View } from 'react-native';
import { toAgentDetail } from '../../../../../agent/detail-view';
import { useAgentWorkOrder } from '../../../../../agent/use-agent-work-order';
import { ScreenHeader } from '../../../../../ui/ScreenHeader';
import { Screen } from '../../../../../ui/Screen';
import { ReportRow } from '../../../../../ui/agent/ReportList';
import { fonts, space, makeStyles, useColors } from '../../../../../ui/theme';

/** Relatos dos cidadãos: todos os relatos da ocorrência ("Ver os N relatos" da A2/A5). */
export default function RelatosDosCidadaos() {
  const styles = useStyles();
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state, here, now } = useAgentWorkOrder(id);
  const detail = state.phase === 'ready' ? state.detail : null;
  const view = useMemo(
    () => (detail ? toAgentDetail(detail, { here, queue: [], now }) : null),
    [detail, here, now],
  );

  return (
    <Screen>
      <ScreenHeader title="Relatos dos cidadãos" subtitle={view?.subtitle} />
      {view ? (
        // Lista virtualizada: uma ocorrência pode juntar muitos relatos, e montar todos de uma
        // vez travava a abertura da tela (P9).
        <FlatList
          data={view.reports.all}
          // A lista não muda de ordem; o índice basta.
          keyExtractor={(_, index) => String(index)}
          contentContainerStyle={styles.content}
          renderItem={({ item, index }) => (
            <ReportRow
              report={item}
              framed
              first={index === 0}
              last={index === view.reports.all.length - 1}
            />
          )}
        />
      ) : state.phase === 'loading' ? (
        <View style={styles.state}>
          <ActivityIndicator size="large" color={colors.primary} accessibilityLabel="Carregando" />
        </View>
      ) : (
        <View style={styles.state}>
          <Text style={styles.stateText}>Não foi possível carregar os relatos.</Text>
        </View>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  content: { paddingTop: 8, paddingHorizontal: space.gutter, paddingBottom: 24 },
  state: { paddingHorizontal: space.gutter, paddingTop: 32, alignItems: 'center' },
  stateText: {
    fontFamily: fonts.body,
    fontSize: 16,
    color: colors.textSecondary,
    textAlign: 'center',
  },
}));

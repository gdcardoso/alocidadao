import type { CategoryOption as Category } from '@alocidadao/shared';
import { memo } from 'react';
import { View } from 'react-native';
import { activityRows } from '../citizen/zones';
import { CategoryOption } from './CategoryOption';
import { makeStyles } from './theme';

export interface ActivityGridProps {
  categories: readonly Category[];
  /** 3 colunas; 2 com fonte do sistema grande, para "Lixo e entulho" não quebrar em três linhas. */
  columns: number;
  selectedId: string | null;
  onChoose: (category: Category) => void;
}

/**
 * Grade de atividades da Nova. `memo`: fica montada sob o formulário, e a digitação na observação
 * não deve renderizá-la de novo.
 */
export const ActivityGrid = memo(function ActivityGrid({
  categories,
  columns,
  selectedId,
  onChoose,
}: ActivityGridProps) {
  const styles = useStyles();
  return (
    <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel="Atividade">
      {activityRows(categories, columns).map((row) => (
        <View key={row[0]!.id} style={styles.row}>
          {row.map((c) => (
            <CategoryOption
              key={c.id}
              name={c.name}
              icon={c.icon}
              group={c.iconGroup}
              selected={selectedId === c.id}
              onPress={() => onChoose(c)}
            />
          ))}
          {Array.from({ length: columns - row.length }, (_, i) => (
            <View key={`empty-${i}`} style={styles.flex} />
          ))}
        </View>
      ))}
    </View>
  );
});

const useStyles = makeStyles(() => ({
  flex: { flex: 1 },
  grid: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
}));

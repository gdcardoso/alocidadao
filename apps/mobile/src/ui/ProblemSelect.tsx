import type { CategoryOption } from '@alocidadao/shared';
import { View } from 'react-native';
import { problemOptions } from '../citizen/form-answers';
import { ChoiceList } from './ChoiceList';
import { FieldLabel } from './FieldLabel';
import { makeStyles } from './theme';

export interface ProblemSelectProps {
  category: CategoryOption;
  value: string | undefined;
  onChange: (problemId: string) => void;
}

/**
 * Select obrigatório do problema (RF-30): os problemas na ordem cadastrada, com "Outro" por
 * último quando a atividade permite. Com uma opção só, ela já chega marcada (o rascunho faz).
 */
export function ProblemSelect({ category, value, onChange }: ProblemSelectProps) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <FieldLabel label="Qual é o problema?" requirement="required" section />
      <ChoiceList
        options={problemOptions(category).map((problem) => ({
          id: problem.id,
          label: problem.name,
        }))}
        value={value}
        onChange={onChange}
        accessibilityLabel="Qual é o problema?, obrigatório"
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  section: { gap: 12 },
}));

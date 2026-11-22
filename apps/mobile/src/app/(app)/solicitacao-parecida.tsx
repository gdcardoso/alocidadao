import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { answerSimilar, offeredSimilar } from '../../citizen/similar-channel';
import { SimilarPrompt } from '../../components/SimilarPrompt';
import { makeStyles } from '../../ui/theme';

/**
 * 5b no iOS: a folha nativa com a altura do conteúdo (`formSheet` + `fitToContents`, ver o
 * layout). Fechar arrastando conta como "sem escolha" e a Nova continua como estava.
 */
export default function SolicitacaoParecida() {
  const styles = useStyles();
  const [similar] = useState(offeredSimilar);

  // Sem nada oferecido (ex.: reabertura do app nesta rota), a folha não tem o que mostrar.
  useEffect(() => {
    if (!similar) router.back();
  }, [similar]);

  if (!similar) return null;
  return (
    <ScrollView contentContainerStyle={styles.content} bounces={false}>
      <SimilarPrompt
        similar={similar}
        onChoose={(support) => {
          answerSimilar(support);
          router.back();
        }}
      />
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  content: {
    paddingTop: 28,
    paddingHorizontal: 20,
    paddingBottom: 12,
    backgroundColor: colors.surface,
  },
}));

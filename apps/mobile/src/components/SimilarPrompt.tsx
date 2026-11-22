import type { SimilarOccurrence } from '@alocidadao/shared';
import { HandHeart, Users } from 'lucide-react-native';
import { Text, View } from 'react-native';
import { reportCountLabel, similarDistanceLabel } from '../citizen/new-request';
import { PrimaryButton, SecondaryButton } from '../ui/Button';
import { CategoryIcon } from '../ui/CategoryIcon';
import { StatusBadge } from '../ui/StatusBadge';
import { fonts, makeStyles, radius, useColors } from '../ui/theme';

export interface SimilarPromptProps {
  similar: SimilarOccurrence;
  /** `true`: entrar nesta solicitação; `false`: é outro problema. */
  onChoose: (support: boolean) => void;
}

/**
 * 5b · Já existe uma solicitação aqui perto. O conteúdo é o mesmo nos dois sistemas; quem o
 * apresenta muda: o painel inferior no Android e a folha nativa (rota) no iOS.
 */
export function SimilarPrompt({ similar, onChoose }: SimilarPromptProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.root}>
      <View style={styles.texts}>
        <Text style={styles.title} accessibilityRole="header">
          Já existe uma solicitação aqui perto
        </Text>
        <Text style={styles.text}>
          Se for o mesmo problema, entre nela: o pedido ganha força, e você acompanha o atendimento
          e recebe os avisos como se tivesse aberto.
        </Text>
      </View>
      <View style={styles.card}>
        <View style={styles.top}>
          <CategoryIcon icon={similar.icon} group={similar.iconGroup} />
          <View style={styles.flex}>
            <Text style={styles.name}>{similar.categoryName}</Text>
            <Text style={styles.meta}>{similarDistanceLabel(similar.distanceM)}</Text>
          </View>
        </View>
        <View style={styles.chips}>
          <View style={styles.reportChip}>
            <Users size={16} color={colors.textPrimary} />
            <Text style={styles.reportChipText}>{reportCountLabel(similar.reportCount)}</Text>
          </View>
          <StatusBadge status={similar.status === 'in_progress' ? 'in_progress' : 'open'} />
        </View>
      </View>
      <View style={styles.buttons}>
        <PrimaryButton
          label="É o mesmo, entrar nesta solicitação"
          icon={HandHeart}
          onPress={() => onChoose(true)}
        />
        <SecondaryButton label="Não, é outro problema" onPress={() => onChoose(false)} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { gap: 20 },
  flex: { flex: 1 },
  texts: { gap: 8 },
  title: { fontFamily: fonts.heading, fontSize: 22, color: colors.textPrimary },
  text: { fontFamily: fonts.body, fontSize: 16, color: colors.textSecondary },
  card: {
    backgroundColor: colors.bg,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.borderInput,
    padding: 16,
    gap: 14,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  name: { fontFamily: fonts.bodySemibold, fontSize: 17, color: colors.textPrimary },
  meta: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reportChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radius.digit,
    backgroundColor: colors.surface,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  reportChipText: { fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.textPrimary },
  buttons: { gap: 12 },
}));

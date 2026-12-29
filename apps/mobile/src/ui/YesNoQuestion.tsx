import { Check } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { FieldLabel } from './FieldLabel';
import { fonts, radius, makeStyles, useColors } from './theme';

export interface YesNoQuestionProps {
  text: string;
  /** `undefined` enquanto o cidadão não respondeu. */
  answer: boolean | undefined;
  onAnswer: (answer: boolean) => void;
  /** Obrigatória: o rótulo diz "obrigatório" e, sem resposta, a dica pede para responder. */
  required?: boolean;
  /** Texto de ajuda do formulário, abaixo da pergunta. */
  help?: string;
}

/** Dica sob a pergunta sem resposta; o leitor de tela a ouve nas próprias opções. */
const HINT = 'Responda Sim ou Não para enviar.';

const OPTIONS = [
  { value: true, label: 'Sim' },
  { value: false, label: 'Não' },
] as const;

/**
 * Pergunta de sim/não da abertura (#11): o texto e dois botões em pílula (48 de altura), como
 * um grupo de opções. Marcado: fundo `primary-soft`, borda `primary` 2 e o check. Sem resposta,
 * a dica abaixo diz que falta responder (o envio espera).
 */
export function YesNoQuestion({
  text,
  answer,
  onAnswer,
  required = true,
  help,
}: YesNoQuestionProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.question}>
      <FieldLabel label={text} requirement={required ? 'required' : 'optional'} />
      {help ? <Text style={styles.hint}>{help}</Text> : null}
      {/* A pergunta é lida uma vez, no nome de cada opção; o grupo não repete o texto. */}
      <View style={styles.row} accessibilityRole="radiogroup">
        {OPTIONS.map((option) => {
          const selected = answer === option.value;
          return (
            <Pressable
              key={option.label}
              onPress={() => onAnswer(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected, checked: selected }}
              accessibilityLabel={`${option.label}, ${text}${required ? ', obrigatório' : ''}`}
              accessibilityHint={required && answer === undefined ? HINT : undefined}
              style={[styles.option, selected ? styles.selected : styles.idle]}
            >
              {selected ? <Check size={18} color={colors.primary} strokeWidth={3} /> : null}
              <Text style={[styles.label, selected && styles.labelSelected]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {required && answer === undefined ? (
        <Text style={styles.hint} importantForAccessibility="no" accessibilityElementsHidden>
          {HINT}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  question: { gap: 10 },
  row: { flexDirection: 'row', gap: 12 },
  option: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    backgroundColor: colors.surface,
  },
  idle: { borderWidth: 1, borderColor: colors.borderInput },
  selected: { borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primarySoft },
  label: { fontFamily: fonts.bodySemibold, fontSize: 17, color: colors.textPrimary },
  labelSelected: { color: colors.primary },
  hint: { fontFamily: fonts.body, fontSize: 15, lineHeight: 20, color: colors.textSecondary },
}));

import type { CategoryOption, OpeningError } from '@alocidadao/shared';
import { ExternalLink } from 'lucide-react-native';
import { Linking, Text, View } from 'react-native';
import {
  fieldErrorText,
  linkFields,
  liveError,
  type AnswerField,
  type DraftAnswers,
  type DraftValue,
} from '../citizen/form-answers';
import { SecondaryButton } from './Button';
import { Checkbox } from './Checkbox';
import { ChoiceList } from './ChoiceList';
import { FieldLabel } from './FieldLabel';
import { LiveText } from './LiveText';
import { TextField } from './TextField';
import { YesNoQuestion } from './YesNoQuestion';
import { fonts, makeStyles } from './theme';

export interface FormFieldsProps {
  category: CategoryOption;
  answers: DraftAnswers;
  /** Erros da abertura (`validateOpening`); o de cada campo aparece junto dele. */
  errors: readonly OpeningError[];
  onChange: (fieldId: string, value: DraftValue) => void;
}

/**
 * Os campos do formulário da atividade, na ordem cadastrada (RF-31): sim/não, texto, número,
 * lista, confirmação e link. O link é um botão que abre no navegador do celular.
 */
export function FormFields({ category, answers, errors, onChange }: FormFieldsProps) {
  const styles = useStyles();
  if (category.form.fields.length === 0) return null;
  return (
    <View style={styles.fields}>
      {category.form.fields.map((field) =>
        field.type === 'link' ? (
          <SecondaryButton
            key={field.id}
            label={field.label}
            icon={ExternalLink}
            size="medium"
            accessibilityHint="Abre no navegador"
            onPress={() => void Linking.openURL(field.url)}
          />
        ) : (
          <AnswerInput
            key={field.id}
            field={field}
            value={answers[field.id]}
            error={liveError(errors, field.id)}
            onChange={(value) => onChange(field.id, value)}
          />
        ),
      )}
    </View>
  );
}

/** Atividade "só link": só os botões dos links, sem envio (a tela não abre solicitação). */
export function LinkButtons({ category }: { category: CategoryOption }) {
  const styles = useStyles();
  return (
    <View style={styles.fields}>
      {linkFields(category).map((field) => (
        <SecondaryButton
          key={field.id}
          label={field.label}
          icon={ExternalLink}
          size="medium"
          accessibilityHint="Abre no navegador"
          onPress={() => void Linking.openURL(field.url)}
        />
      ))}
    </View>
  );
}

function AnswerInput({
  field,
  value,
  error,
  onChange,
}: {
  field: AnswerField;
  value: DraftValue | undefined;
  error: ReturnType<typeof liveError>;
  onChange: (value: DraftValue) => void;
}) {
  const styles = useStyles();
  const requirement = field.required ? 'required' : 'optional';
  const errorText = error ? fieldErrorText(field, error) : null;
  switch (field.type) {
    case 'yes_no':
      return (
        <YesNoQuestion
          text={field.label}
          help={field.help}
          required={field.required}
          answer={typeof value === 'boolean' ? value : undefined}
          onAnswer={onChange}
        />
      );
    case 'text':
      return (
        <TextField
          label={field.label}
          requirement={requirement}
          help={field.help}
          error={errorText}
          maxLength={field.maxLength}
          value={typeof value === 'string' ? value : ''}
          onChangeText={onChange}
        />
      );
    case 'number':
      return (
        <TextField
          label={field.unit ? `${field.label} (${field.unit})` : field.label}
          requirement={requirement}
          help={field.help}
          error={errorText}
          keyboardType={field.integer ? 'number-pad' : 'decimal-pad'}
          value={typeof value === 'string' ? value : ''}
          onChangeText={onChange}
        />
      );
    case 'select':
      return (
        <View style={styles.group}>
          <FieldLabel label={field.label} requirement={requirement} />
          {field.help ? <Text style={styles.help}>{field.help}</Text> : null}
          <ChoiceList
            options={field.options}
            value={typeof value === 'string' ? value : undefined}
            onChange={onChange}
            accessibilityLabel={field.label + (field.required ? ', obrigatório' : '')}
          />
          {errorText ? <LiveText style={styles.error}>{errorText}</LiveText> : null}
        </View>
      );
    case 'checkbox':
      return (
        <View style={styles.group}>
          <Checkbox
            checked={value === true}
            onChange={onChange}
            label={field.required ? `${field.label} (obrigatório)` : field.label}
          />
          {field.help ? <Text style={styles.help}>{field.help}</Text> : null}
        </View>
      );
  }
}

const useStyles = makeStyles((colors) => ({
  fields: { gap: 20 },
  group: { gap: 10 },
  help: { fontFamily: fonts.body, fontSize: 15, lineHeight: 20, color: colors.textSecondary },
  error: { fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.danger },
}));

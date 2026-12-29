import {
  descriptionRequired,
  descriptionVisible,
  preselectedProblem,
  PROBLEM_OTHER,
  PROBLEM_OTHER_LABEL,
  validateOpening,
  type ActivityMode,
  type FormDefinition,
  type FormField,
  type IconGroup,
} from '@alocidadao/shared';
import { Camera, ExternalLink, Minus, Plus } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { CategorySquare } from '../../ui/CategorySquare';
import styles from './MobilePreview.module.css';

export interface MobilePreviewProps {
  name: string;
  icon: string;
  iconGroup: IconGroup;
  /** Na ordem do select. */
  problems: readonly { key: string; name: string }[];
  allowOther: boolean;
  mode: ActivityMode;
  /** `null` enquanto o formulário carrega (ou no editor de formulário, sem atividade). */
  form: FormDefinition | null;
  /** No editor de formulário não há atividade: o select de problema é só um exemplo. */
  sampleProblems?: boolean;
}

type Answers = Record<string, boolean | string>;

/** Valor da resposta como o app manda: número com vírgula vira número; vazio, nada. */
function answerValue(field: FormField, raw: boolean | string | undefined) {
  if (raw === undefined || raw === '') return undefined;
  if (field.type === 'number' && typeof raw === 'string') {
    const parsed = Number(raw.replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : raw;
  }
  return raw;
}

/**
 * A abertura como fica no celular (PRD, "Portal Alô Cidadão"): o select com os problemas na
 * ordem, o "Outro" no fim, a opção já marcada quando há uma só, os campos do formulário e o
 * anonimato. Dá para preencher: o rodapé diz o que ainda falta, com a mesma regra do app e da API
 * (`validateOpening`).
 */
export function MobilePreview({
  name,
  icon,
  iconGroup,
  problems,
  allowOther,
  mode,
  form,
  sampleProblems = false,
}: MobilePreviewProps) {
  const id = useId();
  const [chosen, setChosen] = useState<string>('');
  const [description, setDescription] = useState('');
  const [photoCount, setPhotoCount] = useState(0);
  const [answers, setAnswers] = useState<Answers>({});
  const [anonymous, setAnonymous] = useState(false);

  const ids = problems.map((problem) => ({ id: problem.key }));
  const preselected = preselectedProblem(ids, allowOther);
  // A escolha some quando o problema sai da lista ou o "Outro" é desligado.
  const valid =
    chosen === PROBLEM_OTHER ? allowOther : problems.some((problem) => problem.key === chosen);
  const problemId = valid ? chosen : (preselected ?? '');

  const header = (
    <div className={styles.appBar}>
      <CategorySquare icon={icon} iconGroup={iconGroup} size={36} />
      <strong className={styles.appTitle}>{name.trim() || 'Nome da atividade'}</strong>
    </div>
  );

  if (!form) {
    return (
      <Frame>
        {header}
        <p className={styles.muted}>Carregando o formulário…</p>
      </Frame>
    );
  }

  const links = form.fields.filter((field) => field.type === 'link');
  const linkButtons =
    links.length > 0 ? (
      <div className={styles.links}>
        {links.map((field) => (
          <span key={field.id} className={styles.linkButton}>
            <ExternalLink size={16} aria-hidden="true" />
            {field.label.trim() || 'Rótulo do botão'}
          </span>
        ))}
        <p className={styles.help}>Abre no navegador, no endereço que cada prefeitura cadastra.</p>
      </div>
    ) : null;

  if (mode === 'link_only') {
    return (
      <Frame>
        {header}
        <p className={styles.text}>Este serviço é feito no site da prefeitura.</p>
        {linkButtons ?? (
          <p className={styles.warning}>
            O formulário não tem nenhum link: a atividade “só link” não teria o que mostrar.
          </p>
        )}
      </Frame>
    );
  }

  const opening = { ...form, fields: form.fields };
  const values: Record<string, unknown> = {};
  for (const field of form.fields) {
    if (field.type === 'link') continue;
    const value = answerValue(field, answers[field.id]);
    if (value !== undefined) values[field.id] = value;
  }
  const result = validateOpening({
    form: opening,
    problems: ids,
    allowOther,
    problemId: problemId || undefined,
    description: descriptionVisible(form, problemId) ? description : undefined,
    photoCount,
    answers: values,
    anonymous,
  });
  const missing = result.ok
    ? []
    : [
        ...new Set(
          result.errors.map((error) => {
            if (error.field === 'problem') return 'o problema';
            if (error.field === 'description') return 'a observação';
            if (error.field === 'photos') return error.code === 'too_many' ? 'menos fotos' : 'foto';
            const field = form.fields.find((item) => item.id === error.field);
            return field?.label.trim() ? `“${field.label.trim()}”` : 'um campo';
          }),
        ),
      ];

  const setAnswer = (fieldId: string, value: boolean | string) =>
    setAnswers((current) => ({ ...current, [fieldId]: value }));
  const noteRequired = descriptionRequired(form, problemId);

  return (
    <Frame>
      {header}
      <div className={styles.field}>
        <label htmlFor={`${id}-problem`} className={styles.label}>
          Qual é o problema? <span className={styles.req}>obrigatório</span>
        </label>
        <select
          id={`${id}-problem`}
          className={styles.select}
          value={problemId}
          onChange={(event) => setChosen(event.target.value)}
        >
          {preselected ? null : <option value="">Escolha</option>}
          {problems.map((problem) => (
            <option key={problem.key} value={problem.key}>
              {problem.name.trim() || 'Problema sem nome'}
            </option>
          ))}
          {allowOther ? <option value={PROBLEM_OTHER}>{PROBLEM_OTHER_LABEL}</option> : null}
        </select>
        {sampleProblems ? (
          <p className={styles.help}>Os problemas vêm de cada atividade que usa o formulário.</p>
        ) : problems.length === 0 ? (
          <p className={styles.warning}>A atividade ainda não tem problemas.</p>
        ) : null}
      </div>

      {form.photos.mode === 'hidden' ? null : (
        <div className={styles.field}>
          <span className={styles.label}>
            Fotos{' '}
            <span className={styles.req}>
              {form.photos.mode === 'required'
                ? form.photos.min > 1
                  ? `ao menos ${form.photos.min}`
                  : 'obrigatória'
                : 'opcional'}
            </span>
          </span>
          <div className={styles.photos}>
            {Array.from({ length: form.photos.max }, (_, index) => (
              <span
                key={index}
                className={`${styles.photo} ${index < photoCount ? styles.photoTaken : ''}`}
              >
                <Camera size={18} aria-hidden="true" />
              </span>
            ))}
          </div>
          <div className={styles.stepper}>
            <button
              type="button"
              className={styles.stepButton}
              aria-label="Tirar uma foto a menos"
              disabled={photoCount === 0}
              onClick={() => setPhotoCount((count) => count - 1)}
            >
              <Minus size={14} aria-hidden="true" />
            </button>
            <span aria-live="polite">
              {photoCount} de {form.photos.max} {form.photos.max === 1 ? 'foto' : 'fotos'}
            </span>
            <button
              type="button"
              className={styles.stepButton}
              aria-label="Tirar mais uma foto"
              disabled={photoCount >= form.photos.max}
              onClick={() => setPhotoCount((count) => count + 1)}
            >
              <Plus size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {form.fields.map((field) => (
        <PreviewField
          key={field.id}
          id={`${id}-${field.id}`}
          field={field}
          value={answers[field.id]}
          onChange={(value) => setAnswer(field.id, value)}
        />
      ))}

      {descriptionVisible(form, problemId) ? (
        <div className={styles.field}>
          <label htmlFor={`${id}-note`} className={styles.label}>
            Observação{' '}
            <span className={styles.req}>{noteRequired ? 'obrigatória' : 'opcional'}</span>
          </label>
          <textarea
            id={`${id}-note`}
            className={styles.textarea}
            rows={2}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          {problemId === PROBLEM_OTHER ? (
            <p className={styles.help}>Com “Outro”, conte qual é o problema.</p>
          ) : null}
        </div>
      ) : null}

      {linkButtons}

      {form.allowAnonymous ? (
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={anonymous}
            onChange={(event) => setAnonymous(event.target.checked)}
          />
          Solicitar anonimato
        </label>
      ) : null}

      <p className={styles.location}>
        Localização {form.location.mode === 'required' ? 'obrigatória' : 'opcional'}: o app pede no
        passo seguinte.
      </p>

      <div className={styles.footer} aria-live="polite">
        <span className={`${styles.send} ${result.ok ? '' : styles.sendOff}`}>Enviar</span>
        <p className={styles.help}>
          {result.ok ? 'Pronto para enviar.' : `Para enviar, falta: ${missing.join(', ')}.`}
        </p>
      </div>
    </Frame>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <section className={styles.frame} aria-label="Pré-visualização no celular">
      <div className={styles.screen}>{children}</div>
    </section>
  );
}

interface PreviewFieldProps {
  id: string;
  field: FormField;
  value: boolean | string | undefined;
  onChange: (value: boolean | string) => void;
}

function PreviewField({ id, field, value, onChange }: PreviewFieldProps) {
  if (field.type === 'link') return null;
  const label = field.label.trim() || 'Campo sem rótulo';
  const required = field.required ? 'obrigatório' : 'opcional';
  const help = field.help?.trim() ? <p className={styles.help}>{field.help.trim()}</p> : null;

  if (field.type === 'checkbox') {
    return (
      <div className={styles.field}>
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={value === true}
            onChange={(event) => onChange(event.target.checked)}
          />
          {label}
          {field.required ? <span className={styles.req}>obrigatório</span> : null}
        </label>
        {help}
      </div>
    );
  }

  if (field.type === 'yes_no') {
    return (
      <fieldset className={styles.field}>
        <legend className={styles.label}>
          {label} <span className={styles.req}>{required}</span>
        </legend>
        <div className={styles.yesNo}>
          {[
            { key: 'sim', label: 'Sim', value: true },
            { key: 'nao', label: 'Não', value: false },
          ].map((option) => (
            <label
              key={option.key}
              className={`${styles.choice} ${value === option.value ? styles.choiceOn : ''}`}
            >
              <input
                type="radio"
                name={id}
                checked={value === option.value}
                onChange={() => onChange(option.value)}
              />
              {option.label}
            </label>
          ))}
        </div>
        {help}
      </fieldset>
    );
  }

  if (field.type === 'select') {
    return (
      <div className={styles.field}>
        <label htmlFor={id} className={styles.label}>
          {label} <span className={styles.req}>{required}</span>
        </label>
        <select
          id={id}
          className={styles.select}
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Escolha</option>
          {field.options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label.trim() || 'Opção sem nome'}
            </option>
          ))}
        </select>
        {help}
      </div>
    );
  }

  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {field.type === 'number' && field.unit ? ` (${field.unit})` : ''}{' '}
        <span className={styles.req}>{required}</span>
      </label>
      <input
        id={id}
        className={styles.input}
        inputMode={field.type === 'number' ? 'decimal' : undefined}
        maxLength={field.type === 'text' ? field.maxLength : undefined}
        value={typeof value === 'string' ? value : ''}
        onChange={(event) => onChange(event.target.value)}
      />
      {help}
    </div>
  );
}

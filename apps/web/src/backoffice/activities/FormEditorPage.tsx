import {
  CATALOG_NAME_MAX,
  FIELD_MODES,
  FORM_FIELD_TYPE_LABELS,
  FORM_FIELD_TYPES,
  FORM_FIELDS_MAX,
  FORM_PHOTOS_MAX,
  type FieldMode,
  type FormDefinition,
  type FormDetail,
  type FormFieldType,
} from '@alocidadao/shared';
import { ArrowLeft, Plus, Save } from 'lucide-react';
import { useId, useState } from 'react';
import { Link, useBeforeUnload, useNavigate, useParams } from 'react-router';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import fields from '../../ui/Field.module.css';
import { Switch } from '../../ui/Switch';
import { useToast } from '../../ui/Toast';
import { useDocumentTitle } from '../../ui/use-document-title';
import { useBackofficeContext } from '../use-backoffice-context';
import { catalogErrorMessage } from './activity-errors';
import { activityCountLabel, catalogTabHref } from './activity-labels';
import { useFormDetail, useSaveForm } from './activity-queries';
import {
  emptyFormDefinition,
  formIssues,
  moveItem,
  newField,
  withPhotoLimit,
  withPhotoMode,
} from './catalog-rules';
import styles from './EditorPage.module.css';
import { FormFieldEditor } from './FormFieldEditor';
import { MobilePreview } from './MobilePreview';
import { CATALOG_NAME_MIN, NameField } from './NameField';

const MODE_LABELS: Record<FieldMode, string> = {
  hidden: 'Não pede',
  optional: 'Opcional',
  required: 'Obrigatória',
};

const SAMPLE_PROBLEMS = [
  { key: 'sample-1', name: 'Problema 1 da atividade' },
  { key: 'sample-2', name: 'Problema 2 da atividade' },
];

/** `/backoffice/formularios/:id` e `/backoffice/formularios/novo`. */
export function FormEditorPage() {
  const { id } = useParams();
  const creating = id === undefined || id === 'novo';
  const query = useFormDetail(creating ? null : id);
  // O papel decide se o editor abre só para leitura: espera-se por ele antes de mostrar.
  const context = useBackofficeContext();
  const backTo = catalogTabHref('forms');

  if (!creating && query.isError) {
    return (
      <div className={styles.page}>
        <p className={styles.state} role="alert">
          Não foi possível carregar o formulário. <Link to={backTo}>Voltar para Formulários</Link>
        </p>
      </div>
    );
  }
  if ((!creating && !query.data) || (!context.data && !context.isError)) {
    return (
      <div className={styles.page}>
        <p className={styles.state}>Carregando…</p>
      </div>
    );
  }
  return <FormEditor key={query.data?.id ?? 'novo'} detail={creating ? null : query.data!} />;
}

function FormEditor({ detail }: { detail: FormDetail | null }) {
  const id = useId();
  const toast = useToast();
  const navigate = useNavigate();
  const context = useBackofficeContext();
  const isAdmin = context.data?.platformRole === 'admin';
  const save = useSaveForm();
  const backTo = catalogTabHref('forms');
  const [name, setName] = useState(detail?.name ?? '');
  const [definition, setDefinition] = useState<FormDefinition>(
    () => detail?.definition ?? emptyFormDefinition(),
  );
  const [addType, setAddType] = useState<FormFieldType>('yes_no');
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  useDocumentTitle(detail ? detail.name : 'Novo formulário');

  const trimmed = name.trim();
  const renaming = detail ? trimmed !== detail.name : trimmed !== '';
  const changingDefinition =
    JSON.stringify(definition) !== JSON.stringify(detail?.definition ?? emptyFormDefinition());
  const dirty = renaming || changingDefinition;
  const issues = formIssues(definition);
  const nameMissing = trimmed.length < CATALOG_NAME_MIN;
  useBeforeUnload((event) => {
    if (dirty) event.preventDefault();
  });

  const setPhotos = (photos: FormDefinition['photos']) => setDefinition((d) => ({ ...d, photos }));
  const setFields = (update: (list: FormDefinition['fields']) => FormDefinition['fields']) =>
    setDefinition((d) => ({ ...d, fields: update(d.fields) }));

  function submit() {
    setGeneralError(null);
    if (issues.length > 0 || nameMissing) {
      setShowIssues(true);
      return;
    }
    const body = { ...(renaming ? { name: trimmed } : {}), definition };
    save.mutate(
      detail
        ? { kind: 'update', id: detail.id, body }
        : { kind: 'create', body: { name: trimmed, definition } },
      {
        onSuccess: (saved) => {
          toast.show(
            detail
              ? detail.activityCount > 0
                ? 'Formulário salvo. A mudança vale para as próximas aberturas.'
                : 'Formulário salvo.'
              : 'Formulário criado.',
          );
          if (!detail) navigate(`/backoffice/formularios/${saved.id}`, { replace: true });
        },
        onError: (error) => {
          const message = catalogErrorMessage(error, 'form');
          if (message.field === 'name') setNameError(message.text);
          else setGeneralError(message.text);
        },
      },
    );
  }

  const photos = definition.photos;
  const inUse = detail !== null && detail.activityCount > 0;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.backLink} to={backTo}>
          <ArrowLeft size={16} aria-hidden="true" />
          Voltar para Formulários
        </Link>
        <div className={styles.titleRow}>
          <div className={styles.titleLine}>
            <h1 className={styles.title}>{detail ? detail.name : 'Novo formulário'}</h1>
            {detail?.isDefault ? <Badge tone="subtle">Padrão</Badge> : null}
            {detail ? (
              <Badge tone="muted">
                {detail.activityCount === 0
                  ? 'Nenhuma atividade'
                  : activityCountLabel(detail.activityCount)}
              </Badge>
            ) : null}
          </div>
          {isAdmin ? (
            <div className={styles.actions}>
              {inUse ? (
                <p className={styles.saveNote} id={`${id}-note`}>
                  A mudança vale só para as próximas aberturas. As solicitações já abertas guardam o
                  formulário como era.
                </p>
              ) : null}
              <Button
                size="sm"
                icon={<Save size={15} aria-hidden="true" />}
                disabled={save.isPending || (detail !== null && !dirty)}
                aria-describedby={inUse ? `${id}-note` : undefined}
                onClick={submit}
              >
                {detail ? 'Salvar' : 'Criar formulário'}
              </Button>
            </div>
          ) : null}
        </div>
      </header>

      <div className={styles.content}>
        <fieldset className={styles.form} disabled={!isAdmin}>
          {isAdmin ? null : <p className={fields.help}>Só o Admin da equipe altera o catálogo.</p>}
          {generalError ? (
            <p className={fields.error} role="alert">
              {generalError}
            </p>
          ) : null}
          {showIssues && (issues.length > 0 || nameMissing) ? (
            <div className={styles.issues} role="alert">
              <strong>Antes de salvar:</strong>
              <ul>
                {nameMissing ? <li>escreva o nome do formulário.</li> : null}
                {issues.map((issue) => (
                  <li key={`${issue.fieldId}-${issue.text}`}>
                    {issue.fieldId ? (
                      <a href={`#field-${issue.fieldId}`}>{issue.text}</a>
                    ) : (
                      issue.text
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <section className={styles.panel} aria-labelledby={`${id}-ident`}>
            <h2 id={`${id}-ident`} className={styles.panelTitle}>
              Identificação
            </h2>
            <NameField
              id={`${id}-name`}
              label="Nome do formulário"
              value={name}
              maxLength={CATALOG_NAME_MAX}
              placeholder="Ex.: Buraco e pavimentação"
              help="Só a equipe vê o nome: ele ajuda a escolher o formulário na atividade."
              error={nameError}
              disabled={!isAdmin}
              onChange={(value) => {
                setName(value);
                setNameError(null);
              }}
            />
          </section>

          <section className={styles.panel} aria-labelledby={`${id}-fixed`}>
            <h2 id={`${id}-fixed`} className={styles.panelTitle}>
              Campos fixos
            </h2>
            <p className={styles.panelHint}>Aparecem em toda abertura, nesta ordem no app.</p>
            <div className={styles.row}>
              <div className={fields.field}>
                <label htmlFor={`${id}-photos`} className={fields.label}>
                  Fotos
                </label>
                <select
                  id={`${id}-photos`}
                  className={fields.select}
                  value={photos.mode}
                  onChange={(event) =>
                    setPhotos(withPhotoMode(photos, event.target.value as FieldMode))
                  }
                >
                  {FIELD_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode === 'hidden' ? 'Não pede foto' : MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
              </div>
              {photos.mode === 'required' ? (
                <div className={`${fields.field} ${styles.narrow}`}>
                  <label htmlFor={`${id}-photos-min`} className={fields.label}>
                    Mínimo
                  </label>
                  <select
                    id={`${id}-photos-min`}
                    className={fields.select}
                    value={photos.min}
                    onChange={(event) =>
                      setPhotos(withPhotoLimit(photos, 'min', Number(event.target.value)))
                    }
                  >
                    {Array.from({ length: FORM_PHOTOS_MAX }, (_, index) => index + 1).map(
                      (value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ),
                    )}
                  </select>
                </div>
              ) : null}
              {photos.mode === 'hidden' ? null : (
                <div className={`${fields.field} ${styles.narrow}`}>
                  <label htmlFor={`${id}-photos-max`} className={fields.label}>
                    Máximo
                  </label>
                  <select
                    id={`${id}-photos-max`}
                    className={fields.select}
                    value={photos.max}
                    onChange={(event) =>
                      setPhotos(withPhotoLimit(photos, 'max', Number(event.target.value)))
                    }
                  >
                    {Array.from({ length: FORM_PHOTOS_MAX }, (_, index) => index + 1).map(
                      (value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ),
                    )}
                  </select>
                </div>
              )}
            </div>
            <div className={styles.row}>
              <div className={fields.field}>
                <label htmlFor={`${id}-desc`} className={fields.label}>
                  Observação do cidadão
                </label>
                <select
                  id={`${id}-desc`}
                  className={fields.select}
                  value={definition.description.mode}
                  aria-describedby={`${id}-desc-help`}
                  onChange={(event) =>
                    setDefinition((d) => ({
                      ...d,
                      description: { mode: event.target.value as FieldMode },
                    }))
                  }
                >
                  {FIELD_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {MODE_LABELS[mode]}
                    </option>
                  ))}
                </select>
                <p id={`${id}-desc-help`} className={fields.help}>
                  Com “Outro”, ela aparece e passa a ser obrigatória de todo jeito.
                </p>
              </div>
              <div className={fields.field}>
                <label htmlFor={`${id}-loc`} className={fields.label}>
                  Localização
                </label>
                <select
                  id={`${id}-loc`}
                  className={fields.select}
                  value={definition.location.mode}
                  onChange={(event) =>
                    setDefinition((d) => ({
                      ...d,
                      location: { mode: event.target.value as 'optional' | 'required' },
                    }))
                  }
                >
                  <option value="required">Obrigatória</option>
                  <option value="optional">Opcional</option>
                </select>
              </div>
            </div>
            <div className={styles.inline}>
              <Switch
                checked={definition.allowAnonymous}
                label="Permitir anonimato"
                disabled={!isAdmin}
                onChange={(allowAnonymous) => setDefinition((d) => ({ ...d, allowAnonymous }))}
              />
              <span aria-hidden="true">Permitir anonimato</span>
            </div>
            <p className={styles.panelHint} style={{ marginTop: -8 }}>
              Mostra “Solicitar anonimato” ao cidadão: o painel mostra “Cidadão anônimo”.
            </p>
          </section>

          <section className={styles.panel} aria-labelledby={`${id}-extra`}>
            <h2 id={`${id}-extra`} className={styles.panelTitle}>
              Campos extras
            </h2>
            <p className={styles.panelHint}>
              Na ordem em que o cidadão responde. Até {FORM_FIELDS_MAX} campos.
            </p>
            {definition.fields.length === 0 ? (
              <p className={fields.help}>Nenhum campo extra: o app pede só os campos fixos.</p>
            ) : (
              <ol className={styles.list}>
                {definition.fields.map((field, index) => (
                  <FormFieldEditor
                    key={field.id}
                    field={field}
                    index={index}
                    count={definition.fields.length}
                    disabled={!isAdmin}
                    onChange={(next) =>
                      setFields((list) => list.map((item) => (item.id === field.id ? next : item)))
                    }
                    onMove={(delta) => setFields((list) => moveItem(list, index, delta))}
                    onRemove={() =>
                      setFields((list) => list.filter((item) => item.id !== field.id))
                    }
                  />
                ))}
              </ol>
            )}
            {isAdmin ? (
              <div className={styles.add}>
                <div className={fields.field}>
                  <label htmlFor={`${id}-add-type`} className={fields.label}>
                    Tipo do campo
                  </label>
                  <select
                    id={`${id}-add-type`}
                    className={fields.select}
                    value={addType}
                    onChange={(event) => setAddType(event.target.value as FormFieldType)}
                  >
                    {FORM_FIELD_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {FORM_FIELD_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  variant="secondary"
                  size="md"
                  icon={<Plus size={16} aria-hidden="true" />}
                  disabled={definition.fields.length >= FORM_FIELDS_MAX}
                  onClick={() => {
                    const field = newField(addType);
                    setFields((list) => [...list, field]);
                    // O foco vai para o rótulo do campo novo.
                    requestAnimationFrame(() =>
                      document.getElementById(`field-${field.id}-label`)?.focus(),
                    );
                  }}
                >
                  Adicionar campo
                </Button>
              </div>
            ) : null}
          </section>
        </fieldset>

        <MobilePreview
          name="Atividade de exemplo"
          icon="circle-ellipsis"
          iconGroup="infrastructure"
          problems={SAMPLE_PROBLEMS}
          allowOther
          mode="request"
          form={definition}
          sampleProblems
        />
      </div>
    </div>
  );
}

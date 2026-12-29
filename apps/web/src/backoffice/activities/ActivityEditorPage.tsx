import {
  ACTIVITY_CLUSTER_RADIUS_MAX_M,
  CATALOG_NAME_MAX,
  linkFieldIds,
  ZONE_LABELS,
  ZONES,
  type Activity,
  type ActivityMode,
  type FormDefinition,
  type Zone,
} from '@alocidadao/shared';
import { ArrowLeft, Save } from 'lucide-react';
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
import {
  catalogTabHref,
  fieldCountLabel,
  requestCountLabel,
  tenantCountLabel,
} from './activity-labels';
import {
  useActivityDetail,
  useActivityGroups,
  useFormDetail,
  useForms,
  useProblems,
  useSaveActivity,
} from './activity-queries';
import {
  needsReorder,
  orderedIdsAfterSave,
  problemRowKey,
  problemsBody,
  type ProblemRow,
} from './catalog-rules';
import styles from './EditorPage.module.css';
import { IconPicker } from './IconPicker';
import { MobilePreview } from './MobilePreview';
import { CATALOG_NAME_MIN, NameField } from './NameField';
import { ProblemListEditor } from './ProblemListEditor';

const DEFAULT_RADIUS_M = 50;

interface Draft {
  name: string;
  icon: string;
  groupId: string;
  zones: Zone[];
  problems: ProblemRow[];
  allowOther: boolean;
  /** `null` usa o Formulário padrão. */
  formId: string | null;
  mode: ActivityMode;
  radius: string;
}

function draftFrom(activity: Activity | null): Draft {
  if (!activity) {
    return {
      name: '',
      icon: '',
      groupId: '',
      zones: ['urban'],
      problems: [],
      allowOther: true,
      formId: null,
      mode: 'request',
      radius: String(DEFAULT_RADIUS_M),
    };
  }
  return {
    name: activity.name,
    icon: activity.icon,
    groupId: activity.groupId ?? '',
    zones: [...activity.zones],
    problems: activity.problems.map((problem) => ({ kind: 'existing', ...problem })),
    allowOther: activity.allowOther,
    formId: activity.formId,
    mode: activity.mode,
    radius: String(activity.clusterRadiusM),
  };
}

/** O que impede salvar, em português e na ordem da tela. */
function draftIssues(draft: Draft, form: FormDefinition | undefined): string[] {
  const issues: string[] = [];
  if (draft.name.trim().length < CATALOG_NAME_MIN) issues.push('escreva o nome da atividade.');
  if (draft.icon === '') issues.push('escolha o ícone.');
  if (draft.groupId === '') issues.push('escolha a categoria interna.');
  if (draft.zones.length === 0) issues.push('marque ao menos uma zona.');
  if (draft.problems.length === 0) issues.push('adicione ao menos um problema.');
  if (draft.mode === 'link_only' && form && linkFieldIds(form).length === 0) {
    issues.push('“só link” pede um formulário com ao menos um campo de link.');
  }
  const radius = Number(draft.radius);
  if (
    draft.radius.trim() === '' ||
    !Number.isInteger(radius) ||
    radius < 0 ||
    radius > ACTIVITY_CLUSTER_RADIUS_MAX_M
  ) {
    issues.push(`o raio vai de 0 a ${ACTIVITY_CLUSTER_RADIUS_MAX_M} metros, sem casas decimais.`);
  }
  return issues;
}

/** Resumo do que o formulário pede, ao lado da escolha (PRD, "Abertura"). */
function formSummary(form: FormDefinition): string[] {
  const photos =
    form.photos.mode === 'hidden'
      ? 'Sem foto'
      : form.photos.mode === 'required'
        ? `Foto obrigatória (${form.photos.min} a ${form.photos.max})`
        : `Foto opcional (até ${form.photos.max})`;
  const description = {
    hidden: 'sem observação',
    optional: 'observação opcional',
    required: 'observação obrigatória',
  }[form.description.mode];
  const extras = form.fields.filter((field) => field.type !== 'link').length;
  const links = linkFieldIds(form).length;
  return [
    photos,
    description,
    extras === 0 ? 'sem campos extras' : fieldCountLabel(extras),
    ...(links > 0 ? [links === 1 ? '1 link' : `${links} links`] : []),
    form.allowAnonymous ? 'permite anonimato' : 'sem anonimato',
  ];
}

/** `/backoffice/atividades/:id` e `/backoffice/atividades/nova`. */
export function ActivityEditorPage() {
  const { id } = useParams();
  const creating = id === undefined || id === 'nova';
  const query = useActivityDetail(creating ? null : id);
  // O papel decide se o editor abre só para leitura: espera-se por ele antes de mostrar.
  const context = useBackofficeContext();
  const backTo = catalogTabHref('activities');

  if (!creating && query.isError) {
    return (
      <div className={styles.page}>
        <p className={styles.state} role="alert">
          Não foi possível carregar a atividade. <Link to={backTo}>Voltar para Atividades</Link>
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
  return <ActivityEditor key={query.data?.id ?? 'nova'} activity={creating ? null : query.data!} />;
}

function ActivityEditor({ activity }: { activity: Activity | null }) {
  const id = useId();
  const toast = useToast();
  const navigate = useNavigate();
  const context = useBackofficeContext();
  const isAdmin = context.data?.platformRole === 'admin';
  const save = useSaveActivity();
  const groups = useActivityGroups();
  const forms = useForms();
  const problems = useProblems();
  const [initial, setInitial] = useState(() => draftFrom(activity));
  const [draft, setDraft] = useState(initial);
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  useDocumentTitle(activity ? activity.name : 'Nova atividade');

  const formItems = forms.data?.items ?? [];
  const defaultForm = formItems.find((form) => form.isDefault);
  const chosenFormId = draft.formId ?? defaultForm?.id ?? null;
  const formDetail = useFormDetail(chosenFormId);
  const form = formDetail.data?.definition;
  const group = groups.data?.items.find((item) => item.id === draft.groupId);
  const iconGroup = group?.iconGroup ?? activity?.iconGroup ?? 'infrastructure';

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const issues = draftIssues(draft, form);
  useBeforeUnload((event) => {
    if (dirty) event.preventDefault();
  });

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  function toggleZone(zone: Zone, on: boolean) {
    set(
      'zones',
      ZONES.filter((item) => (item === zone ? on : draft.zones.includes(item))),
    );
  }

  async function submit() {
    setGeneralError(null);
    if (issues.length > 0) {
      setShowIssues(true);
      return;
    }
    const body = {
      name: draft.name.trim(),
      icon: draft.icon,
      groupId: draft.groupId,
      zones: draft.zones,
      ...problemsBody(draft.problems),
      allowOther: draft.allowOther,
      formId: draft.formId,
      clusterRadiusM: Number(draft.radius),
      mode: draft.mode,
    };
    try {
      let saved = await save.mutateAsync(
        activity ? { kind: 'update', id: activity.id, body } : { kind: 'create', body },
      );
      // A API põe os problemas novos no fim: se a tela os pôs no meio, um segundo envio acerta.
      if (needsReorder(draft.problems)) {
        const ids = orderedIdsAfterSave(draft.problems, saved.problems);
        if (ids) {
          saved = await save.mutateAsync({
            kind: 'update',
            id: saved.id,
            body: { problemIds: ids },
          });
        }
      }
      toast.show(activity ? 'Atividade salva.' : 'Atividade criada no catálogo.');
      if (activity) {
        // A tela passa a mostrar o que foi gravado (os problemas novos ganham id).
        const next = draftFrom(saved);
        setInitial(next);
        setDraft(next);
      } else {
        navigate(`/backoffice/atividades/${saved.id}`, { replace: true });
      }
    } catch (error) {
      const message = catalogErrorMessage(error, 'activity');
      if (message.field === 'name') setNameError(message.text);
      else setGeneralError(message.text);
    }
  }

  const previewProblems = draft.problems.map((row) => ({
    key: problemRowKey(row),
    name: row.name,
  }));
  const catalog = problems.data?.items ?? [];

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.backLink} to={catalogTabHref('activities')}>
          <ArrowLeft size={16} aria-hidden="true" />
          Voltar para Atividades
        </Link>
        <div className={styles.titleRow}>
          <div className={styles.titleLine}>
            <h1 className={styles.title}>{activity ? activity.name : 'Nova atividade'}</h1>
            {activity ? (
              <Badge tone="muted">
                {activity.releasedTenantCount === 0
                  ? 'Nenhuma prefeitura'
                  : `Liberada em ${tenantCountLabel(activity.releasedTenantCount)}`}
              </Badge>
            ) : null}
            {activity && activity.openRequestCount > 0 ? (
              <Badge tone="subtle">{requestCountLabel(activity.openRequestCount)}</Badge>
            ) : null}
          </div>
          {isAdmin ? (
            <div className={styles.actions}>
              {activity && activity.releasedTenantCount > 0 ? (
                <p className={styles.saveNote} id={`${id}-note`}>
                  Vale para todas as prefeituras que liberaram a atividade, nas próximas aberturas.
                </p>
              ) : null}
              <Button
                size="sm"
                icon={<Save size={15} aria-hidden="true" />}
                disabled={save.isPending || (activity !== null && !dirty)}
                aria-describedby={
                  activity && activity.releasedTenantCount > 0 ? `${id}-note` : undefined
                }
                onClick={() => void submit()}
              >
                {activity ? 'Salvar' : 'Criar atividade'}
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
          {showIssues && issues.length > 0 ? (
            <div className={styles.issues} role="alert">
              <strong>Antes de salvar:</strong>
              <ul>
                {issues.map((issue) => (
                  <li key={issue}>{issue}</li>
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
              label="Nome da atividade"
              value={draft.name}
              maxLength={CATALOG_NAME_MAX}
              placeholder="Ex.: Tapa-buraco"
              help="É o nome que o cidadão vê no app e a prefeitura vê no painel."
              error={nameError}
              disabled={!isAdmin}
              onChange={(value) => {
                set('name', value);
                setNameError(null);
              }}
            />
            <div className={fields.field}>
              <label htmlFor={`${id}-group`} className={fields.label}>
                Categoria interna
              </label>
              <select
                id={`${id}-group`}
                className={fields.select}
                value={draft.groupId}
                aria-describedby={`${id}-group-help`}
                onChange={(event) => set('groupId', event.target.value)}
              >
                <option value="">Escolha</option>
                {(groups.data?.items ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <p id={`${id}-group-help`} className={fields.help}>
                Só agrupa no portal. A cor do ícone vem dela.
              </p>
            </div>
            <div className={fields.field}>
              <span id={`${id}-icon`} className={fields.label}>
                Ícone
              </span>
              <IconPicker
                value={draft.icon}
                iconGroup={iconGroup}
                labelledBy={`${id}-icon`}
                disabled={!isAdmin}
                onChange={(icon) => set('icon', icon)}
              />
            </div>
          </section>

          <section className={styles.panel} aria-labelledby={`${id}-zone`}>
            <h2 id={`${id}-zone`} className={styles.panelTitle}>
              Zona
            </h2>
            <p className={styles.panelHint}>
              As duas marcadas é o caso “Geral”. No app, com atividades das duas zonas, o cidadão vê
              as abas Zona Urbana e Zona Rural.
            </p>
            <div className={styles.checkRow} role="group" aria-labelledby={`${id}-zone`}>
              {ZONES.map((zone) => (
                <label key={zone} className={styles.check}>
                  <input
                    type="checkbox"
                    checked={draft.zones.includes(zone)}
                    onChange={(event) => toggleZone(zone, event.target.checked)}
                  />
                  {ZONE_LABELS[zone]}
                </label>
              ))}
            </div>
          </section>

          <section className={styles.panel} aria-labelledby={`${id}-problems`}>
            <h2 id={`${id}-problems`} className={styles.panelTitle}>
              Problemas específicos
            </h2>
            <p className={styles.panelHint}>
              O cidadão escolhe um no select “Qual é o problema?”, nesta ordem. Com um só e sem
              “Outro”, ele já vem marcado.
            </p>
            <ProblemListEditor
              rows={draft.problems}
              catalog={catalog}
              disabled={!isAdmin}
              onChange={(rows) => set('problems', rows)}
            />
            <div className={styles.inline}>
              <Switch
                checked={draft.allowOther}
                label="Permite Outro"
                disabled={!isAdmin}
                onChange={(value) => set('allowOther', value)}
              />
              <span aria-hidden="true">Permite “Outro”</span>
            </div>
            <p className={styles.panelHint} style={{ marginTop: -8 }}>
              “Outro” entra no fim do select e torna a observação obrigatória.
            </p>
          </section>

          <section className={styles.panel} aria-labelledby={`${id}-opening`}>
            <h2 id={`${id}-opening`} className={styles.panelTitle}>
              Abertura
            </h2>
            <div className={styles.checkRow} role="radiogroup" aria-label="Modo de abertura">
              {(
                [
                  { value: 'request', label: 'Solicitação', help: 'o cidadão envia pelo app' },
                  {
                    value: 'link_only',
                    label: 'Só link',
                    help: 'o app mostra os links e não envia nada',
                  },
                ] as const
              ).map((option) => (
                <label key={option.value} className={styles.check}>
                  <input
                    type="radio"
                    name={`${id}-mode`}
                    checked={draft.mode === option.value}
                    onChange={() => set('mode', option.value)}
                  />
                  <span>
                    {option.label} <span className={styles.itemMeta}>— {option.help}</span>
                  </span>
                </label>
              ))}
            </div>
            <div className={fields.field}>
              <label htmlFor={`${id}-form`} className={fields.label}>
                Formulário
              </label>
              <select
                id={`${id}-form`}
                className={fields.select}
                value={chosenFormId ?? ''}
                onChange={(event) =>
                  set('formId', event.target.value === defaultForm?.id ? null : event.target.value)
                }
              >
                {formItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            {form ? (
              <div className={styles.summary}>
                {formSummary(form).map((part) => (
                  <span key={part}>{part}</span>
                ))}
                {chosenFormId ? (
                  <Link to={`/backoffice/formularios/${chosenFormId}`}>Abrir o formulário</Link>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className={styles.panel} aria-labelledby={`${id}-dup`}>
            <h2 id={`${id}-dup`} className={styles.panelTitle}>
              Duplicidade
            </h2>
            <div className={`${fields.field}`} style={{ maxWidth: 240 }}>
              <label htmlFor={`${id}-radius`} className={fields.label}>
                Raio para juntar (metros)
              </label>
              <input
                id={`${id}-radius`}
                className={fields.input}
                inputMode="numeric"
                value={draft.radius}
                aria-describedby={`${id}-radius-help`}
                onChange={(event) => set('radius', event.target.value)}
              />
            </div>
            <p id={`${id}-radius-help`} className={fields.help}>
              Solicitações da mesma atividade a menos desta distância viram uma ocorrência só. 0 não
              junta. Vale igual em todas as prefeituras.
            </p>
          </section>
        </fieldset>

        <MobilePreview
          name={draft.name}
          icon={draft.icon}
          iconGroup={iconGroup}
          problems={previewProblems}
          allowOther={draft.allowOther}
          mode={draft.mode}
          form={form ?? null}
        />
      </div>
    </div>
  );
}

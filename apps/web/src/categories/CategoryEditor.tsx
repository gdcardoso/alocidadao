import {
  CATEGORY_ICON_OPTIONS,
  CATEGORY_NAME_MAX,
  DEADLINE_DAYS_MAX,
  DEFAULT_CLUSTER_RADIUS_M,
  ICON_GROUP_LABELS,
  ICON_GROUPS,
  NAME_MIN,
  type CategoryCreateBody,
  type CategoryRow,
  type CategoryUpdateBody,
  type IconGroup,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { departmentsKey } from '../managers/managers-keys';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { errorCode } from '../occurrence/use-occurrence-actions';
import { generalErrorMessage } from '../teams/team-errors';
import { Button } from '../ui/Button';
import { CategorySquare } from '../ui/CategorySquare';
import fields from '../ui/Field.module.css';
import { useToast } from '../ui/Toast';
import { categoriesKey } from './category-keys';
import { DEPARTMENT_UNAVAILABLE_MESSAGE, selectableDepartments } from './selectable-departments';
import { SupportLinks } from '../support/SupportLinks';
import styles from './Categories.module.css';

export interface CategoryEditorProps {
  /** Sem `category`, cria com os padrões; com `category`, edita. */
  category?: CategoryRow;
  onClose: () => void;
  /** Avisa quando há mudança não salva (a página confirma antes de descartar). */
  onDirtyChange?: (dirty: boolean) => void;
}

/** Painel de 400 à direita: `Editar: {nome}` ou `Nova categoria`. */
export function CategoryEditor({ category, onClose, onDirtyChange }: CategoryEditorProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const ids = useId();
  const editing = category !== undefined;
  const [name, setName] = useState(category?.name ?? '');
  const [icon, setIcon] = useState(category?.icon ?? 'circle-ellipsis');
  const [iconGroup, setIconGroup] = useState<IconGroup>(category?.iconGroup ?? 'public_services');
  const [departmentId, setDepartmentId] = useState(category?.departmentId ?? '');
  // O prazo ao atribuir vem do prazo da etapa no fluxo; o da categoria só vale sem fluxo
  // (legado) e não aparece mais na tela: o editor mantém o valor que já existe.
  const [deadline] = useState(String(category?.defaultDeadlineDays ?? 7));
  // O raio de duplicidade é parâmetro da prefeitura definido no backoffice (#12): aqui só aparece.
  const radius = category?.clusterRadiusM ?? DEFAULT_CLUSTER_RADIUS_M;
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const departments = useQuery({
    queryKey: departmentsKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelDepartments(tenantId)),
    staleTime: 60_000,
  });

  const dirty =
    name !== (category?.name ?? '') ||
    icon !== (category?.icon ?? 'circle-ellipsis') ||
    iconGroup !== (category?.iconGroup ?? 'public_services') ||
    departmentId !== (category?.departmentId ?? '');
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  // Editar sem mudança não tem o que salvar: o Salvar acende quando algo muda (espaço nas
  // pontas do nome não conta, porque não chega ao banco).
  const unchanged =
    editing &&
    name.trim() === category.name &&
    icon === category.icon &&
    iconGroup === category.iconGroup &&
    departmentId === category.departmentId;

  const deadlineNumber = Number(deadline);
  const valid =
    name.trim().length >= NAME_MIN &&
    departmentId !== '' &&
    deadline !== '' &&
    Number.isInteger(deadlineNumber) &&
    deadlineNumber >= 1 &&
    deadlineNumber <= DEADLINE_DAYS_MAX;

  const save = useMutation({
    mutationFn: () => {
      const full: CategoryCreateBody = {
        name: name.trim(),
        icon,
        iconGroup,
        departmentId,
        defaultDeadlineDays: deadlineNumber,
        active: true,
      };
      if (!category) return session.withAuth(() => api.panelCreateCategory(tenantId, full));
      // Na edição só vai o que mudou; `active` fica com a chave da tabela.
      const changes: CategoryUpdateBody = {};
      if (full.name !== category.name) changes.name = full.name;
      if (full.icon !== category.icon) changes.icon = full.icon;
      if (full.iconGroup !== category.iconGroup) changes.iconGroup = full.iconGroup;
      if (full.departmentId !== category.departmentId) changes.departmentId = full.departmentId;
      if (full.defaultDeadlineDays !== category.defaultDeadlineDays) {
        changes.defaultDeadlineDays = full.defaultDeadlineDays;
      }
      return session.withAuth(() => api.panelUpdateCategory(tenantId, category.id, changes));
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: categoriesKey(tenantId) }),
        queryClient.invalidateQueries({ queryKey: departmentsKey(tenantId) }),
      ]);
      toast.show(editing ? 'Categoria salva.' : 'Categoria criada.');
      onDirtyChange?.(false); // Salvo: fechar não descarta nada.
      onClose();
    },
    onError: (error) => {
      const code = errorCode(error);
      if (code === 'category_name_taken') {
        setNameError('Já existe uma categoria com este nome.');
      } else if (code === 'department_not_found') {
        setGeneralError(DEPARTMENT_UNAVAILABLE_MESSAGE);
        void queryClient.invalidateQueries({ queryKey: departmentsKey(tenantId) });
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  const title = editing ? `Editar: ${category.name}` : 'Nova categoria';
  const titleId = `${ids}-title`;

  return (
    <aside className={styles.editor} aria-labelledby={titleId}>
      <header className={styles.editorHeader}>
        <h2 id={titleId} className={styles.editorTitle}>
          {title}
        </h2>
        <button type="button" className={styles.close} aria-label="Fechar" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div className={styles.editorBody}>
        <div className={fields.field}>
          <div className={fields.labelRow}>
            <label htmlFor={`${ids}-name`} className={fields.label}>
              Nome no app
            </label>
            <span className={fields.hint}>obrigatório</span>
          </div>
          <input
            id={`${ids}-name`}
            className={fields.input}
            value={name}
            maxLength={CATEGORY_NAME_MAX}
            aria-invalid={nameError !== null}
            aria-describedby={nameError ? `${ids}-name-error` : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(null);
            }}
          />
          {nameError ? (
            <p id={`${ids}-name-error`} className={fields.error}>
              {nameError}
            </p>
          ) : null}
        </div>

        <div className={fields.field}>
          <label htmlFor={`${ids}-icon`} className={fields.label}>
            Ícone
          </label>
          <div className={styles.iconRow}>
            <CategorySquare icon={icon} iconGroup={iconGroup} size={36} />
            <select
              id={`${ids}-icon`}
              className={fields.select}
              value={icon}
              onChange={(event) => setIcon(event.target.value)}
            >
              {CATEGORY_ICON_OPTIONS.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className={fields.field}>
          <label htmlFor={`${ids}-group`} className={fields.label}>
            Cor do ícone
          </label>
          <select
            id={`${ids}-group`}
            className={fields.select}
            value={iconGroup}
            onChange={(event) => setIconGroup(event.target.value as IconGroup)}
          >
            {ICON_GROUPS.map((group) => (
              <option key={group} value={group}>
                {ICON_GROUP_LABELS[group]}
              </option>
            ))}
          </select>
        </div>

        <div className={fields.field}>
          <div className={fields.labelRow}>
            <label htmlFor={`${ids}-department`} className={fields.label}>
              Secretaria responsável
            </label>
            <span className={fields.hint}>obrigatório</span>
          </div>
          <select
            id={`${ids}-department`}
            className={fields.select}
            value={departmentId}
            onChange={(event) => setDepartmentId(event.target.value)}
          >
            <option value="">Selecione</option>
            {selectableDepartments(
              departments.data?.items,
              category ? [category.departmentId] : [],
            ).map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </select>
        </div>

        {/* Texto, não campo: o raio muda só no backoffice. Rótulo e valor são lidos em sequência. */}
        <div className={fields.field}>
          <span className={fields.label}>Raio para juntar relatos</span>
          <p className={fields.readonly}>{radius} metros</p>
          <p className={fields.help}>
            Relatos desta categoria a até {radius} m são sugeridos como a mesma ocorrência. Quem
            define o raio é a equipe Alô Cidadão.
          </p>
        </div>

        {category ? (
          <div className={fields.field}>
            <h3 id={`${ids}-questions`} className={`${fields.label} ${styles.questionsTitle}`}>
              Perguntas na abertura
            </h3>
            {category.questions.length === 0 ? (
              <p className={fields.help}>Nenhuma pergunta nesta categoria.</p>
            ) : (
              <ol aria-labelledby={`${ids}-questions`} className={styles.questions}>
                {category.questions.map((question) => (
                  <li key={question.id}>
                    {question.text}
                    {question.risk ? (
                      <span className={styles.riskNote}> · Sim indica risco</span>
                    ) : null}
                  </li>
                ))}
              </ol>
            )}
            <p className={fields.help}>
              O cidadão responde Sim ou Não. Para mudar as perguntas, fale com o suporte do Alô
              Cidadão: <SupportLinks />.
            </p>
          </div>
        ) : null}
      </div>
      <footer className={styles.editorFooter}>
        {generalError ? (
          <p className={`${fields.error} ${fields.footerError}`} role="alert">
            {generalError}
          </p>
        ) : null}
        <Button variant="secondary" size="sm" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          size="sm"
          disabled={!valid || unchanged || save.isPending}
          onClick={() => save.mutate()}
        >
          Salvar
        </Button>
      </footer>
    </aside>
  );
}

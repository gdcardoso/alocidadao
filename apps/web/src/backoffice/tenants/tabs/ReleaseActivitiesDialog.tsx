import {
  catalogNameKey,
  TENANT_ACTIVITY_BATCH_MAX,
  ZONES,
  type AvailableActivity,
  type TenantActivitiesResponse,
  type Zone,
} from '@alocidadao/shared';
import { useDeferredValue, useId, useState } from 'react';
import { Link } from 'react-router';
import { FilterSelect } from '../../../map/MapFilters';
import { Button } from '../../../ui/Button';
import { CategorySquare } from '../../../ui/CategorySquare';
import { Dialog, DialogCancelButton } from '../../../ui/Dialog';
import effectStyles from '../../../ui/Effect.module.css';
import fields from '../../../ui/Field.module.css';
import { useToast } from '../../../ui/Toast';
import { ZONE_SHORT } from '../../activities/activity-labels';
import { ZoneBadges } from '../../activities/ActivitiesListTab';
import { tabSearch } from '../tenant-tabs';
import styles from './ReleaseActivitiesDialog.module.css';
import {
  canSelect,
  initialReleaseState,
  releaseIssues,
  releaseItems,
  rowValues,
  setRowValue,
  toggleAll,
  toggleSelected,
  withSame,
  type ReleaseValues,
} from './release-state';
import { tenantActivityErrorMessage, useReleaseActivities } from './tenant-activities';

const ALL = '';

export interface ReleaseActivitiesDialogProps {
  tenantId: string;
  data: TenantActivitiesResponse;
  onClose: () => void;
}

const BLOCKED_TEXT = 'Nenhuma secretaria ligada nesta prefeitura';

/**
 * "Liberar atividades" (RF-22, RF-23): primeiro marcar as não liberadas, com busca e filtros;
 * depois, num passo só, a secretaria, o prazo e o workflow, iguais para todas ou linha a linha.
 */
export function ReleaseActivitiesDialog({ tenantId, data, onClose }: ReleaseActivitiesDialogProps) {
  const id = useId();
  const toast = useToast();
  const release = useReleaseActivities(tenantId);
  const [step, setStep] = useState<'choose' | 'values'>('choose');
  const [state, setState] = useState(() => initialReleaseState(data.departments));
  const [search, setSearch] = useState('');
  const [zone, setZone] = useState<Zone | typeof ALL>(ALL);
  const [groupId, setGroupId] = useState(ALL);
  const [error, setError] = useState<string | null>(null);
  const key = catalogNameKey(useDeferredValue(search));

  const groups = [
    ...new Map(
      data.available.flatMap((item) =>
        item.groupId ? [[item.groupId, item.groupName ?? '']] : [],
      ),
    ),
  ].toSorted((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  const visible = data.available.filter(
    (item) =>
      (zone === ALL || item.zones.includes(zone)) &&
      (groupId === ALL || item.groupId === groupId) &&
      (key === '' || catalogNameKey(item.name).includes(key)),
  );
  const selectable = visible.filter((item) => item.blockedReason === null);
  const allVisibleMarked =
    selectable.length > 0 && selectable.every((item) => state.selected.includes(item.activityId));
  const chosen = state.selected
    .map((activityId) => data.available.find((item) => item.activityId === activityId))
    .filter((item): item is AvailableActivity => item !== undefined);
  const issues = releaseIssues(state);
  const blocked = data.available.some((item) => item.blockedReason !== null);
  const count = state.selected.length;

  function submit() {
    setError(null);
    release.mutate(
      { items: releaseItems(state) },
      {
        onSuccess: () => {
          toast.show(
            count === 1 ? `${chosen[0]?.name} liberada.` : `${count} atividades liberadas.`,
          );
          onClose();
        },
        onError: (failure) => setError(tenantActivityErrorMessage(failure, data)),
      },
    );
  }

  const nothingLeft = data.available.length === 0;
  const footer = nothingLeft ? (
    <Button variant="secondary" size="sm" onClick={onClose}>
      Fechar
    </Button>
  ) : step === 'choose' ? (
    <>
      <p className={effectStyles.effect} aria-live="polite">
        {count === 0
          ? 'Marque as atividades que esta prefeitura vai oferecer no app.'
          : `${count === 1 ? '1 marcada' : `${count} marcadas`}${count >= TENANT_ACTIVITY_BATCH_MAX ? ` (máximo de ${TENANT_ACTIVITY_BATCH_MAX} por vez)` : ''}.`}
      </p>
      <DialogCancelButton />
      <Button size="sm" disabled={count === 0} onClick={() => setStep('values')}>
        Continuar
      </Button>
    </>
  ) : (
    <>
      {error ? (
        <p className={`${fields.error} ${fields.footerError}`} role="alert">
          {error}
        </p>
      ) : (
        <p id={`${id}-effect`} className={effectStyles.effect} aria-live="polite">
          {issues.length > 0
            ? issues.join(' ')
            : 'As atividades aparecem no app desta prefeitura logo depois de liberadas.'}
        </p>
      )}
      <Button
        variant="secondary"
        size="sm"
        disabled={release.isPending}
        onClick={() => setStep('choose')}
      >
        Voltar
      </Button>
      <Button
        size="sm"
        disabled={issues.length > 0 || release.isPending}
        aria-describedby={error ? undefined : `${id}-effect`}
        onClick={submit}
      >
        {count === 1 ? 'Liberar' : `Liberar ${count}`}
      </Button>
    </>
  );

  return (
    <Dialog
      title={step === 'choose' ? 'Liberar atividades' : 'Secretaria, prazo e workflow'}
      subtitle={
        nothingLeft
          ? undefined
          : step === 'choose'
            ? 'Só aparecem as atividades do catálogo que esta prefeitura ainda não tem.'
            : `${count === 1 ? 'A atividade marcada' : `As ${count} atividades marcadas`}, nesta prefeitura.`
      }
      onClose={onClose}
      dirty={count > 0}
      discard={{ question: 'Descartar o que você marcou?', keep: 'Continuar' }}
      footer={footer}
    >
      {nothingLeft ? (
        <p className={styles.empty}>
          Todas as atividades do catálogo já estão liberadas para esta prefeitura. Uma atividade
          nova aparece aqui depois de criada em Atividades.
        </p>
      ) : step === 'choose' ? (
        <div className={styles.body}>
          {blocked ? (
            <div className={styles.blocked} role="note">
              <p>
                Sem nenhuma secretaria ligada, nenhuma atividade pode ser liberada: a secretaria é
                quem recebe as solicitações.
              </p>
              <Link to={tabSearch('stations')} onClick={onClose}>
                Ligar secretarias
              </Link>
            </div>
          ) : null}
          <div className={styles.filters}>
            <input
              type="search"
              aria-label="Buscar atividade"
              placeholder="Buscar atividade"
              className={fields.input}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <FilterSelect
              name="Zona"
              valueLabel={zone === ALL ? 'todas' : ZONE_SHORT[zone]}
              value={zone}
              options={[
                { value: ALL, label: 'todas' },
                ...ZONES.map((value) => ({ value, label: ZONE_SHORT[value] })),
              ]}
              onChange={(value) => setZone(value as Zone | typeof ALL)}
            />
            <FilterSelect
              name="Categoria"
              valueLabel={groups.find(([value]) => value === groupId)?.[1] ?? 'todas'}
              value={groupId}
              options={[
                { value: ALL, label: 'todas' },
                ...groups.map(([value, label]) => ({ value, label })),
              ]}
              onChange={setGroupId}
            />
          </div>
          {visible.length === 0 ? (
            <p className={styles.empty}>Nenhuma atividade com estes filtros.</p>
          ) : (
            <>
              <label className={styles.allRow}>
                <input
                  type="checkbox"
                  checked={allVisibleMarked}
                  disabled={selectable.length === 0}
                  onChange={(event) => setState((s) => toggleAll(s, visible, event.target.checked))}
                />
                Marcar todas as {selectable.length} da lista
              </label>
              <ul className={styles.list} aria-label="Atividades não liberadas">
                {visible.map((item) => {
                  const checked = state.selected.includes(item.activityId);
                  const disabled = !canSelect(state, item);
                  return (
                    <li key={item.activityId}>
                      <label
                        className={`${styles.row} ${item.blockedReason ? styles.rowBlocked : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          aria-describedby={
                            item.blockedReason ? `${id}-blocked-${item.activityId}` : undefined
                          }
                          onChange={(event) =>
                            setState((s) => toggleSelected(s, item, event.target.checked))
                          }
                        />
                        <CategorySquare icon={item.icon} iconGroup={item.iconGroup} size={32} />
                        <span className={styles.rowText}>
                          <span className={styles.rowName}>{item.name}</span>
                          <span className={styles.rowMeta}>
                            {item.groupName ?? 'Sem categoria'}
                            {item.mode === 'link_only' ? ' · só link' : ''}
                          </span>
                          {item.blockedReason ? (
                            <span
                              id={`${id}-blocked-${item.activityId}`}
                              className={styles.rowReason}
                            >
                              {BLOCKED_TEXT}
                            </span>
                          ) : null}
                        </span>
                        <ZoneBadges zones={item.zones} />
                      </label>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      ) : (
        <div className={styles.body}>
          <label className={styles.allRow}>
            <input
              type="checkbox"
              checked={state.same}
              onChange={(event) => setState((s) => withSame(s, event.target.checked))}
            />
            Mesma secretaria, prazo e workflow para todas
          </label>
          {state.same ? (
            <ValuesFields
              idPrefix={`${id}-shared`}
              values={state.shared}
              data={data}
              onChange={(patch) => setState((s) => setRowValue(s, null, patch))}
            />
          ) : (
            <ul className={styles.list} aria-label="Atividades marcadas">
              {chosen.map((item) => (
                <li key={item.activityId} className={styles.valuesRow}>
                  <span className={styles.rowName}>
                    <CategorySquare icon={item.icon} iconGroup={item.iconGroup} size={32} />
                    {item.name}
                  </span>
                  <ValuesFields
                    idPrefix={`${id}-${item.activityId}`}
                    values={rowValues(state, item.activityId)}
                    data={data}
                    labelSuffix={` de ${item.name}`}
                    compact
                    onChange={(patch) => setState((s) => setRowValue(s, item.activityId, patch))}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Dialog>
  );
}

interface ValuesFieldsProps {
  idPrefix: string;
  values: ReleaseValues;
  data: TenantActivitiesResponse;
  onChange: (patch: Partial<ReleaseValues>) => void;
  /** Linha a linha: o rótulo acessível diz de qual atividade é ("Secretaria de Poda"). */
  labelSuffix?: string;
  compact?: boolean;
}

function ValuesFields({
  idPrefix,
  values,
  data,
  onChange,
  labelSuffix = '',
  compact,
}: ValuesFieldsProps) {
  const defaultName = data.workflows.find((workflow) => workflow.isDefault)?.name;
  const label = (text: string) =>
    compact ? <span className={styles.srOnly}>{text + labelSuffix}</span> : text;
  return (
    <div className={compact ? styles.valuesCompact : styles.values}>
      <div className={fields.field}>
        <label htmlFor={`${idPrefix}-dept`} className={compact ? undefined : fields.label}>
          {label('Secretaria')}
        </label>
        <select
          id={`${idPrefix}-dept`}
          className={fields.select}
          value={values.departmentId}
          onChange={(event) => onChange({ departmentId: event.target.value })}
        >
          <option value="">Escolha a secretaria</option>
          {data.departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </div>
      <div className={fields.field}>
        <label htmlFor={`${idPrefix}-deadline`} className={compact ? undefined : fields.label}>
          {label('Prazo (dias)')}
        </label>
        <span className={styles.deadline}>
          <input
            id={`${idPrefix}-deadline`}
            className={fields.input}
            inputMode="numeric"
            value={values.deadline}
            onChange={(event) => onChange({ deadline: event.target.value })}
          />
          <span className={styles.unit} aria-hidden="true">
            dias
          </span>
        </span>
      </div>
      <div className={fields.field}>
        <label htmlFor={`${idPrefix}-wf`} className={compact ? undefined : fields.label}>
          {label('Workflow')}
        </label>
        <select
          id={`${idPrefix}-wf`}
          className={fields.select}
          value={values.workflowId}
          onChange={(event) => onChange({ workflowId: event.target.value })}
        >
          <option value="">Padrão{defaultName ? ` (${defaultName})` : ''}</option>
          {data.workflows
            .filter((workflow) => !workflow.isDefault)
            .map((workflow) => (
              <option key={workflow.id} value={workflow.id}>
                {workflow.name}
              </option>
            ))}
        </select>
      </div>
    </div>
  );
}

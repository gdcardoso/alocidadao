import { ApiError } from '@alocidadao/api-client';
import { DEPARTMENT_NAME_MAX, NAME_MIN, STATION_DESCRIPTION_MAX } from '@alocidadao/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../../api';
import { errorCode } from '../../../occurrence/use-occurrence-actions';
import { useSession } from '../../../session/SessionProvider';
import { apiErrorField, generalErrorMessage } from '../../../teams/team-errors';
import { Button } from '../../../ui/Button';
import { Dialog, DialogCancelButton } from '../../../ui/Dialog';
import effectStyles from '../../../ui/Effect.module.css';
import fields from '../../../ui/Field.module.css';
import { MissingNote } from '../../../ui/MissingNote';
import { useToast } from '../../../ui/Toast';
import {
  DEPARTMENT_CATALOG_KEY,
  useDepartmentCatalog,
} from '../../department-catalog/catalog-queries';
import { CatalogPicker } from '../../department-catalog/CatalogPicker';
import styles from './AddStationsDialog.module.css';

export interface AddStationsDialogProps {
  tenantId: string;
  /** Entradas do catálogo já ligadas (ativas) nesta prefeitura: ficam fora da lista. */
  linkedCatalogIds: ReadonlySet<string>;
  onClose: () => void;
}

/** O nome já existe no catálogo: o que a recusa devolve para oferecer ligar a existente. */
interface TakenEntry {
  id: string;
  name: string;
  active: boolean;
}

/** Campo booleano do corpo de um `ApiError` (ex.: `catalogActive`). */
function boolField(error: unknown, key: string): boolean | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const value = (error.body as Record<string, unknown> | null)?.[key];
  return typeof value === 'boolean' ? value : undefined;
}

/** "a secretaria marcada fica" ou "as 3 secretarias marcadas ficam". */
function linkEffect(count: number): string {
  if (count === 0) return 'Nada muda até você marcar uma secretaria.';
  if (count === 1) {
    return 'A secretaria marcada fica disponível para a prefeitura nas atividades, equipes, gestores e workflows.';
  }
  return `As ${count} secretarias marcadas ficam disponíveis para a prefeitura nas atividades, equipes, gestores e workflows.`;
}

/**
 * "Adicionar secretarias" da aba da prefeitura: marca várias do catálogo (só as ainda não ligadas)
 * ou, quando a busca não acha, cria uma nova, que entra no catálogo e já fica ligada. Se o nome já
 * existe no catálogo, oferece ligar a existente em vez de criar outra.
 */
export function AddStationsDialog({ tenantId, linkedCatalogIds, onClose }: AddStationsDialogProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const id = useId();
  const catalog = useDepartmentCatalog();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [taken, setTaken] = useState<TakenEntry | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const catalogLoaded = catalog.data !== undefined;

  // Trocar entre a lista e "criar nova" (ou o catálogo terminar de carregar) tira de cena o que
  // tinha o foco: ele vai para o primeiro campo do que aparece (a busca ou o nome).
  const view = creating ? 'create' : catalogLoaded ? 'list' : 'loading';
  useEffect(() => {
    if (view === 'loading') return;
    bodyRef.current?.querySelector<HTMLElement>('input:not([type="checkbox"])')?.focus();
  }, [view]);

  const link = useMutation({
    mutationFn: (body: { catalogIds: string[] } | { name: string; description: string | null }) =>
      session.withAuth(() => api.backofficeCreateStation(tenantId, body)),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['backoffice', 'stations', tenantId] }),
        queryClient.invalidateQueries({ queryKey: DEPARTMENT_CATALOG_KEY }),
      ]);
      const names = result.items.map((item) => item.name);
      toast.show(
        names.length === 1
          ? `${names[0]} ligada à prefeitura.`
          : `${names.length} secretarias ligadas à prefeitura.`,
      );
      onClose();
    },
    onError: (error, body) => {
      const code = errorCode(error);
      if (code === 'catalog_name_taken' && 'name' in body) {
        const catalogId = apiErrorField(error, 'catalogId');
        const existing = catalog.data?.items.find((entry) => entry.id === catalogId);
        if (catalogId) {
          setTaken({
            id: catalogId,
            name: existing?.name ?? body.name,
            active: boolField(error, 'catalogActive') ?? existing?.active ?? true,
          });
          return;
        }
        setNameError('Já existe uma secretaria com este nome no catálogo.');
      } else if (code === 'reserved_name') {
        setNameError('“Prefeitura” é o nome da secretaria central, que esta prefeitura já tem.');
      } else if (code === 'department_name_taken') {
        setNameError('Esta prefeitura já tem uma secretaria com este nome.');
      } else if (code === 'already_linked') {
        setGeneralError('Esta secretaria já está ligada nesta prefeitura.');
        void queryClient.invalidateQueries({ queryKey: ['backoffice', 'stations', tenantId] });
      } else if (code === 'catalog_entry_inactive' || code === 'catalog_entry_not_found') {
        setGeneralError(
          'Uma das secretarias marcadas foi desativada ou saiu do catálogo. A lista foi atualizada; marque de novo.',
        );
        setSelected(new Set());
        void catalog.refetch();
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  const trimmedName = name.trim();
  const written = creating && (trimmedName !== '' || description.trim() !== '');
  const dirty = selected.size > 0 || written;

  function startCreating(query: string) {
    setCreating(true);
    setName(query);
    setGeneralError(null);
  }

  function linkTaken() {
    if (!taken) return;
    link.mutate({ catalogIds: [taken.id] });
  }

  const takenLinked = taken !== null && linkedCatalogIds.has(taken.id);
  const nameMissing = trimmedName.length < NAME_MIN;
  // Nome curto fica em cinza enquanto se digita; âmbar só depois de sair do campo (A123).
  const [leftName, setLeftName] = useState(false);
  const nothingMarked = selected.size === 0 && catalogLoaded && !catalog.isError;
  /** Só aponta para o que está na tela: o que falta, senão o efeito do rodapé. */
  function describedBy(missing: boolean): string | undefined {
    if (missing) return `${id}-missing`;
    return generalError ? undefined : `${id}-effect`;
  }

  let footerAction;
  if (creating) {
    footerAction = (
      <Button
        size="sm"
        disabled={nameMissing || taken !== null || link.isPending}
        aria-describedby={describedBy(nameMissing)}
        onClick={() => link.mutate({ name: trimmedName, description: description.trim() || null })}
      >
        Criar e ligar
      </Button>
    );
  } else {
    footerAction = (
      <Button
        size="sm"
        disabled={selected.size === 0 || link.isPending}
        aria-describedby={describedBy(nothingMarked)}
        onClick={() => link.mutate({ catalogIds: [...selected] })}
      >
        {selected.size > 1 ? `Adicionar ${selected.size}` : 'Adicionar'}
      </Button>
    );
  }

  return (
    <Dialog
      title={creating ? 'Criar secretaria nova' : 'Adicionar secretarias'}
      subtitle={
        creating
          ? 'A secretaria nova entra no catálogo geral, para qualquer prefeitura, e já fica ligada nesta.'
          : 'Marque as secretarias do catálogo que esta prefeitura vai usar.'
      }
      onClose={onClose}
      dirty={dirty}
      discard={
        written ? undefined : { question: 'Descartar o que você marcou?', keep: 'Continuar' }
      }
      footer={
        <>
          {generalError ? (
            <p className={`${fields.error} ${fields.footerError}`} role="alert">
              {generalError}
            </p>
          ) : (
            <p id={`${id}-effect`} className={effectStyles.effect} aria-live="polite">
              {creating
                ? 'A secretaria fica disponível para esta prefeitura logo depois de criada.'
                : linkEffect(selected.size)}
            </p>
          )}
          <DialogCancelButton disabled={link.isPending} />
          {footerAction}
        </>
      }
    >
      <div ref={bodyRef} className={styles.body}>
        {creating ? (
          <>
            <div className={fields.field}>
              <div className={fields.labelRow}>
                <label htmlFor={`${id}-name`} className={fields.label}>
                  Nome da secretaria
                </label>
                <span className={fields.hint}>obrigatório</span>
              </div>
              <input
                id={`${id}-name`}
                className={fields.input}
                value={name}
                maxLength={DEPARTMENT_NAME_MAX}
                aria-invalid={nameError !== null || taken !== null}
                aria-describedby={[
                  `${id}-name-help`,
                  nameError ? `${id}-name-error` : null,
                  taken ? `${id}-taken` : null,
                ]
                  .filter(Boolean)
                  .join(' ')}
                onChange={(event) => {
                  setName(event.target.value);
                  setNameError(null);
                  setTaken(null);
                  setGeneralError(null);
                }}
                onBlur={(event) => event.target.value.trim() && setLeftName(true)}
              />
              <p id={`${id}-name-help`} className={fields.help}>
                Só o nome da área, sem “Secretaria de”: o painel mostra “Secretaria: Obras”.
              </p>
              {nameError ? (
                <p id={`${id}-name-error`} className={fields.error}>
                  {nameError}
                </p>
              ) : null}
              {nameMissing ? (
                <MissingNote
                  id={`${id}-missing`}
                  text={
                    trimmedName === ''
                      ? 'Escreva o nome da secretaria.'
                      : `Escreva pelo menos ${NAME_MIN} letras.`
                  }
                  quiet={trimmedName === '' || !leftName}
                />
              ) : null}
              {taken ? (
                <div id={`${id}-taken`} className={styles.taken} role="alert">
                  <p>
                    {takenLinked
                      ? `“${taken.name}” já existe no catálogo e já está ligada nesta prefeitura.`
                      : taken.active
                        ? `“${taken.name}” já existe no catálogo. Ligue a existente em vez de criar outra.`
                        : `“${taken.name}” já existe no catálogo, mas está desativada. Reative-a na página Secretarias do menu para poder ligá-la.`}
                  </p>
                  {!takenLinked && taken.active ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={link.isPending}
                      onClick={linkTaken}
                    >
                      Ligar “{taken.name}”
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className={fields.field}>
              <div className={fields.labelRow}>
                <label htmlFor={`${id}-desc`} className={fields.label}>
                  Descrição
                </label>
                <span className={fields.hint}>opcional</span>
              </div>
              <p id={`${id}-desc-help`} className={fields.help}>
                Vale como descrição geral no catálogo e como a desta prefeitura. Depois, cada uma
                muda em separado.
              </p>
              <textarea
                id={`${id}-desc`}
                aria-describedby={`${id}-desc-help`}
                className={fields.textarea}
                rows={3}
                maxLength={STATION_DESCRIPTION_MAX}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
            <div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setCreating(false);
                  setTaken(null);
                  setNameError(null);
                }}
              >
                Voltar para a lista
              </Button>
            </div>
          </>
        ) : catalog.isError ? (
          <div role="alert" className={styles.loadError}>
            <span>Não foi possível carregar o catálogo de secretarias.</span>
            <Button variant="secondary" size="sm" onClick={() => void catalog.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : catalog.data ? (
          <>
            <CatalogPicker
              label="Secretarias do catálogo"
              entries={catalog.data.items}
              selected={selected}
              hidden={linkedCatalogIds}
              onChange={(next) => {
                setSelected(next);
                setGeneralError(null);
              }}
              renderNoMatch={(query) => (
                <div>
                  <Button variant="secondary" size="sm" onClick={() => startCreating(query)}>
                    Criar secretaria nova “{query}”
                  </Button>
                </div>
              )}
            />
            {nothingMarked ? (
              <MissingNote id={`${id}-missing`} text="Marque ao menos uma secretaria." quiet />
            ) : null}
            <p className={fields.help}>
              Não achou?{' '}
              <button type="button" className={styles.linkButton} onClick={() => startCreating('')}>
                Criar secretaria nova
              </button>
            </p>
          </>
        ) : (
          <p className={fields.help}>Carregando o catálogo…</p>
        )}
      </div>
    </Dialog>
  );
}

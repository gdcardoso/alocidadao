import {
  BASE_ADDRESS_MAX,
  NAME_MIN,
  TEAM_NAME_MAX,
  type GeoPoint,
  type TeamSummary,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import { selectableDepartments } from '../categories/selectable-departments';
import { departmentsKey } from '../managers/managers-keys';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import { MissingNote } from '../ui/MissingNote';
import { useToast } from '../ui/Toast';
import { ActiveWorkItems, ActiveWorkRefusal } from './ActiveWorkRefusal';
import { BasePicker } from './BasePicker';
import { teamsKey } from './team-keys';
import { useTeamActiveWork } from './use-team-active-work';
import { errorCode } from '../occurrence/use-occurrence-actions';
import {
  activeWorkFromError,
  generalErrorMessage,
  inactiveTeamIdFromError,
  TEAM_INACTIVE_MESSAGE,
  TEAM_NAME_TAKEN_INACTIVE_MESSAGE,
  TEAM_NAME_TAKEN_MESSAGE,
  teamRef,
  type TeamActiveWork,
} from './team-errors';
import styles from './Teams.module.css';

export interface TeamDialogProps {
  /** Sem `team`, cria; com `team`, edita (e pode mudar a secretaria, se a equipe estiver ativa). */
  team?: TeamSummary;
  onClose: () => void;
  onSaved: (team: TeamSummary) => void;
}

/**
 * Nova equipe e Editar equipe (diálogo de 560). Na edição, trocar a secretaria passa por uma
 * confirmação que diz o efeito: agentes vão junto, o alcance dos gestores segue a secretaria (#23).
 */
export function TeamDialog({ team, onClose, onSaved }: TeamDialogProps) {
  const { tenantId, context } = usePanel();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const ids = useId();
  const editing = team !== undefined;
  const [name, setName] = useState(team?.name ?? '');
  const [departmentId, setDepartmentId] = useState(team?.departmentId ?? '');
  const [address, setAddress] = useState(team?.baseAddress ?? '');
  const [point, setPoint] = useState<GeoPoint | null>(team?.baseLocation ?? null);
  // "Localizar no mapa" (A214): o endereço vira ponto, e o gestor confere no mapa.
  const [geo, setGeo] = useState<
    | { kind: 'idle' }
    | { kind: 'loading' }
    | { kind: 'found'; label: string }
    | { kind: 'not_found' }
    | { kind: 'error' }
  >({ kind: 'idle' });
  // Ponto que veio da busca: se o endereço mudar e a nova busca falhar, ele sai do mapa em vez
  // de ficar marcado como se fosse do endereço novo (A250).
  const [geoPoint, setGeoPoint] = useState<GeoPoint | null>(null);
  const [droppedPoint, setDroppedPoint] = useState(false);
  const locate = async () => {
    setGeo({ kind: 'loading' });
    setDroppedPoint(false);
    const dropStalePoint = () => {
      if (geoPoint && point === geoPoint) {
        setPoint(null);
        setDroppedPoint(true);
      }
      setGeoPoint(null);
    };
    try {
      const { result } = await session.withAuth(() => api.panelGeocode(tenantId, address.trim()));
      if (!result) {
        dropStalePoint();
        setGeo({ kind: 'not_found' });
        return;
      }
      const found = { lat: result.lat, lng: result.lng };
      setPoint(found);
      setGeoPoint(found);
      // "Avenida Anhanguera, Setor Santos Dumont, Goiânia": rua, bairro e cidade bastam para conferir.
      setGeo({ kind: 'found', label: result.label.split(', ').slice(0, 3).join(', ') });
    } catch {
      dropStalePoint();
      setGeo({ kind: 'error' });
    }
  };
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [activeWork, setActiveWork] = useState<TeamActiveWork | null>(null);
  const [confirming, setConfirming] = useState(false);
  // As duas etapas usam o mesmo `Dialog` (ele guarda quem o abriu, para devolver o foco ao
  // fechar); a troca de etapa pede o foco no lugar certo.
  // Um objeto novo a cada pedido: pedir o mesmo alvo duas vezes ainda move o foco.
  const [focusRequest, setFocusRequest] = useState<{ to: 'confirm' | 'back' | 'refused' } | null>(
    null,
  );
  const summaryRef = useRef<HTMLUListElement>(null);
  const departmentRef = useRef<HTMLSelectElement>(null);
  const refusalRef = useRef<HTMLDivElement>(null);

  // Com atividade em andamento, a troca seria recusada: o campo fica só leitura, com a lista (A49).
  const { blocked, checking } = useTeamActiveWork(team);
  // Equipe desativada não muda de secretaria (só ao reativar): o campo fica só leitura.
  const canMove = (!editing || team.active) && !blocked;
  const departments = useQuery({
    queryKey: departmentsKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelDepartments(tenantId)),
    enabled: canMove,
    staleTime: 60_000,
  });
  const options = selectableDepartments(departments.data?.items, team ? [team.departmentId] : []);
  const moving = editing && departmentId !== team.departmentId;
  const targetName = options.find((option) => option.id === departmentId)?.name ?? '';

  const save = useMutation({
    mutationFn: () => {
      const base = {
        name: name.trim(),
        baseAddress: address.trim() === '' ? null : address.trim(),
        baseLocation: point,
      };
      return session.withAuth(() =>
        team
          ? api.panelUpdateTeam(tenantId, team.id, moving ? { ...base, departmentId } : base)
          : api.panelCreateTeam(tenantId, { ...base, departmentId }),
      );
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: teamsKey(tenantId) });
      if (moving) {
        // As contagens de equipes por secretaria mudaram.
        void queryClient.invalidateQueries({ queryKey: departmentsKey(tenantId) });
      }
      toast.show(
        moving
          ? `Equipe movida para ${saved.departmentName}.`
          : editing
            ? 'Equipe salva.'
            : 'Equipe criada.',
      );
      onSaved(saved);
    },
    onError: (error) => {
      setFocusRequest({ to: 'back' });
      setConfirming(false);
      const code = errorCode(error);
      const work = activeWorkFromError(error);
      if (work) {
        setFocusRequest({ to: 'refused' });
        setActiveWork(work);
      } else if (code === 'team_name_taken') {
        setNameError(
          inactiveTeamIdFromError(error)
            ? TEAM_NAME_TAKEN_INACTIVE_MESSAGE
            : TEAM_NAME_TAKEN_MESSAGE,
        );
      } else if (code === 'team_inactive' || code === 'team_not_found') {
        // A lista está velha (outra pessoa desativou ou a equipe saiu do alcance).
        setGeneralError(
          code === 'team_inactive' ? TEAM_INACTIVE_MESSAGE : generalErrorMessage(error),
        );
        void queryClient.invalidateQueries({ queryKey: teamsKey(tenantId) });
      } else if (code === 'department_not_eligible') {
        setGeneralError('Esta secretaria não está mais disponível para você. Escolha outra.');
        void queryClient.invalidateQueries({ queryKey: departmentsKey(tenantId) });
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  useEffect(() => {
    const target =
      focusRequest?.to === 'confirm'
        ? summaryRef.current
        : focusRequest?.to === 'refused'
          ? refusalRef.current
          : focusRequest?.to === 'back'
            ? departmentRef.current
            : null;
    target?.focus();
  }, [focusRequest]);

  const nameValid = name.trim().length >= NAME_MIN;
  // Nome curto fica em cinza enquanto se digita; âmbar só depois de sair do campo (A123).
  const [leftName, setLeftName] = useState(false);
  const canSave = nameValid && departmentId !== '' && !save.isPending;
  // O que falta, sob o campo que resolve (o botão lê o mesmo aviso). Só vazio, em cinza.
  const missingId = useId();
  const missing: { at: 'name' | 'department'; text: string; quiet: boolean } | null =
    name.trim() === ''
      ? { at: 'name', text: 'Escreva o nome da equipe.', quiet: true }
      : !nameValid
        ? { at: 'name', text: `Escreva pelo menos ${NAME_MIN} letras.`, quiet: !leftName }
        : departmentId === ''
          ? { at: 'department', text: 'Escolha a secretaria.', quiet: true }
          : null;
  const missingNote = (at: 'name' | 'department') =>
    missing?.at === at && !(at === 'name' && nameError) ? (
      <MissingNote id={missingId} text={missing.text} quiet={missing.quiet} />
    ) : null;
  const written = name !== (team?.name ?? '') || address !== (team?.baseAddress ?? '');
  // O ponto da base marcado no mapa também conta: sem isto, ele se perdia sem pergunta.
  const initialPoint = team?.baseLocation ?? null;
  const marked =
    departmentId !== (team?.departmentId ?? '') ||
    point?.lat !== initialPoint?.lat ||
    point?.lng !== initialPoint?.lng;
  const dirty = written || marked;

  function submit() {
    setGeneralError(null);
    setActiveWork(null);
    if (moving && !confirming) {
      setFocusRequest({ to: 'confirm' });
      setConfirming(true);
    } else save.mutate();
  }

  if (confirming && team) {
    return (
      <Dialog
        title={`Mudar a ${teamRef(team.name)} de secretaria?`}
        onClose={onClose}
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={save.isPending}
              onClick={() => {
                setFocusRequest({ to: 'back' });
                setConfirming(false);
              }}
            >
              Voltar
            </Button>
            <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>
              Mudar secretaria
            </Button>
          </>
        }
      >
        {/* Foco no resumo, não no botão: um Enter reflexo não confirma a troca. */}
        <ul ref={summaryRef} tabIndex={-1} className={styles.effects} aria-label="Efeitos da troca">
          <li>
            A equipe passa de <strong>{team.departmentName}</strong> para{' '}
            <strong>{targetName}</strong>.
          </li>
          <li>Os agentes vão junto, sem novo convite.</li>
          <li>
            Gestores só de {team.departmentName} deixam de ver esta equipe; gestores de {targetName}{' '}
            passam a ver.
          </li>
          <li>As atividades já encerradas continuam no histórico.</li>
        </ul>
      </Dialog>
    );
  }

  return (
    <Dialog
      title={editing ? 'Editar equipe' : 'Nova equipe'}
      onClose={onClose}
      dirty={dirty}
      // Editando, a mudança pode ser desmarcar ou trocar: "as mudanças" vale para todas.
      discard={
        editing
          ? { question: 'Descartar as mudanças?', keep: 'Continuar editando' }
          : written
            ? undefined
            : { question: 'Descartar o que você marcou?', keep: 'Continuar' }
      }
      footer={
        <>
          {generalError ? (
            <p className={`${styles.error} ${styles.footerError}`} role="alert">
              {generalError}
            </p>
          ) : null}
          <DialogCancelButton />
          <Button
            size="sm"
            disabled={!canSave}
            aria-describedby={missing ? missingId : undefined}
            onClick={submit}
          >
            {moving ? 'Continuar' : 'Salvar'}
          </Button>
        </>
      }
    >
      {activeWork ? <ActiveWorkRefusal ref={refusalRef} work={activeWork} action="mover" /> : null}

      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={`${ids}-name`} className={styles.label}>
            Nome
          </label>
          <span className={styles.hint}>obrigatório</span>
        </div>
        <input
          id={`${ids}-name`}
          className={styles.input}
          value={name}
          maxLength={TEAM_NAME_MAX}
          aria-invalid={nameError !== null}
          aria-describedby={
            nameError ? `${ids}-name-error` : missing?.at === 'name' ? missingId : undefined
          }
          onChange={(event) => {
            setName(event.target.value);
            setNameError(null);
          }}
          onBlur={(event) => event.target.value.trim() && setLeftName(true)}
        />
        {nameError ? (
          <p id={`${ids}-name-error`} className={styles.error}>
            {nameError}
          </p>
        ) : null}
        {missingNote('name')}
      </div>

      {canMove ? (
        <div className={styles.field}>
          <div className={styles.labelRow}>
            <label htmlFor={`${ids}-department`} className={styles.label}>
              Secretaria
            </label>
            <span className={styles.hint}>obrigatório</span>
          </div>
          <select
            id={`${ids}-department`}
            ref={departmentRef}
            className={styles.input}
            value={departmentId}
            disabled={checking}
            aria-describedby={
              editing
                ? `${ids}-department-hint`
                : missing?.at === 'department'
                  ? missingId
                  : undefined
            }
            onChange={(event) => {
              setDepartmentId(event.target.value);
              setActiveWork(null);
            }}
          >
            {editing ? null : <option value="">Selecione</option>}
            {options.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </select>
          {editing ? (
            <p id={`${ids}-department-hint`} className={styles.hint}>
              Ao mudar, os agentes vão junto. Só dá para mudar sem atividade em andamento.
            </p>
          ) : null}
          {missingNote('department')}
        </div>
      ) : blocked ? (
        <div className={styles.field}>
          <span className={styles.label}>Secretaria</span>
          <span className={styles.readonly}>{team?.departmentName}</span>
          <p className={styles.hint}>
            {blocked.count === 1
              ? 'Para mudar a secretaria, conclua ou reatribua antes a atividade em andamento desta equipe.'
              : `Para mudar a secretaria, conclua ou reatribua antes as ${blocked.count} atividades em andamento desta equipe.`}
          </p>
          <details className={styles.workDetails}>
            <summary>{blocked.count === 1 ? 'Ver a atividade' : 'Ver as atividades'}</summary>
            <ActiveWorkItems work={blocked} />
          </details>
        </div>
      ) : (
        <div className={styles.field}>
          <span className={styles.label}>Secretaria</span>
          <span className={styles.readonly}>{team?.departmentName}</span>
          <p className={styles.hint}>Equipe desativada: a secretaria muda ao reativar.</p>
        </div>
      )}

      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={`${ids}-address`} className={styles.label}>
            Endereço da base
          </label>
          <span className={styles.hint}>opcional</span>
        </div>
        <div className={styles.inputRow}>
          <input
            id={`${ids}-address`}
            className={styles.input}
            value={address}
            maxLength={BASE_ADDRESS_MAX}
            aria-describedby={`${ids}-address-hint`}
            onChange={(event) => {
              setAddress(event.target.value);
              if (geo.kind !== 'loading') setGeo({ kind: 'idle' });
            }}
          />
          <Button
            variant="secondary"
            size="md"
            icon={<MapPin size={16} aria-hidden="true" />}
            disabled={address.trim().length < 3 || geo.kind === 'loading'}
            // O motivo de estar desativado vem escrito na ajuda abaixo (A274).
            aria-describedby={`${ids}-address-hint`}
            onClick={() => void locate()}
          >
            {geo.kind === 'loading' ? 'Localizando…' : 'Localizar no mapa'}
          </Button>
        </div>
        <div aria-live="polite">
          {geo.kind === 'not_found' || geo.kind === 'error' ? (
            // Algo preenchido que não serve: âmbar, como as outras faltas (A272).
            <MissingNote
              id={`${ids}-address-hint`}
              text={`${
                geo.kind === 'not_found'
                  ? 'Não achamos este endereço no município.'
                  : 'Não foi possível localizar agora.'
              }${droppedPoint ? ' O ponto do endereço anterior saiu do mapa.' : ''} Marque o ponto clicando no mapa.`}
            />
          ) : (
            <p id={`${ids}-address-hint`} className={styles.hint}>
              {geo.kind === 'found'
                ? `Ponto marcado em: ${geo.label}. Confira no mapa e, se precisar, clique no lugar certo.`
                : geoPoint && point === geoPoint && geo.kind === 'idle'
                  ? 'O ponto no mapa é do endereço anterior: localize de novo ou clique no lugar certo.'
                  : address.trim().length < 3
                    ? 'Escreva o endereço para localizar no mapa, ou clique direto no mapa. A sugestão da equipe mais próxima usa o ponto.'
                    : !point
                      ? 'Use "Localizar no mapa" ou clique no mapa: a sugestão da equipe mais próxima usa o ponto.'
                      : 'Para a equipe se orientar. A sugestão da equipe mais próxima usa o ponto no mapa.'}
            </p>
          )}
        </div>
      </div>

      <BasePicker value={point} onChange={setPoint} bounds={context.tenant.bounds} />
    </Dialog>
  );
}

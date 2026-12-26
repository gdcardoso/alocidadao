import type { TeamSummary } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useId, useState } from 'react';
import { api } from '../api';
import { selectableDepartments } from '../categories/selectable-departments';
import { departmentsKey } from '../managers/managers-keys';
import { errorCode } from '../occurrence/use-occurrence-actions';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Dialog } from '../ui/Dialog';
import { useToast } from '../ui/Toast';
import { ActiveWorkRefusal } from './ActiveWorkRefusal';
import {
  activeWorkFromError,
  capitalize,
  generalErrorMessage,
  isDepartmentInactiveError,
  TEAM_ALREADY_ACTIVE_MESSAGE,
  TEAM_GONE_MESSAGE,
  teamRef,
  type TeamActiveWork,
} from './team-errors';
import { teamsKey } from './team-keys';
import { useTeamActiveWork } from './use-team-active-work';
import styles from './Teams.module.css';

/** Atribuição e contagens por secretaria mudam quando a equipe entra ou sai de uso. */
function useInvalidateTeams() {
  const { tenantId } = usePanel();
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: teamsKey(tenantId) });
    void queryClient.invalidateQueries({ queryKey: departmentsKey(tenantId) });
  };
}

/**
 * Leva o foco ao elemento quando ele aparece (a recusa, o erro ou a escolha da secretaria): o botão
 * focado fica desabilitado durante o envio e o foco cairia no corpo da página.
 */
function useFocusOnMount() {
  return useCallback((node: HTMLElement | null) => {
    node?.focus();
  }, []);
}

/**
 * Desativar equipe (#23): explica o efeito. Com atividade em andamento, abre já como recusa, com a
 * lista e só "Entendi"; se a atividade surgir depois de aberto, a recusa do servidor aparece no
 * próprio diálogo.
 */
export function DeactivateTeamDialog({
  team,
  onClose,
}: {
  team: TeamSummary;
  onClose: () => void;
}) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const toast = useToast();
  const invalidate = useInvalidateTeams();
  const [activeWork, setActiveWork] = useState<TeamActiveWork | null>(null);
  const [error, setError] = useState<string | null>(null);
  const focusOnMount = useFocusOnMount();
  const { blocked, checking } = useTeamActiveWork(team);

  const deactivate = useMutation({
    mutationFn: () => session.withAuth(() => api.panelDeactivateTeam(tenantId, team.id)),
    onSuccess: async () => {
      await invalidate();
      toast.show(`${capitalize(teamRef(team.name))} desativada.`);
      onClose();
    },
    onError: (failure) => {
      const work = activeWorkFromError(failure);
      if (work) {
        setActiveWork(work);
      } else if (errorCode(failure) === 'team_not_found') {
        setError(TEAM_GONE_MESSAGE);
        void invalidate();
      } else {
        setError(generalErrorMessage(failure));
      }
    },
  });

  if (blocked) {
    return (
      <Dialog
        title={`Não dá para desativar a ${teamRef(team.name)}`}
        onClose={onClose}
        footer={
          <Button size="sm" onClick={onClose}>
            Entendi
          </Button>
        }
      >
        <ActiveWorkRefusal ref={focusOnMount} work={blocked} action="desativar" />
      </Dialog>
    );
  }

  return (
    <ConfirmDialog
      title={`Desativar a ${teamRef(team.name)}?`}
      text="Ela sai das opções de atribuição e não recebe novas atividades. Os agentes e o histórico ficam, e dá para reativar depois."
      confirmLabel="Desativar equipe"
      tone="danger"
      pending={deactivate.isPending || checking}
      onConfirm={() => {
        setActiveWork(null);
        setError(null);
        deactivate.mutate();
      }}
      onClose={onClose}
    >
      {activeWork ? (
        <ActiveWorkRefusal ref={focusOnMount} work={activeWork} action="desativar" />
      ) : null}
      {error ? (
        <p ref={focusOnMount} tabIndex={-1} className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}

/**
 * Reativar equipe (#23). Se a secretaria dela foi desligada, pede uma secretaria ligada antes
 * (também quando a API avisa isso no meio do caminho, com `departmentInactive`).
 */
export function ReactivateTeamDialog({
  team,
  onClose,
}: {
  team: TeamSummary;
  onClose: () => void;
}) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const toast = useToast();
  const invalidate = useInvalidateTeams();
  const ids = useId();
  const departments = useQuery({
    queryKey: departmentsKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelDepartments(tenantId)),
    staleTime: 60_000,
  });
  const current = departments.data?.items.find((item) => item.id === team.departmentId);
  const [forceChoice, setForceChoice] = useState(false);
  // Secretaria desligada (ou fora da lista): escolher outra.
  const needsChoice = forceChoice || (departments.data !== undefined && !current?.active);
  // Depois do aviso da API, a secretaria atual sai da lista mesmo antes do refetch responder.
  const options = selectableDepartments(departments.data?.items).filter(
    (department) => !forceChoice || department.id !== team.departmentId,
  );
  const [departmentId, setDepartmentId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const focusOnMount = useFocusOnMount();

  const reactivate = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.panelReactivateTeam(tenantId, team.id, needsChoice ? { departmentId } : {}),
      ),
    onSuccess: async (saved) => {
      await invalidate();
      toast.show(
        saved.departmentId === team.departmentId
          ? `${capitalize(teamRef(team.name))} reativada.`
          : `${capitalize(teamRef(team.name))} reativada em ${saved.departmentName}.`,
      );
      onClose();
    },
    onError: (failure) => {
      if (isDepartmentInactiveError(failure)) {
        // O texto do diálogo passa a explicar a escolha; sem alerta repetindo a mesma frase.
        setForceChoice(true);
        setDepartmentId('');
        void departments.refetch();
      } else if (errorCode(failure) === 'department_not_eligible') {
        setError('Esta secretaria não está mais disponível. Escolha outra.');
        void departments.refetch();
      } else if (errorCode(failure) === 'team_already_active') {
        setError(TEAM_ALREADY_ACTIVE_MESSAGE);
        void invalidate();
      } else if (errorCode(failure) === 'team_not_found') {
        setError(TEAM_GONE_MESSAGE);
        void invalidate();
      } else {
        setError(generalErrorMessage(failure));
      }
    },
  });

  const text = needsChoice
    ? `A secretaria ${team.departmentName} foi desligada. Escolha em qual secretaria a equipe volta; os agentes vão junto.`
    : `Ela volta às opções de atribuição em ${team.departmentName}, com os mesmos agentes.`;

  return (
    <ConfirmDialog
      title={`Reativar a ${teamRef(team.name)}?`}
      text={text}
      confirmLabel="Reativar"
      tone="primary"
      pending={
        reactivate.isPending || departments.isPending || (needsChoice && departmentId === '')
      }
      onConfirm={() => {
        setError(null);
        reactivate.mutate();
      }}
      onClose={onClose}
    >
      {needsChoice ? (
        <div className={styles.field}>
          <label htmlFor={`${ids}-department`} className={styles.label}>
            Secretaria
          </label>
          <select
            ref={forceChoice ? focusOnMount : undefined}
            id={`${ids}-department`}
            className={styles.input}
            value={departmentId}
            onChange={(event) => setDepartmentId(event.target.value)}
          >
            <option value="">Selecione</option>
            {options.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {error ? (
        <p ref={focusOnMount} tabIndex={-1} className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </ConfirmDialog>
  );
}

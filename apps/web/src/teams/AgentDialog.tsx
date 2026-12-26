import {
  agentCreateBodySchema,
  maskPhoneInput,
  NAME_MIN,
  PERSON_NAME_MAX,
  phoneFromMasked,
  type AgentRow,
  type TeamSummary,
} from '@alocidadao/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useAgentApp, useCopyAgentAppLink } from '../agent-app';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import { MissingNote } from '../ui/MissingNote';
import { inviteErrorMessage } from '../ui/invite-errors';
import { useToast } from '../ui/Toast';
import { errorCode } from '../occurrence/use-occurrence-actions';
import {
  teamsLabel,
  generalErrorMessage,
  OUT_OF_SCOPE_MESSAGE,
  TEAM_DEACTIVATED_NO_AGENT_MESSAGE,
} from './team-errors';
import { teamsKey } from './team-keys';
import styles from './Teams.module.css';

/** O que falta para confirmar, sob o campo que resolve (o botão lê o mesmo aviso). */
interface Missing {
  id: string;
  text: string;
  /**
   * Campo só vazio: o próximo passo, em cinza. Preenchido e sem servir, âmbar, mas só depois
   * que a pessoa sai do campo: enquanto digita certo, o aviso não acusa (`useLeft`).
   */
  quiet: boolean;
}

/** A pessoa já saiu do campo uma vez: daí em diante, o que não serve vem em âmbar. */
function useLeft() {
  const [left, setLeft] = useState(false);
  return [left, () => setLeft(true)] as const;
}

interface PhoneFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  help?: string;
  missing?: Missing | null;
}

function PhoneField({ label, value, onChange, error, help, missing }: PhoneFieldProps) {
  const id = useId();
  const [left, leave] = useLeft();
  // O erro da API tem a vez: com ele, o aviso do que falta não aparece.
  const note = error ? null : missing;
  const describedBy = [error ? `${id}-error` : null, note?.id, help ? `${id}-help` : null]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        <span className={styles.hint}>obrigatório</span>
      </div>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="off"
        // Sem DDD de verdade: um DDD de outra cidade parecia o esperado (A262).
        placeholder="(DDD) 90000-0000"
        className={styles.input}
        value={value}
        aria-invalid={error !== null}
        aria-describedby={describedBy || undefined}
        onChange={(event) => onChange(maskPhoneInput(event.target.value))}
        onBlur={leave}
      />
      {error ? (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      ) : null}
      {note ? <MissingNote id={note.id} text={note.text} quiet={note.quiet || !left} /> : null}
      {help ? (
        <p id={`${id}-help`} className={styles.hint}>
          {help}
        </p>
      ) : null}
    </div>
  );
}

interface EmailFieldProps {
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  missing?: Missing | null;
}

function EmailField({ value, onChange, error, missing }: EmailFieldProps) {
  const id = useId();
  const [left, leave] = useLeft();
  const note = error ? null : missing;
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor={id} className={styles.label}>
          E-mail
        </label>
        <span className={styles.hint}>obrigatório</span>
      </div>
      <input
        id={id}
        type="email"
        autoComplete="off"
        className={styles.input}
        value={value}
        aria-invalid={error !== null}
        aria-describedby={(error ? `${id}-error` : note?.id) || undefined}
        onChange={(event) => onChange(event.target.value)}
        onBlur={leave}
      />
      {error ? (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      ) : null}
      {note ? <MissingNote id={note.id} text={note.text} quiet={note.quiet || !left} /> : null}
    </div>
  );
}

/** E-mail válido para o envio (o mesmo teste da API, sem exigir minúsculas). */
const isValidEmail = (value: string) => agentCreateBodySchema.shape.email.safeParse(value).success;

const phoneMissing = (phone: string) =>
  phone === '' ? 'Informe o celular.' : 'Complete o celular: DDD e número.';
const emailMissing = (email: string) =>
  email.trim() === '' ? 'Informe o e-mail.' : 'Complete o e-mail (nome@dominio).';

function useAfterAgentChange(tenantId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: teamsKey(tenantId) });
}

export interface AddAgentDialogProps {
  team: TeamSummary;
  onClose: () => void;
}

/** Adicionar agente: nome e celular; o agente entra como convidado. */
export function AddAgentDialog({ team, onClose }: AddAgentDialogProps) {
  const { tenantId, context } = usePanel();
  const { session } = useSession();
  const toast = useToast();
  const agentApp = useAgentApp();
  const copyLink = useCopyAgentAppLink();
  // Na recusa do navegador, o aviso do app da página mostra o link para copiar à mão.
  const copyAgentAppLink = async (url: string) => {
    if (!(await copyLink(url)))
      toast.show('Não foi possível copiar. Use "Copiar link" no aviso do app, nesta página.');
  };
  const refresh = useAfterAgentChange(tenantId);
  const nameId = useId();
  const [name, setName] = useState('');
  const [leftName, leaveName] = useLeft();
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const e164 = phoneFromMasked(phone);

  const add = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.panelAddAgent(tenantId, team.id, {
          name: name.trim(),
          phone: e164 ?? '',
          email: email.trim(),
        }),
      ),
    onSuccess: async (agent: AgentRow) => {
      await refresh();
      // Já agente de outra equipe: entra nesta também, e o aviso diz onde mais ele está.
      const others = agent.teams.filter((item) => item.id !== team.id).map((item) => item.name);
      const appUrl = agentApp?.androidUrl ?? null;
      // A API manda o convite por e-mail (com o link do app) só com a prefeitura ativa.
      const invited = context.tenant.status === 'active';
      toast.show(
        others.length > 0
          ? `${agent.name} já fazia parte da ${teamsLabel(others)} e agora também está em ${team.name}.`
          : invited
            ? `${agent.name} adicionado à equipe. O convite com o link do app foi por e-mail.`
            : `${agent.name} adicionado à equipe. O convite por e-mail sai quando a prefeitura for ativada.`,
        // Agente novo: atalho para mandar o link também pelo WhatsApp.
        others.length === 0 && appUrl
          ? { action: { label: 'Copiar link', onClick: () => void copyAgentAppLink(appUrl) } }
          : undefined,
      );
      onClose();
    },
    onError: (error) => {
      const code = errorCode(error);
      if (code === 'agent_already_in_team') {
        setPhoneError('Este agente já está nesta equipe.');
      } else if (code === 'staff_account_not_allowed') {
        setPhoneError('Este número é de alguém da equipe Alô Cidadão. Use outro número.');
      } else if (code === 'email_mismatch') {
        setEmailError(inviteErrorMessage(error));
      } else if (code === 'agent_out_of_scope') {
        setGeneralError(OUT_OF_SCOPE_MESSAGE);
      } else if (code === 'email_in_use') {
        // O e-mail é de outra conta: com outro celular ou congelada.
        setEmailError(
          'Este e-mail já está cadastrado no sistema, em outra conta. Confira o celular ou use outro e-mail.',
        );
      } else if (code === 'email_in_other_account') {
        setEmailError(
          'Este celular e este e-mail estão em contas diferentes no sistema. Confira os dois ou use outro e-mail.',
        );
      } else if (code === 'email_without_phone') {
        // Só a própria pessoa liga o celular à conta (no app, com o código enviado ao e-mail).
        setEmailError(
          'Este e-mail é de uma conta sem celular. A pessoa precisa entrar uma vez no app Alô Cidadão com o celular dela e este e-mail; depois, adicione de novo.',
        );
      } else if (code === 'own_account_without_phone') {
        // O painel não grava celular em conta que já existe; o app confirma o número por SMS.
        setEmailError(
          'Sua conta ainda não tem celular. Entre uma vez no app Alô Cidadão com o seu celular e este e-mail (o app confirma os dois por código); depois, adicione-se de novo.',
        );
      } else if (code === 'staff_email_not_allowed') {
        setEmailError('Este e-mail é de alguém da equipe Alô Cidadão. Use outro e-mail.');
      } else if (code === 'team_not_eligible') {
        // Desativada com o diálogo aberto (#23).
        setGeneralError(TEAM_DEACTIVATED_NO_AGENT_MESSAGE);
        void refresh();
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  // Um aviso por vez, sob o primeiro campo que falta: o botão desativado diz por quê.
  const missingId = useId();
  const missingField: 'name' | 'phone' | 'email' | null =
    name.trim().length < NAME_MIN
      ? 'name'
      : e164 === null
        ? 'phone'
        : !isValidEmail(email.trim())
          ? 'email'
          : null;
  const missingText =
    missingField === 'name'
      ? name.trim() === ''
        ? 'Escreva o nome.'
        : `Escreva pelo menos ${NAME_MIN} letras.`
      : missingField === 'phone'
        ? phoneMissing(phone)
        : missingField === 'email'
          ? emailMissing(email)
          : null;
  const missingFor = (field: typeof missingField) =>
    missingField === field && missingText
      ? {
          id: missingId,
          text: missingText,
          quiet: field === 'phone' ? phone === '' : email.trim() === '',
        }
      : null;
  const canAdd = missingField === null && !add.isPending;

  return (
    <Dialog
      title="Adicionar agente"
      subtitle={team.name}
      onClose={onClose}
      dirty={name.trim() !== '' || phone !== '' || email.trim() !== ''}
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
            disabled={!canAdd}
            aria-describedby={missingField ? missingId : undefined}
            onClick={() => add.mutate()}
          >
            Adicionar
          </Button>
        </>
      }
    >
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={nameId} className={styles.label}>
            Nome
          </label>
          <span className={styles.hint}>obrigatório</span>
        </div>
        <input
          id={nameId}
          className={styles.input}
          value={name}
          maxLength={PERSON_NAME_MAX}
          aria-describedby={missingField === 'name' ? missingId : undefined}
          onChange={(event) => setName(event.target.value)}
          onBlur={(event) => event.target.value.trim() && leaveName()}
        />
        {missingField === 'name' && missingText ? (
          <MissingNote id={missingId} text={missingText} quiet={name.trim() === '' || !leftName} />
        ) : null}
      </div>
      <PhoneField
        label="Celular"
        value={phone}
        onChange={(value) => {
          setPhone(value);
          setPhoneError(null);
        }}
        error={phoneError}
        help="O código de acesso chega pelo WhatsApp neste número."
        missing={missingFor('phone')}
      />
      <EmailField
        value={email}
        onChange={(value) => {
          setEmail(value);
          setEmailError(null);
        }}
        error={emailError}
        missing={missingFor('email')}
      />
    </Dialog>
  );
}

export interface ChangePhoneDialogProps {
  agent: AgentRow;
  onClose: () => void;
}

/** Trocar número: só para quem nunca entrou no app. */
export function ChangePhoneDialog({ agent, onClose }: ChangePhoneDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const toast = useToast();
  const refresh = useAfterAgentChange(tenantId);
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const e164 = phoneFromMasked(phone);
  const missingId = useId();
  const missing =
    e164 === null ? { id: missingId, text: phoneMissing(phone), quiet: phone === '' } : null;

  const change = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.panelUpdateAgent(tenantId, agent.userId, {
          action: 'change_phone',
          phone: e164 ?? '',
        }),
      ),
    onSuccess: async () => {
      await refresh();
      toast.show('Número trocado.');
      onClose();
    },
    onError: (error) => {
      const code = errorCode(error);
      if (code === 'phone_in_use') {
        setPhoneError('Este número já é de outra conta.');
      } else if (code === 'phone_change_not_allowed') {
        setGeneralError(
          'Não dá para trocar o número deste agente pelo painel. Ele troca no Perfil do app.',
        );
        void refresh();
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  return (
    <Dialog
      title="Trocar número"
      subtitle={agent.name}
      onClose={onClose}
      dirty={phone !== ''}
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
            disabled={missing !== null || change.isPending}
            aria-describedby={missing && !phoneError ? missingId : undefined}
            onClick={() => change.mutate()}
          >
            Salvar
          </Button>
        </>
      }
    >
      <PhoneField
        label="Novo celular"
        value={phone}
        onChange={(value) => {
          setPhone(value);
          setPhoneError(null);
        }}
        error={phoneError}
        missing={missing}
      />
    </Dialog>
  );
}

export interface ChangeEmailDialogProps {
  agent: AgentRow;
  onClose: () => void;
}

/** Trocar e-mail: para onde vai o convite do agente. */
export function ChangeEmailDialog({ agent, onClose }: ChangeEmailDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const toast = useToast();
  const refresh = useAfterAgentChange(tenantId);
  const [email, setEmail] = useState(agent.email ?? '');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const missingId = useId();
  // O mesmo e-mail de hoje não é troca: o botão espera o novo (como a "mesma data" do prazo).
  const same = email.trim().toLowerCase() === (agent.email ?? '').toLowerCase();
  const missing = !isValidEmail(email.trim())
    ? { id: missingId, text: emailMissing(email), quiet: email.trim() === '' }
    : same
      ? { id: missingId, text: 'Escreva o novo e-mail.', quiet: true }
      : null;

  const change = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.panelUpdateAgent(tenantId, agent.userId, {
          action: 'change_email',
          email: email.trim(),
        }),
      ),
    onSuccess: async () => {
      await refresh();
      toast.show('E-mail trocado.');
      onClose();
    },
    onError: (error) => {
      const code = errorCode(error);
      if (code === 'email_in_use') {
        setEmailError('Este e-mail já está cadastrado no sistema, em outra conta.');
      } else if (code === 'email_change_not_allowed') {
        setGeneralError(inviteErrorMessage(error));
        void refresh();
      } else {
        setGeneralError(inviteErrorMessage(error));
      }
    },
  });

  return (
    <Dialog
      title="Trocar e-mail"
      subtitle={agent.name}
      onClose={onClose}
      dirty={email.trim() !== (agent.email ?? '')}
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
            disabled={missing !== null || change.isPending}
            aria-describedby={missing && !emailError ? missingId : undefined}
            onClick={() => change.mutate()}
          >
            Salvar
          </Button>
        </>
      }
    >
      <EmailField
        value={email}
        onChange={(value) => {
          setEmail(value);
          setEmailError(null);
        }}
        error={emailError}
        missing={missing}
      />
    </Dialog>
  );
}

export interface AddToTeamDialogProps {
  agent: AgentRow;
  /** Equipes do alcance em que o agente ainda não está. */
  teams: TeamSummary[];
  onClose: () => void;
}

/** Adicionar a outra equipe: o agente continua nas que já tem. */
export function AddToTeamDialog({ agent, teams, onClose }: AddToTeamDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const toast = useToast();
  const refresh = useAfterAgentChange(tenantId);
  const id = useId();
  const missingId = useId();
  const [teamId, setTeamId] = useState('');
  const [error, setError] = useState<string | null>(null);
  // O que falta, sob o campo e lido pelo botão desativado (o padrão dos diálogos de equipe).
  const missing = teamId === '' ? 'Escolha a equipe.' : null;

  const add = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.panelUpdateAgent(tenantId, agent.userId, { action: 'add_team', teamId }),
      ),
    onSuccess: async () => {
      await refresh();
      const target = teams.find((team) => team.id === teamId);
      toast.show(`${agent.name} agora também está na equipe ${target?.name ?? ''}.`);
      onClose();
    },
    onError: (failure) => {
      const code = errorCode(failure);
      if (code === 'team_not_eligible') void refresh();
      setError(
        code === 'team_not_eligible'
          ? 'Esta equipe foi desativada ou não está disponível para você.'
          : code === 'agent_already_in_team'
            ? 'Este agente já está nesta equipe.'
            : generalErrorMessage(failure),
      );
    },
  });

  return (
    <Dialog
      title="Adicionar a outra equipe"
      subtitle={agent.name}
      onClose={onClose}
      footer={
        <>
          {error ? (
            <p className={`${styles.error} ${styles.footerError}`} role="alert">
              {error}
            </p>
          ) : null}
          <DialogCancelButton />
          <Button
            size="sm"
            disabled={missing !== null || add.isPending}
            aria-describedby={missing ? missingId : undefined}
            onClick={() => add.mutate()}
          >
            Adicionar
          </Button>
        </>
      }
    >
      <div className={styles.field}>
        <div className={styles.labelRow}>
          <label htmlFor={id} className={styles.label}>
            Equipe
          </label>
          <span className={styles.hint}>obrigatório</span>
        </div>
        <select
          id={id}
          className={styles.input}
          value={teamId}
          aria-describedby={missing ? missingId : undefined}
          onChange={(event) => setTeamId(event.target.value)}
        >
          <option value="">Selecione</option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
        </select>
        <p className={styles.hint}>Ele continua nas equipes em que já está.</p>
        {missing ? <MissingNote id={missingId} text={missing} quiet /> : null}
      </div>
    </Dialog>
  );
}

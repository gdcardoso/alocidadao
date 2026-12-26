import {
  maskCpf,
  managerCreateBodySchema,
  managerUpdateBodySchema,
  NAME_MIN,
  panelStartBodySchema,
  PERSON_NAME_MAX,
  type ManagerRow,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api } from '../api';
import {
  DEPARTMENT_UNAVAILABLE_MESSAGE,
  selectableDepartments,
} from '../categories/selectable-departments';
import { maskCpfInput } from '../format/cpf';
import { FrozenAccountPanel } from '../backoffice/frozen/FrozenAccountPanel';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { errorCode } from '../occurrence/use-occurrence-actions';
import { apiErrorField, generalErrorMessage } from '../teams/team-errors';
import { Button } from '../ui/Button';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import fields from '../ui/Field.module.css';
import { MissingNote } from '../ui/MissingNote';
import { useToast } from '../ui/Toast';
import { departmentsKey, managersKey } from './managers-keys';
import styles from './Managers.module.css';
import { supportPhrase } from '../support/support-contact';

export interface ManagerDialogProps {
  /** Sem `manager`, cadastra; com `manager`, edita e-mail e setores. */
  manager?: ManagerRow;
  onClose: () => void;
}

/** Novo gestor e Editar gestor. */
export function ManagerDialog({ manager, onClose }: ManagerDialogProps) {
  // `support` vem do PanelLayout, que o lê de `getSupportTenant()`.
  const { tenantId, support } = usePanel();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const ids = useId();
  const editing = manager !== undefined;
  const [name, setName] = useState('');
  const [cpf, setCpf] = useState('');
  const [email, setEmail] = useState(manager?.email ?? '');
  const [selected, setSelected] = useState<string[]>(
    manager?.departments.map((department) => department.id) ?? [],
  );
  const [cpfError, setCpfError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  /** Em modo suporte, o CPF preso numa conta congelada abre a recuperação. */
  const [frozen, setFrozen] = useState(false);

  const departments = useQuery({
    queryKey: departmentsKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelDepartments(tenantId)),
    staleTime: 60_000,
  });

  const createBody = managerCreateBodySchema.safeParse({
    name,
    cpf,
    email,
    departmentIds: selected,
  });
  const updateBody = managerUpdateBodySchema.safeParse({
    action: 'update',
    email,
    departmentIds: selected,
  });
  const valid = editing ? updateBody.success : createBody.success && name.trim().length >= NAME_MIN;

  // O que falta, um aviso por vez sob o campo que resolve (o botão lê o mesmo). Só vazio ou
  // ainda digitando, em cinza; preenchido e sem servir, âmbar (o e-mail, depois de sair dele).
  const [leftEmail, setLeftEmail] = useState(false);
  // Nome curto fica em cinza enquanto se digita; âmbar só depois de sair do campo (A123).
  const [leftName, setLeftName] = useState(false);
  const missingId = useId();
  const emailOk = managerCreateBodySchema.shape.email.safeParse(email).success;
  type At = 'name' | 'cpf' | 'email' | 'departments';
  const missing: { at: At; text: string; quiet: boolean } | null =
    !editing && name.trim() === ''
      ? { at: 'name', text: 'Escreva o nome.', quiet: true }
      : !editing && name.trim().length < NAME_MIN
        ? { at: 'name', text: `Escreva pelo menos ${NAME_MIN} letras.`, quiet: !leftName }
        : !editing && cpf === ''
          ? { at: 'cpf', text: 'Informe o CPF.', quiet: true }
          : !editing && cpf.length < 11
            ? { at: 'cpf', text: 'Complete o CPF: 11 dígitos.', quiet: true }
            : !editing && !panelStartBodySchema.safeParse({ cpf }).success
              ? { at: 'cpf', text: 'Confira o CPF: os dígitos não batem.', quiet: false }
              : email.trim() === ''
                ? { at: 'email', text: 'Informe o e-mail.', quiet: true }
                : !emailOk
                  ? { at: 'email', text: 'Complete o e-mail (nome@dominio).', quiet: !leftEmail }
                  : selected.length === 0
                    ? { at: 'departments', text: 'Marque ao menos uma secretaria.', quiet: true }
                    : null;
  const errorAt: Partial<Record<At, string | null>> = { cpf: cpfError, email: emailError };
  const missingNote = (at: At) =>
    missing?.at === at && !errorAt[at] ? (
      <MissingNote id={missingId} text={missing.text} quiet={missing.quiet} />
    ) : null;
  const describe = (at: At, errorId?: string) =>
    (errorAt[at] ? errorId : missing?.at === at ? missingId : undefined) || undefined;
  const initialDepartments = manager?.departments.map((department) => department.id) ?? [];
  const written = name.trim() !== '' || cpf !== '' || email.trim() !== (manager?.email ?? '');
  const marked =
    selected.length !== initialDepartments.length ||
    selected.some((id) => !initialDepartments.includes(id));
  const dirty = written || marked;

  const save = useMutation({
    mutationFn: () =>
      session.withAuth(() => {
        if (manager) {
          if (!updateBody.success) throw new Error('invalid');
          return api.panelUpdateManager(tenantId, manager.userId, updateBody.data);
        }
        if (!createBody.success) throw new Error('invalid');
        return api.panelCreateManager(tenantId, createBody.data);
      }),
    onMutate: () => setFrozen(false),
    onSuccess: async (saved) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: managersKey(tenantId) }),
        queryClient.invalidateQueries({ queryKey: departmentsKey(tenantId) }),
      ]);
      toast.show(editing ? 'Gestor salvo.' : `${saved.name} cadastrado como gestor.`);
      onClose();
    },
    onError: (error) => {
      setCpfError(null);
      setEmailError(null);
      setGeneralError(null);
      const code = errorCode(error);
      if (code === 'email_mismatch') {
        setEmailError(
          `Este CPF já tem outro e-mail cadastrado: ${apiErrorField(error, 'maskedEmail') ?? ''}.`,
        );
      } else if (code === 'email_in_use') {
        setEmailError('Este e-mail já está cadastrado no sistema, em outra conta.');
      } else if (code === 'email_change_not_allowed') {
        setEmailError(
          `Esta pessoa também tem acesso a outro painel. Peça a troca a ${supportPhrase()}.`,
        );
      } else if (code === 'already_manager') {
        setCpfError('Esta pessoa já é gestora nesta prefeitura.');
      } else if (code === 'staff_account_not_allowed') {
        setCpfError('Esta pessoa é da equipe Alô Cidadão. Use outro CPF.');
      } else if (code === 'cpf_unavailable' && support) {
        setFrozen(true);
      } else if (code === 'department_not_found') {
        setGeneralError(DEPARTMENT_UNAVAILABLE_MESSAGE);
        void queryClient.invalidateQueries({ queryKey: departmentsKey(tenantId) });
      } else if (code === 'cpf_unavailable') {
        setCpfError(`Este CPF está numa conta bloqueada. Fale com ${supportPhrase()}.`);
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  function toggleDepartment(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  const orderedDepartments = selectableDepartments(
    departments.data?.items,
    manager?.departments.map((department) => department.id),
  );

  return (
    <Dialog
      title={editing ? 'Editar gestor' : 'Novo gestor'}
      onClose={onClose}
      dirty={dirty}
      // Só secretarias marcadas: "o que você escreveu" não seria verdade.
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
            <p className={`${fields.error} ${fields.footerError}`} role="alert">
              {generalError}
            </p>
          ) : null}
          <DialogCancelButton />
          <Button
            size="sm"
            // Editar sem mudança não tem o que salvar: o Salvar acende quando algo muda.
            disabled={!valid || (editing && !dirty) || save.isPending}
            aria-describedby={!valid && missing ? missingId : undefined}
            onClick={() => save.mutate()}
          >
            Salvar
          </Button>
        </>
      }
    >
      {editing ? (
        <>
          <div className={fields.field}>
            <span className={fields.label}>Nome</span>
            <span className={fields.readonly}>{manager.name}</span>
          </div>
          <div className={fields.field}>
            <span className={fields.label}>CPF</span>
            <span className={fields.readonly}>{manager.cpf ? maskCpf(manager.cpf) : '—'}</span>
          </div>
        </>
      ) : (
        <>
          <div className={fields.field}>
            <div className={fields.labelRow}>
              <label htmlFor={`${ids}-name`} className={fields.label}>
                Nome
              </label>
              <span className={fields.hint}>obrigatório</span>
            </div>
            <input
              id={`${ids}-name`}
              className={fields.input}
              value={name}
              maxLength={PERSON_NAME_MAX}
              aria-describedby={describe('name')}
              onChange={(event) => setName(event.target.value)}
              onBlur={(event) => event.target.value.trim() && setLeftName(true)}
            />
            {missingNote('name')}
          </div>
          <div className={fields.field}>
            <div className={fields.labelRow}>
              <label htmlFor={`${ids}-cpf`} className={fields.label}>
                CPF
              </label>
              <span className={fields.hint}>obrigatório</span>
            </div>
            <input
              id={`${ids}-cpf`}
              className={fields.input}
              inputMode="numeric"
              autoComplete="off"
              placeholder="123.456.789-09"
              value={maskCpfInput(cpf)}
              aria-invalid={cpfError !== null}
              aria-describedby={describe('cpf', `${ids}-cpf-error`)}
              onChange={(event) => {
                setCpf(event.target.value.replace(/\D/g, '').slice(0, 11));
                setCpfError(null);
                setFrozen(false);
              }}
            />
            {cpfError ? (
              <p id={`${ids}-cpf-error`} className={fields.error}>
                {cpfError}
              </p>
            ) : null}
            {missingNote('cpf')}
          </div>
        </>
      )}

      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${ids}-email`} className={fields.label}>
            E-mail
          </label>
          <span className={fields.hint}>obrigatório</span>
        </div>
        <input
          id={`${ids}-email`}
          type="email"
          autoComplete="off"
          className={fields.input}
          value={email}
          aria-invalid={emailError !== null}
          aria-describedby={[describe('email', `${ids}-email-error`), `${ids}-email-help`]
            .filter(Boolean)
            .join(' ')}
          onChange={(event) => {
            setEmail(event.target.value);
            setEmailError(null);
          }}
          onBlur={() => setLeftEmail(true)}
        />
        {emailError ? (
          <p id={`${ids}-email-error`} className={fields.error}>
            {emailError}
          </p>
        ) : null}
        {missingNote('email')}
        {/* A tabela diz "E-mail (recebe o código)": o campo diz o mesmo (A270). */}
        <p id={`${ids}-email-help`} className={fields.help}>
          O código de entrada chega neste e-mail.
        </p>
      </div>

      <fieldset className={styles.checks}>
        <legend className={`${fields.label} ${fields.labelRow}`}>
          Secretarias
          <span className={fields.hint}>obrigatório</span>
        </legend>
        {departments.isError ? (
          <p className={fields.error} role="alert">
            {generalErrorMessage(departments.error)}
          </p>
        ) : null}
        {orderedDepartments.map((department) => (
          <label key={department.id} className={styles.check}>
            <input
              type="checkbox"
              checked={selected.includes(department.id)}
              onChange={() => toggleDepartment(department.id)}
            />
            {department.name}
          </label>
        ))}
        {missingNote('departments')}
      </fieldset>

      {frozen && support && createBody.success ? (
        <FrozenAccountPanel
          cpf={createBody.data.cpf}
          email={createBody.data.email}
          tenantId={support.tenantId}
          onResolved={() => save.mutate()}
        />
      ) : null}
    </Dialog>
  );
}

import { PLANS, contractBodySchema, contractTermsSchema } from '@alocidadao/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, FilePenLine } from 'lucide-react';
import { useId, useState } from 'react';
import { api } from '../../../api';
import { errorCode } from '../../../occurrence/use-occurrence-actions';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Button } from '../../../ui/Button';
import fields from '../../../ui/Field.module.css';
import { useToast } from '../../../ui/Toast';
import {
  contractIssueError,
  DISPLAY_NAME_TEXT,
  REQUIRED_TEXT,
  type ContractFieldKey,
} from '../contract-form';
import { ContractFields, type ContractFieldsValues } from '../ContractFields';
import cardStyles from '../NewTenantPage.module.css';
import type { TenantTabProps } from '../tenant-tabs';
import { TenantSuspendSection } from '../TenantSuspendSection';
import styles from './ContractTab.module.css';

type Errors = Partial<Record<ContractFieldKey | 'displayName', string>>;

/**
 * Aba "Dados e contrato" da P3: o cartão Prefeitura (nome de exibição e central) e o Contrato
 * (plano, incluídos e vigência), que só o admin edita, e o Suspender. Os bairros foram para
 * Configuração › Parâmetros (A292). A API salva tudo junto: os dois botões mandam os dois cartões.
 */
export function ContractTab({ tenant, isAdmin }: TenantTabProps) {
  const { session } = useSession();
  const toast = useToast();
  const queryClient = useQueryClient();
  const ids = useId();
  const { contract } = tenant;
  const [displayName, setDisplayName] = useState(tenant.displayName);
  const [phone, setPhone] = useState(tenant.centralPhone ?? '');
  const [plan, setPlan] = useState<(typeof PLANS)[number]>(contract?.plan ?? PLANS[0]);
  const [included, setIncluded] = useState(String(contract?.includedPanelUsers ?? 50));
  const [startsOn, setStartsOn] = useState(contract?.startsOn ?? '');
  const [endsOn, setEndsOn] = useState(contract?.endsOn ?? '');
  const [errors, setErrors] = useState<Errors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [lastSave, setLastSave] = useState('');

  const save = useMutation({
    mutationFn: (body: Parameters<typeof api.backofficeUpdateContract>[1]) =>
      session.withAuth(() => api.backofficeUpdateContract(tenant.id, body)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['backoffice'] });
      toast.show('Alterações salvas.');
    },
    onError: (error) => {
      if (errorCode(error) === 'invalid_contract') {
        setGeneralError('Confira os dados e tente de novo.');
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  function changeContract(field: keyof ContractFieldsValues, value: string) {
    setGeneralError(null);
    if (field === 'plan') setPlan(value as (typeof PLANS)[number]);
    else if (field === 'included') {
      setIncluded(value);
      setErrors((current) => ({ ...current, includedPanelUsers: undefined }));
    } else if (field === 'startsOn') {
      setStartsOn(value);
      setErrors((current) => ({ ...current, startsOn: undefined, endsOn: undefined }));
    } else {
      setEndsOn(value);
      setErrors((current) => ({ ...current, endsOn: undefined }));
    }
  }

  function submit() {
    setGeneralError(null);
    const found: Errors = {};
    if (!displayName.trim()) found.displayName = REQUIRED_TEXT;
    if (!startsOn) found.startsOn = REQUIRED_TEXT;
    const terms = contractTermsSchema.safeParse({
      plan,
      includedPanelUsers: included === '' ? Number.NaN : Number(included),
      startsOn,
      endsOn: endsOn === '' ? null : endsOn,
    });
    if (!terms.success) {
      for (const issue of terms.error.issues) {
        const hit = contractIssueError(issue.path.join('.'), issue.message);
        if (hit) found[hit.key] ??= hit.text;
      }
    }
    const body = contractBodySchema.safeParse({
      displayName,
      centralPhone: phone,
      plan,
      startsOn,
      endsOn: endsOn === '' ? null : endsOn,
      includedPanelUsers: included === '' ? Number.NaN : Number(included),
    });
    if (!body.success && body.error.issues.some((issue) => issue.path[0] === 'displayName')) {
      found.displayName ??= DISPLAY_NAME_TEXT;
    }
    setErrors(found);
    if (Object.values(found).some(Boolean) || !terms.success || !body.success) return;
    save.mutate(body.data);
  }

  const readOnly = !isAdmin;

  /** Rodapé de cada cartão: o erro geral aparece só no último botão usado. */
  function saveFooter(label: string) {
    if (!isAdmin) return null;
    return (
      <div className={styles.footer}>
        {generalError && lastSave === label ? (
          <p className={fields.error} role="alert">
            {generalError}
          </p>
        ) : null}
        <Button
          size="md"
          disabled={save.isPending}
          onClick={() => {
            setLastSave(label);
            submit();
          }}
        >
          {label}
        </Button>
      </div>
    );
  }

  return (
    <div className={styles.column}>
      <section className={cardStyles.card}>
        <h2 className={cardStyles.cardTitle}>
          <Building2 size={18} aria-hidden />
          Prefeitura
        </h2>
        <div className={cardStyles.row}>
          <div className={`${fields.field} ${cardStyles.grow}`}>
            <div className={fields.labelRow}>
              <label htmlFor={`${ids}-display`} className={fields.label}>
                Nome de exibição
              </label>
              <span className={fields.hint}>obrigatório</span>
            </div>
            <input
              id={`${ids}-display`}
              className={fields.input}
              maxLength={120}
              value={displayName}
              disabled={readOnly}
              aria-invalid={errors.displayName !== undefined}
              aria-describedby={errors.displayName ? `${ids}-displayName-error` : undefined}
              onChange={(event) => {
                setDisplayName(event.target.value);
                setErrors((current) => ({ ...current, displayName: undefined }));
              }}
            />
            {errors.displayName ? (
              <p id={`${ids}-displayName-error`} className={fields.error}>
                {errors.displayName}
              </p>
            ) : null}
          </div>
          <div className={`${fields.field} ${cardStyles.narrow}`}>
            <div className={fields.labelRow}>
              <label htmlFor={`${ids}-phone`} className={fields.label}>
                Central de atendimento
              </label>
              <span className={fields.hint}>opcional</span>
            </div>
            <input
              id={`${ids}-phone`}
              className={fields.input}
              maxLength={20}
              value={phone}
              disabled={readOnly}
              onChange={(event) => setPhone(event.target.value)}
            />
          </div>
        </div>
        {saveFooter('Salvar dados')}
      </section>

      <section className={cardStyles.card}>
        <h2 className={cardStyles.cardTitle}>
          <FilePenLine size={18} aria-hidden />
          Contrato
        </h2>
        <ContractFields
          idPrefix={ids}
          plan={plan}
          included={included}
          startsOn={startsOn}
          endsOn={endsOn}
          errors={errors}
          disabled={readOnly}
          onChange={changeContract}
        />
        {saveFooter('Salvar contrato')}
      </section>

      {isAdmin && tenant.status === 'active' ? (
        <TenantSuspendSection tenantId={tenant.id} displayName={tenant.displayName} />
      ) : null}
    </div>
  );
}

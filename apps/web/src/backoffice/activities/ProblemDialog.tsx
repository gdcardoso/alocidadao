import { PROBLEM_NAME_MAX, type Problem } from '@alocidadao/shared';
import { useId, useState } from 'react';
import { Button } from '../../ui/Button';
import { Dialog, DialogCancelButton } from '../../ui/Dialog';
import effectStyles from '../../ui/Effect.module.css';
import fields from '../../ui/Field.module.css';
import { Switch } from '../../ui/Switch';
import { useToast } from '../../ui/Toast';
import { catalogErrorMessage } from './activity-errors';
import { activityCountLabel } from './activity-labels';
import { useSaveProblem } from './activity-queries';
import { CATALOG_NAME_MIN, NameField } from './NameField';

export interface ProblemDialogProps {
  /** Sem problema, cria um novo. */
  problem?: Problem;
  onClose: () => void;
}

function saveEffect(problem: Problem | undefined): string {
  if (!problem) return 'O problema entra no catálogo e pode ser usado por qualquer atividade.';
  const count = problem.activities.length;
  if (count === 0) return 'Nenhuma atividade usa este problema ainda.';
  return `Vale para ${count === 1 ? 'a atividade que usa' : `as ${activityCountLabel(count)} que usam`} este problema, nas próximas aberturas.`;
}

/** Cria ou edita um problema específico (RF-03): nome e a marcação de risco. */
export function ProblemDialog({ problem, onClose }: ProblemDialogProps) {
  const id = useId();
  const toast = useToast();
  const save = useSaveProblem();
  const [name, setName] = useState(problem?.name ?? '');
  const [risk, setRisk] = useState(problem?.risk ?? false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const trimmed = name.trim();
  const renaming = problem !== undefined && trimmed !== problem.name;
  const changingRisk = problem !== undefined && risk !== problem.risk;
  const dirty = problem ? renaming || changingRisk : trimmed !== '' || risk;
  const canSave = trimmed.length >= CATALOG_NAME_MIN && (!problem || dirty) && !save.isPending;

  function submit() {
    setGeneralError(null);
    save.mutate(
      problem
        ? {
            kind: 'update',
            id: problem.id,
            body: { ...(renaming ? { name: trimmed } : {}), ...(changingRisk ? { risk } : {}) },
          }
        : { kind: 'create', body: { name: trimmed, risk } },
      {
        onSuccess: () => {
          toast.show(problem ? 'Problema atualizado.' : 'Problema criado no catálogo.');
          onClose();
        },
        onError: (error) => {
          const message = catalogErrorMessage(error, 'problem');
          if (message.field === 'name') setNameError(message.text);
          else setGeneralError(message.text);
        },
      },
    );
  }

  return (
    <Dialog
      title={problem ? 'Editar problema' : 'Novo problema'}
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          {generalError ? (
            <p className={`${fields.error} ${fields.footerError}`} role="alert">
              {generalError}
            </p>
          ) : (
            <p className={effectStyles.effect} aria-live="polite">
              {saveEffect(problem)}
            </p>
          )}
          <DialogCancelButton disabled={save.isPending} />
          <Button size="sm" disabled={!canSave} onClick={submit}>
            Salvar
          </Button>
        </>
      }
    >
      <NameField
        id={`${id}-name`}
        label="Nome do problema"
        value={name}
        maxLength={PROBLEM_NAME_MAX}
        placeholder="Ex.: Buraco na via"
        help="É o que o cidadão escolhe no select “Qual é o problema?”."
        error={nameError}
        onChange={(value) => {
          setName(value);
          setNameError(null);
          setGeneralError(null);
        }}
      />
      <div className={fields.field}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Switch checked={risk} onChange={setRisk} label="Indica risco" />
          <span className={fields.label} aria-hidden="true">
            Indica risco
          </span>
        </div>
        <p className={fields.help}>
          A solicitação com este problema chega ao painel com o selo “Risco”. Vale em todas as
          atividades que usam o problema.
        </p>
      </div>
      {problem && problem.activities.length > 0 ? (
        <div className={fields.field}>
          <span className={fields.label}>Usado em</span>
          <p className={fields.help}>
            {problem.activities.map((activity) => activity.name).join(', ')}
          </p>
        </div>
      ) : null}
    </Dialog>
  );
}

import { ArrowLeft, Copy, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../ui/Button';
import { ItemPanel } from './ItemPanel';
import { stepTitle, transitionTitle } from './labels';
import type { GraphProblem } from './problems';
import { StepExits, type StepExitsProps } from './StepExits';

interface PanelBase {
  problems: readonly GraphProblem[];
  editable: boolean;
  onClose: () => void;
  escapeDisabled: boolean;
  onRemove: () => void;
  /** Campos do item, desenhados pela página. */
  fields: ReactNode;
}

export interface StepPanelProps extends PanelBase {
  name: string;
  /** Falso na última etapa do fluxo: ela não pode ser removida. */
  canRemove: boolean;
  onDuplicate: () => void;
  exits: Omit<StepExitsProps, 'editable'>;
}

/** Painel da etapa: Duplicar, Remover, os campos e as saídas. */
export function StepPanel({
  name,
  problems,
  editable,
  canRemove,
  onClose,
  escapeDisabled,
  onDuplicate,
  onRemove,
  fields,
  exits,
}: StepPanelProps) {
  return (
    <ItemPanel
      kindLabel="Etapa"
      title={stepTitle(name)}
      problems={problems}
      onClose={onClose}
      escapeDisabled={escapeDisabled}
      actions={
        editable ? (
          <>
            <Button variant="secondary" size="sm" onClick={onDuplicate}>
              <Copy size={15} aria-hidden="true" />
              Duplicar
            </Button>
            {canRemove ? (
              <Button variant="danger-outline" size="sm" onClick={onRemove}>
                <Trash2 size={15} aria-hidden="true" />
                Remover
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {fields}
      <StepExits {...exits} editable={editable} />
    </ItemPanel>
  );
}

export interface TransitionPanelProps extends PanelBase {
  label: string;
  /** Etapa de origem, para "Voltar para <origem>" (nula se ela não existe mais). */
  fromName: string | null;
  onBack: () => void;
}

/** Painel da transição: "Voltar para <origem>", Remover e os campos. */
export function TransitionPanel({
  label,
  fromName,
  problems,
  editable,
  onClose,
  escapeDisabled,
  onBack,
  onRemove,
  fields,
}: TransitionPanelProps) {
  return (
    <ItemPanel
      kindLabel="Transição"
      title={transitionTitle(label)}
      problems={problems}
      onClose={onClose}
      escapeDisabled={escapeDisabled}
      actions={
        <>
          {fromName !== null ? (
            <Button variant="secondary" size="sm" onClick={onBack}>
              <ArrowLeft size={15} aria-hidden="true" />
              Voltar para {stepTitle(fromName)}
            </Button>
          ) : null}
          {editable ? (
            <Button variant="danger-outline" size="sm" onClick={onRemove}>
              <Trash2 size={15} aria-hidden="true" />
              Remover
            </Button>
          ) : null}
        </>
      }
    >
      {fields}
    </ItemPanel>
  );
}

import type { OccurrenceDetail, RedirectableWorkOrderStatus } from '@alocidadao/shared';
import { CalendarClock } from 'lucide-react';
import { useState } from 'react';
import { formatDayMonth } from '../format/date';
import { todayInSaoPaulo } from '../format/due-date';
import { useNow } from '../format/use-now';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import styles from './AssignDialog.module.css';
import { DueDateField } from './DueDateField';

export interface RescheduleDialogProps {
  occurrence: OccurrenceDetail;
  workOrder: { status: RedirectableWorkOrderStatus; teamName: string; dueAt: string | null };
  pending: boolean;
  onCancel: () => void;
  onConfirm: (dueDate: string) => void;
}

/** Mudar o prazo da atividade sem trocar de equipe. */
export function RescheduleDialog({
  occurrence,
  workOrder,
  pending,
  onCancel,
  onConfirm,
}: RescheduleDialogProps) {
  const now = useNow();
  const today = todayInSaoPaulo(now);
  const current = workOrder.dueAt ? todayInSaoPaulo(new Date(workOrder.dueAt)) : null;
  // Começa no prazo atual; vencido (ou sem prazo), em hoje, para a pessoa só avançar.
  const [dueDate, setDueDate] = useState(current && current >= today ? current : today);
  const valid = dueDate !== '' && dueDate >= today && dueDate !== current;
  const subtitle = [
    workOrder.teamName,
    current ? `prazo atual ${formatDayMonth(new Date(workOrder.dueAt!))}` : 'sem prazo',
    occurrence.category.name,
  ].join(' · ');

  return (
    <Dialog
      title="Mudar o prazo"
      subtitle={subtitle}
      onClose={onCancel}
      footer={
        <>
          <p className={styles.effect}>
            {dueDate === current
              ? 'Escolha uma data diferente do prazo atual.'
              : dueDate === '' || dueDate < today
                ? 'Escolha um prazo a partir de hoje.'
                : `${workOrder.teamName} continua com a atividade e vê o prazo novo.`}
          </p>
          <Button variant="secondary" size="sm" onClick={onCancel}>
            Cancelar
          </Button>
          <Button
            size="sm"
            icon={<CalendarClock size={16} aria-hidden="true" />}
            disabled={!valid || pending}
            onClick={() => onConfirm(dueDate)}
          >
            Mudar prazo
          </Button>
        </>
      }
    >
      <DueDateField
        label="Novo prazo interno"
        hint="visível só para a prefeitura e a equipe"
        value={dueDate}
        onChange={setDueDate}
      />
    </Dialog>
  );
}

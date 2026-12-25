import type { OccurrenceDetail, RedirectableWorkOrderStatus } from '@alocidadao/shared';
import { CalendarClock, Route } from 'lucide-react';
import { useId, useState } from 'react';
import { formatDayMonth } from '../format/date';
import { addDays, suggestedDueHelp, todayInSaoPaulo } from '../format/due-date';
import { useNow } from '../format/use-now';
import { Button } from '../ui/Button';
import { expiredText } from '../ui/late-band';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import { DueDateField } from './DueDateField';
import {
  MISSING_DUE,
  MISSING_NEW_DUE,
  rescheduleEffect,
  routeStopEffect,
  type StopRoute,
} from './effect-text';
import effectStyles from '../ui/Effect.module.css';

export interface RescheduleDialogProps {
  occurrence: OccurrenceDetail;
  workOrder: {
    status: RedirectableWorkOrderStatus;
    teamName: string;
    dueAt: string | null;
    /** Roteiro de que a atividade é parada: o prazo novo vale só para ela. */
    route?: StopRoute | null;
  };
  /**
   * Dias do prazo da etapa de campo (do fluxo; sem ele, o da categoria). Com o prazo vencido,
   * a data sugerida é hoje mais esses dias, a mesma regra do Reagendar no Impedimento.
   */
  stepDays: number;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (dueDate: string) => void;
}

/** Mudar o prazo da atividade sem trocar de equipe. */
export function RescheduleDialog({
  occurrence,
  workOrder,
  stepDays,
  pending,
  onCancel,
  onConfirm,
}: RescheduleDialogProps) {
  const now = useNow();
  const today = todayInSaoPaulo(now);
  const current = workOrder.dueAt ? todayInSaoPaulo(new Date(workOrder.dueAt)) : null;
  // Começa no prazo atual; vencido (ou sem prazo), no prazo da etapa contado de hoje. "Hoje"
  // deixaria a atividade vencendo no mesmo dia com um clique.
  // Sem prazo em dia, a data inicial é a sugerida pela etapa; a ajuda some quando a pessoa a troca.
  const stepDate = addDays(today, Math.max(1, stepDays));
  // Parada de roteiro em dia: a sugestão não passa do fim do roteiro (a equipe faz a rota toda
  // até lá). Roteiro vencido ou vencendo hoje não segura: vale o prazo da etapa.
  const routeDay = workOrder.route ? todayInSaoPaulo(new Date(workOrder.route.dueAt)) : null;
  const byRoute = routeDay !== null && routeDay > today && routeDay < stepDate;
  const suggestedDate = current && current >= today ? null : byRoute ? routeDay : stepDate;
  const [dueDate, setDueDate] = useState(() => suggestedDate ?? current ?? '');
  const suggested = suggestedDate !== null && dueDate === suggestedDate;
  // O que falta, sob o campo; o rodapé diz o efeito desde a abertura.
  const missing =
    dueDate === '' || dueDate < today ? MISSING_DUE : dueDate === current ? MISSING_NEW_DUE : null;
  const missingId = useId();
  const valid = missing === null;
  // A equipe vem no rodapé ("A Equipe … continua com a atividade"): o subtítulo não a repete.
  const subtitle = [
    current
      ? [
          // A data não quebra entre o dia e o mês ("4 / nov" no celular).
          `prazo combinado ${formatDayMonth(new Date(workOrder.dueAt!)).replace(' ', '\u00a0')}`,
          // Quem muda o prazo precisa saber se o atual já passou (o cabeçalho da gaveta fica atrás).
          expiredText(workOrder.dueAt, now),
        ]
          .filter(Boolean)
          // Prazo e atraso num item só: no celular não se separam, e o atraso não cola na categoria.
          .join(', ')
      : 'sem prazo combinado',
    occurrence.category.name,
  ].join(' · ');

  return (
    <Dialog
      title="Mudar prazo"
      subtitle={subtitle}
      onClose={onCancel}
      footer={
        <>
          <p className={effectStyles.effect} aria-live="polite">
            {rescheduleEffect(workOrder.teamName)}
          </p>
          <DialogCancelButton />
          <Button
            size="sm"
            icon={<CalendarClock size={16} aria-hidden="true" />}
            disabled={!valid || pending}
            aria-describedby={missing ? missingId : undefined}
            onClick={() => onConfirm(dueDate)}
          >
            Mudar prazo
          </Button>
        </>
      }
    >
      {workOrder.route ? (
        <p className={effectStyles.routeNote}>
          <Route size={16} aria-hidden="true" />
          {routeStopEffect('reschedule', workOrder.route, now)}
        </p>
      ) : null}
      <DueDateField
        label="Novo prazo combinado"
        hint="visível só para a prefeitura e a equipe"
        help={suggestedDueHelp(suggested, byRoute ? 'route' : 'step')}
        value={dueDate}
        onChange={setDueDate}
        missing={{ id: missingId, text: missing }}
      />
    </Dialog>
  );
}

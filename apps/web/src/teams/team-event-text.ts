import type { TeamEvent } from '@alocidadao/shared';
import { formatDate } from '../format/date';

/** "Movida de Obras para Infraestrutura por Ana em 24 dez 2026". */
export function teamEventText(event: TeamEvent): string {
  const when = formatDate(new Date(event.createdAt));
  // No modo suporte, a API já manda "Equipe Alô Cidadão" como nome.
  const by = `por ${event.actorName} em ${when}`;
  if (event.kind === 'moved') {
    return `Movida de ${event.fromDepartmentName} para ${event.toDepartmentName} ${by}`;
  }
  if (event.kind === 'deactivated') return `Desativada ${by}`;
  return event.toDepartmentName
    ? `Reativada em ${event.toDepartmentName} (antes em ${event.fromDepartmentName}) ${by}`
    : `Reativada ${by}`;
}

import { TriangleAlert } from 'lucide-react';
import { Badge } from './Badge';

/**
 * Selo "Risco" (#11): algum relato respondeu Sim a uma pergunta que indica risco. Ícone, texto
 * e o tom `danger` (cor nunca sozinha). Não reordena a lista: só destaca.
 */
export function RiskBadge() {
  return (
    <Badge tone="danger" icon={<TriangleAlert aria-hidden="true" />}>
      Risco
    </Badge>
  );
}

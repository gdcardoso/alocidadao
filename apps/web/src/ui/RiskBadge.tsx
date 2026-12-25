import { TriangleAlert } from 'lucide-react';
import { Badge } from './Badge';

/**
 * Selo "Risco" (#11): algum relato respondeu Sim a uma pergunta que indica risco. Ícone, texto
 * e o tom `danger` (cor nunca sozinha). Não reordena a lista: só destaca. Nas linhas das listas,
 * `sm`, colado ao título: a linha não estica nem muda de altura por causa dele.
 */
export function RiskBadge({ size = 'md' }: { size?: 'md' | 'sm' }) {
  return (
    <Badge tone="danger" size={size} icon={<TriangleAlert aria-hidden="true" />}>
      Risco
    </Badge>
  );
}

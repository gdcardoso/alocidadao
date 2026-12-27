import { MessageSquareWarning } from 'lucide-react';
import { Badge } from '../ui/Badge';

/** Contestada pelo cidadão e ainda sem novo atendimento (J01): na Triagem e na gaveta. */
export function ContestedBadge({ size = 'md' }: { size?: 'md' | 'sm' }) {
  return (
    <Badge tone="warning" size={size} icon={<MessageSquareWarning aria-hidden="true" />}>
      Contestada
    </Badge>
  );
}

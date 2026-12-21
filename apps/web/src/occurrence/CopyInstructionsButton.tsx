import { ClipboardCopy } from 'lucide-react';
import { Button } from '../ui/Button';
import styles from './CopyInstructionsButton.module.css';

export interface CopyInstructionsButtonProps {
  /** Instruções da atividade atual; sem elas, o botão não aparece. */
  current: string | null | undefined;
  /** O que está no campo agora: já igual às atuais, o botão some. */
  value: string;
  onCopy: (instructions: string) => void;
}

/**
 * "Usar as instruções atuais" ao reatribuir: o campo começa vazio e copiar é de propósito, como
 * "Usar o relato do agente" na Revisão. A mesma regra na gaveta, nos Impedimentos e na transição
 * do fluxo que escolhe equipe.
 */
export function CopyInstructionsButton({ current, value, onCopy }: CopyInstructionsButtonProps) {
  if (!current?.trim() || value.trim() === current.trim()) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      className={styles.button}
      icon={<ClipboardCopy size={16} aria-hidden="true" />}
      onClick={() => onCopy(current)}
    >
      Usar as instruções atuais
    </Button>
  );
}

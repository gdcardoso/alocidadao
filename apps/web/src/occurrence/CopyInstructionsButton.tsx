import { ClipboardCopy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../ui/Button';
import styles from './CopyInstructionsButton.module.css';

export interface CopyInstructionsButtonProps {
  /** Instruções da atividade atual; sem elas, o botão não aparece. */
  current: string | null | undefined;
  /** O que está no campo agora: já igual às atuais, o botão some. */
  value: string;
  onCopy: (instructions: string) => void;
  /** Id do campo de instruções: depois de copiar, o foco vai para ele (o botão some). */
  fieldId: string;
}

/**
 * "Usar as instruções atuais" ao reatribuir: o campo começa vazio e copiar é de propósito, como
 * "Usar o relato do agente" na Revisão. A mesma regra na gaveta, nos Impedimentos e na transição
 * do fluxo que escolhe equipe. Como o botão some depois de copiar, o foco vai para o campo (com o
 * cursor no fim) e o leitor de tela ouve o que aconteceu; sem isso o foco caía na página.
 */
export function CopyInstructionsButton({
  current,
  value,
  onCopy,
  fieldId,
}: CopyInstructionsButtonProps) {
  const [notice, setNotice] = useState('');
  const show = Boolean(current?.trim()) && value.trim() !== current?.trim();
  return (
    <>
      {show ? (
        <Button
          variant="secondary"
          size="sm"
          className={styles.button}
          icon={<ClipboardCopy size={16} aria-hidden="true" />}
          onClick={() => {
            onCopy(current ?? '');
            // Limpa e regrava no próximo quadro: a segunda cópia também é anunciada.
            setNotice('');
            requestAnimationFrame(() => setNotice('Instruções atuais copiadas.'));
            // Depois de o campo receber o texto (e o botão sair), leva o foco para ele.
            requestAnimationFrame(() => {
              const field = document.getElementById(fieldId);
              if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
                field.focus();
                field.setSelectionRange(field.value.length, field.value.length);
              }
            });
          }}
        >
          Usar as instruções atuais
        </Button>
      ) : null}
      <span className={styles.srOnly} role="status">
        {notice}
      </span>
    </>
  );
}

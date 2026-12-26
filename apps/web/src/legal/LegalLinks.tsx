import { useState } from 'react';
import { LegalDialog } from './LegalDialog';
import styles from './LegalLinks.module.css';

/** Rodapé do menu da conta: abre os dois textos só para leitura. */
export function LegalLinks({ color }: { color?: string }) {
  const [open, setOpen] = useState<'termos' | 'privacidade' | null>(null);
  return (
    <>
      <div className={styles.links} style={color ? { color } : undefined}>
        {/* `data-legal-extra`: o trilho de 72 esconde esta parte ("Termos", "Privacidade"). */}
        <button
          type="button"
          className={styles.link}
          aria-label="Termos de Uso"
          onClick={() => setOpen('termos')}
        >
          Termos<span data-legal-extra=""> de Uso</span>
        </button>
        <button
          type="button"
          className={styles.link}
          aria-label="Política de Privacidade"
          onClick={() => setOpen('privacidade')}
        >
          <span data-legal-extra="">Política de </span>Privacidade
        </button>
      </div>
      {open ? <LegalDialog slug={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

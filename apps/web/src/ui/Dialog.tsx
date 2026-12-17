import { X } from 'lucide-react';
import { createContext, useContext, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import styles from './Dialog.module.css';

export interface DialogProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Rodapé (fundo `bg`), alinhado à direita: texto de efeito e botões. */
  footer?: ReactNode;
  children: ReactNode;
}

const FIELD = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled])';
const FOCUSABLE = `${FIELD}, button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])`;

/**
 * Diálogos abertos. O do topo (o mais aninhado; no empate, o último aberto) é o único que
 * responde ao teclado. A profundidade conta porque o React monta o diálogo de dentro antes
 * do de fora.
 */
const openDialogs: { el: HTMLElement; depth: number }[] = [];
const DialogDepth = createContext(0);

function topDialog(): HTMLElement | undefined {
  let top: (typeof openDialogs)[number] | undefined;
  for (const entry of openDialogs) if (!top || entry.depth >= top.depth) top = entry;
  return top?.el;
}

/**
 * Janela de 560 sobre escurecimento, no `body` (acima da gaveta e da barra de baixo). `Esc` e
 * o `x` fecham; o foco vai para o primeiro campo (ou para a janela, se não há campo) e volta a
 * quem abriu ao fechar. O Tab fica preso dentro. O teclado é ouvido na página inteira: depois de
 * um clique no fundo, Esc e Tab continuam valendo.
 */
export function Dialog({ title, subtitle, onClose, footer, children }: DialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const depth = useContext(DialogDepth) + 1;
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const entry = { el: dialog, depth };
    openDialogs.push(entry);
    // Um diálogo de fora não tira o foco do de dentro, que montou antes.
    if (topDialog() === dialog) (dialog.querySelector<HTMLElement>(FIELD) ?? dialog).focus();

    function onKeyDown(event: KeyboardEvent) {
      if (!dialog || topDialog() !== dialog) return;
      if (event.key === 'Escape') {
        // Captura na janela: a gaveta e os atalhos da página não veem este Esc.
        event.stopPropagation();
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const active = document.activeElement;
      // Foco fora da janela (ex.: depois de um clique no fundo): volta para dentro.
      if (!(active instanceof Node) || !dialog.contains(active) || active === dialog) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      openDialogs.splice(openDialogs.indexOf(entry), 1);
      // Só devolve o foco se ele ainda está na janela que fecha (ou se perdeu no body).
      const active = document.activeElement;
      if (!active || active === document.body || dialog.contains(active)) opener?.focus();
    };
    // A profundidade não muda enquanto o diálogo vive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    // Clique no fundo não tira o foco da janela (o teclado seguiria fora dela).
    <div
      className={styles.overlay}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) event.preventDefault();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={styles.dialog}
      >
        <header className={styles.header}>
          <div className={styles.titles}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
          </div>
          <button type="button" className={styles.close} aria-label="Fechar" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <DialogDepth.Provider value={depth}>
          <div className={styles.body}>{children}</div>
          {footer ? <footer className={styles.footer}>{footer}</footer> : null}
        </DialogDepth.Provider>
      </div>
    </div>,
    document.body,
  );
}

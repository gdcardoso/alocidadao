import { X } from 'lucide-react';
import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import { Button } from './Button';
import { textAsMeta } from './text-as-meta';
import styles from './Dialog.module.css';
import { DialogRequestClose } from './dialog-context';

export interface DialogProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  /** Rodapé (fundo `bg`), alinhado à direita: texto de efeito e botões. */
  footer?: ReactNode;
  /**
   * Há texto digitado: Esc, o `x` e `DialogCancelButton` perguntam "Descartar o que você
   * escreveu?" antes de fechar, em vez de perder o texto sem aviso.
   */
  dirty?: boolean;
  /**
   * A pergunta de descarte quando o que se perde não é texto (ex.: motivos e fotos marcados):
   * "Descartar o que você marcou?" e "Continuar". Sem ela, a pergunta é sobre o texto escrito.
   */
  discard?: { question: string; keep: string };
  children: ReactNode;
}

const FIELD = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled])';
/** Campos em que se escreve: "Continuar escrevendo" volta a um deles, nunca a caixa ou botão. */
const TEXT_FIELD =
  'textarea:not([disabled]), input:not([disabled]):not([type="checkbox"]):not([type="radio"]):not([type="hidden"])';
const FOCUSABLE = `${FIELD}, button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])`;

/**
 * Diálogos abertos. O do topo (o mais aninhado; no empate, o último aberto) é o único que
 * responde ao teclado. A profundidade conta porque o React monta o diálogo de dentro antes
 * do de fora.
 */
const openDialogs: { el: HTMLElement; depth: number }[] = [];
const DialogDepth = createContext(0);
/** "Cancelar" do rodapé: fecha como o Esc e o `x`, perguntando antes se há texto digitado. */
export function DialogCancelButton({ disabled }: { disabled?: boolean }) {
  const requestClose = useContext(DialogRequestClose);
  return (
    <Button variant="secondary" size="sm" disabled={disabled} onClick={() => requestClose?.()}>
      Cancelar
    </Button>
  );
}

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
export function Dialog({
  title,
  subtitle,
  onClose,
  footer,
  dirty = false,
  discard,
  children,
}: DialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const depth = useContext(DialogDepth) + 1;
  const onCloseRef = useRef(onClose);
  const dirtyRef = useRef(dirty);
  // Perguntando se descarta ("Descartar o que você escreveu?").
  const [confirming, setConfirming] = useState(false);
  const confirmingRef = useRef(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  // Último campo de texto em que a pessoa esteve: "Continuar escrevendo" volta a ele, venha a
  // pergunta do Esc, do `x` ou do Cancelar. Durante a pergunta o corpo fica inerte, então andar
  // com Tab não muda esse alvo.
  const lastTextRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    onCloseRef.current = onClose;
    dirtyRef.current = dirty;
    confirmingRef.current = confirming;
  });

  // O que segue depois de fechar (um link de dentro do diálogo); some se a pessoa continua.
  const afterCloseRef = useRef<(() => void) | undefined>(undefined);
  function close() {
    const then = afterCloseRef.current;
    afterCloseRef.current = undefined;
    onCloseRef.current();
    then?.();
  }
  function requestClose(then?: () => void) {
    afterCloseRef.current = then;
    if (!dirtyRef.current) {
      close();
      return;
    }
    setConfirming(true);
  }
  const requestCloseRef = useRef(requestClose);
  useEffect(() => {
    requestCloseRef.current = requestClose;
  });

  function keepWriting() {
    afterCloseRef.current = undefined;
    setConfirming(false);
    requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      const last = lastTextRef.current;
      const field =
        (last?.isConnected ? last : null) ??
        dialog?.querySelector<HTMLElement>(TEXT_FIELD) ??
        dialog?.querySelector<HTMLElement>(FIELD);
      (field ?? dialog)?.focus();
    });
  }
  const keepWritingRef = useRef(keepWriting);
  useEffect(() => {
    keepWritingRef.current = keepWriting;
  });

  // A pergunta abre com o foco em "Continuar escrevendo": Enter reflexo não apaga nada.
  useEffect(() => {
    if (confirming) keepRef.current?.focus();
  }, [confirming]);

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
        // Um calendário aberto dentro da janela (DatePicker) fecha sozinho com este Esc.
        if (event.target instanceof Element && event.target.closest('[data-own-escape]')) return;
        // Captura na janela: a gaveta e os atalhos da página não veem este Esc.
        event.stopPropagation();
        event.preventDefault();
        // Esc na pergunta volta a escrever; fora dela, pede para fechar.
        if (confirmingRef.current) keepWritingRef.current();
        else requestCloseRef.current();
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
        onFocus={(event) => {
          if (event.target instanceof HTMLElement && event.target.matches(TEXT_FIELD))
            lastTextRef.current = event.target;
        }}
      >
        {/* div, não header/footer: dentro do diálogo, eles virariam os marcos banner e
            contentinfo da página. */}
        <div className={styles.header}>
          <div className={styles.titles}>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {subtitle ? <p className={styles.subtitle}>{textAsMeta(subtitle)}</p> : null}
          </div>
          <button
            type="button"
            className={styles.close}
            aria-label="Fechar"
            // Durante a pergunta de descarte, o x faz o mesmo que o Esc: volta a escrever.
            onClick={confirming ? keepWriting : () => requestClose()}
          >
            <X size={18} />
          </button>
        </div>
        <DialogDepth.Provider value={depth}>
          <DialogRequestClose.Provider value={requestClose}>
            {/* Com a pergunta aberta, o corpo não recebe foco nem texto: só a pergunta responde. */}
            <div className={styles.body} inert={confirming}>
              {children}
            </div>
            {confirming ? (
              <div
                className={styles.footer}
                role="alertdialog"
                aria-labelledby={`${titleId}-discard`}
              >
                <p id={`${titleId}-discard`} className={styles.discardQuestion}>
                  {discard?.question ?? 'Descartar o que você escreveu?'}
                </p>
                <Button ref={keepRef} variant="secondary" size="sm" onClick={keepWriting}>
                  {discard?.keep ?? 'Continuar escrevendo'}
                </Button>
                <Button variant="danger" size="sm" onClick={close}>
                  Descartar
                </Button>
              </div>
            ) : footer ? (
              <div className={styles.footer}>{footer}</div>
            ) : null}
          </DialogRequestClose.Provider>
        </DialogDepth.Provider>
      </div>
    </div>,
    document.body,
  );
}

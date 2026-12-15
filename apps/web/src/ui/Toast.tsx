import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { CSSProperties, ReactNode } from 'react';
import styles from './Toast.module.css';

export const TOAST_DURATION_MS = 4000;

export interface ToastOptions {
  /** Quanto tempo o aviso fica na tela. Padrão: `TOAST_DURATION_MS`. */
  durationMs?: number;
  /** Botão no aviso (ex.: `Desfazer`). Clicar fecha o aviso sem chamar `onExpire`. */
  action?: { label: string; onClick: () => void };
  /**
   * Chamado quando o aviso sai sem o botão ter sido clicado: no fim do tempo ou quando outro
   * aviso toma o lugar. É onde uma ação adiada acontece de fato.
   */
  onExpire?: () => void;
}

interface ToastContextValue {
  show: (text: string, options?: ToastOptions) => void;
}

interface Message extends ToastOptions {
  id: number;
  text: string;
  durationMs: number;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/**
 * Aviso embaixo, no centro, por 4 s. Um aviso novo troca o anterior. Com `action`, o aviso
 * mostra o botão e uma barra do tempo que resta; o tempo para enquanto o mouse ou o foco
 * estão nele.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<Message | null>(null);
  const [paused, setPaused] = useState(false);
  const counter = useRef(0);
  const current = useRef<Message | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const deadline = useRef(0);
  const remaining = useRef(0);

  /** Tira o aviso atual. Com `expire`, roda o `onExpire` dele (a ação adiada segue). */
  const settle = useCallback((expire: boolean) => {
    const settled = current.current;
    current.current = null;
    clearTimeout(timer.current);
    if (expire) settled?.onExpire?.();
  }, []);

  const startTimer = useCallback(
    (ms: number) => {
      clearTimeout(timer.current);
      deadline.current = Date.now() + ms;
      timer.current = setTimeout(() => {
        settle(true);
        setMessage(null);
      }, ms);
    },
    [settle],
  );

  const show = useCallback(
    (text: string, options: ToastOptions = {}) => {
      settle(true);
      counter.current += 1;
      const next: Message = {
        ...options,
        id: counter.current,
        text,
        durationMs: options.durationMs ?? TOAST_DURATION_MS,
      };
      current.current = next;
      setPaused(false);
      setMessage(next);
      startTimer(next.durationMs);
    },
    [settle, startTimer],
  );

  // Ao sair do app, a ação adiada não roda: o aviso some junto com a página.
  useEffect(() => () => clearTimeout(timer.current), []);

  const value = useMemo(() => ({ show }), [show]);

  function pause() {
    if (!current.current?.action || paused) return;
    clearTimeout(timer.current);
    remaining.current = Math.max(0, deadline.current - Date.now());
    setPaused(true);
  }

  function resume(event: React.FocusEvent | React.MouseEvent) {
    if (!current.current?.action || !paused) return;
    // O foco ainda está dentro do aviso (do texto para o botão): continua parado.
    if ('relatedTarget' in event && event.currentTarget.contains(event.relatedTarget as Node)) {
      return;
    }
    setPaused(false);
    startTimer(remaining.current);
  }

  function onAction() {
    const acted = current.current;
    settle(false);
    setMessage(null);
    acted?.action?.onClick();
  }

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className={styles.region}>
        {message ? (
          <div
            key={message.id}
            role="status"
            className={styles.toast}
            data-action={message.action ? 'true' : undefined}
            data-paused={paused ? 'true' : undefined}
            style={{ '--toast-duration': `${message.durationMs}ms` } as CSSProperties}
            onMouseEnter={pause}
            onMouseLeave={resume}
            onFocus={pause}
            onBlur={resume}
          >
            <span>{message.text}</span>
            {message.action ? (
              <button type="button" className={styles.action} onClick={onAction}>
                {message.action.label}
              </button>
            ) : null}
            {message.action ? <span className={styles.timer} aria-hidden="true" /> : null}
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}

// O hook mora junto do provedor, que é o único a publicar o contexto.
// oxlint-disable-next-line react/only-export-components
export function useToast(): ToastContextValue {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast precisa de um ToastProvider');
  return value;
}

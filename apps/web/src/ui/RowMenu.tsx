import { Check, ChevronUp, Ellipsis } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import styles from './RowMenu.module.css';

export interface RowMenuItem {
  label: string;
  onSelect: () => void;
  tone?: 'danger';
  /** Item atual (ex.: a situação já escolhida): `aria-current` e um visto. */
  current?: boolean;
  /** Item à vista mas bloqueado (ex.: relato parecido sem decisão): `aria-disabled`, sem ação. */
  disabled?: boolean;
}

export interface RowMenuProps {
  /** Nome da linha: o botão fica `Ações de {label}`. */
  label: string;
  items: RowMenuItem[];
  /** Nome inteiro do botão, quando não é o de uma linha (ex.: "Mais ações" num rodapé). */
  buttonLabel?: string;
  /** Rodapé grudado no fim da tela: o menu abre para cima e o botão tem 44 com borda. */
  placement?: 'down' | 'up';
  /** Mostra `buttonLabel` escrito no botão (ex.: "Outros caminhos"), em vez do `⋯` sozinho. */
  showLabel?: boolean;
}

/** Botão `⋯` que abre uma lista `role="menu"`. `Esc` e o clique fora fecham. */
export function RowMenu({
  label,
  items,
  buttonLabel,
  placement = 'down',
  showLabel = false,
}: RowMenuProps) {
  const written = showLabel && buttonLabel !== undefined;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!open) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const entries = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const index = entries.indexOf(document.activeElement as HTMLElement);
    const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
    entries[(next + entries.length) % entries.length]?.focus();
  }

  return (
    <div ref={rootRef} className={styles.root} onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        className={`${styles.trigger} ${placement === 'up' ? styles.triggerFooter : ''} ${
          written ? styles.triggerText : ''
        }`}
        aria-label={written ? undefined : (buttonLabel ?? `Ações de ${label}`)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((current) => !current);
        }}
      >
        {written ? (
          <>
            {buttonLabel}
            <ChevronUp size={16} aria-hidden="true" />
          </>
        ) : (
          <Ellipsis size={20} aria-hidden="true" />
        )}
      </button>
      {open ? (
        <ul
          id={menuId}
          role="menu"
          className={`${styles.menu} ${placement === 'up' ? styles.menuUp : ''} ${
            written ? styles.menuStart : ''
          }`}
        >
          {items.map((item) => (
            <li key={item.label} role="none">
              <button
                type="button"
                role="menuitem"
                aria-current={item.current ? 'true' : undefined}
                aria-disabled={item.disabled || undefined}
                className={`${styles.item} ${item.tone === 'danger' ? styles.danger : ''}`}
                onClick={(event) => {
                  event.stopPropagation();
                  if (item.disabled) return;
                  setOpen(false);
                  item.onSelect();
                }}
              >
                {item.label}
                {item.current ? <Check size={16} aria-hidden="true" /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

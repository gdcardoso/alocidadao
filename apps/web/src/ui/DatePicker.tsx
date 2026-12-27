import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { todayInSaoPaulo } from '../format/due-date';
import { useNow } from '../format/use-now';
import {
  clampDate,
  completeTyped,
  dayLabel,
  formatTyped,
  inRange,
  invalidDateMessage,
  maskTyped,
  monthTitle,
  monthWeeks,
  parseTyped,
  shiftDays,
  shiftMonths,
  WEEKDAY_NAMES,
} from './date-picker';
import styles from './DatePicker.module.css';

export interface DatePickerProps {
  /** `id` do campo de texto, para o `<label htmlFor>` de quem usa. */
  id?: string;
  /** `YYYY-MM-DD`, ou vazio. */
  value: string;
  /** Recebe `YYYY-MM-DD` quando a data fica completa, ou vazio quando o campo é apagado. */
  onChange: (value: string) => void;
  /** Dias fora de `[min, max]` aparecem apagados no calendário e não são escolhidos nele. */
  min?: string;
  max?: string;
  disabled?: boolean;
  /** Mostra "Limpar" no calendário (filtros, onde vazio quer dizer "qualquer data"). */
  clearable?: boolean;
  /** `sm`: 32 de altura, para a linha de filtros. */
  size?: 'md' | 'sm';
  /** Classe da caixa (largura). */
  className?: string;
  /** Nome do campo, para o botão do calendário ("Abrir calendário: Fim da vigência", A311). */
  label?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}

const WEEKDAY_INITIALS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const GAP = 4;

/**
 * Campo de data do painel (A245), no lugar do `<input type="date">`, que seguia a língua do
 * navegador ("mm/dd/yyyy") e abria um calendário diferente em cada um. Digita-se `dd/mm/aaaa`
 * (as barras entram sozinhas) ou escolhe-se no calendário do botão ao lado, que anda pelo
 * teclado: setas, Home/End na semana, PageUp/PageDown no mês (com Shift, no ano), Enter escolhe e
 * Esc fecha. O calendário fica sobre a página (posição fixa), sem ser cortado pela rolagem de
 * diálogos e gavetas.
 */
export function DatePicker({
  id,
  value,
  onChange,
  min,
  max,
  disabled = false,
  clearable = false,
  size = 'md',
  className,
  label,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: DatePickerProps) {
  const now = useNow();
  const today = todayInSaoPaulo(now);
  const fallbackId = useId();
  const inputId = id ?? fallbackId;
  const popoverId = useId();
  const titleId = useId();
  const errorId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLTableElement>(null);

  // O texto segue o valor de fora, menos enquanto a pessoa digita uma data ainda incompleta ou
  // deixou uma que não existe (aí `error` diz por quê, e o valor de fora não muda).
  const [shown, setShown] = useState<{ value: string; text: string; error?: string }>({
    value,
    text: formatTyped(value),
  });
  let text = shown.text;
  let error = shown.error;
  if (shown.value !== value) {
    text = formatTyped(value);
    error = undefined;
    setShown({ value, text });
  }

  const [open, setOpen] = useState(false);
  // Dia com o foco no calendário; o mês mostrado é o dele.
  const [focused, setFocused] = useState('');
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  function emit(next: string) {
    setShown({ value: next, text: formatTyped(next) });
    onChange(next);
  }

  function onType(raw: string) {
    const masked = maskTyped(raw);
    const parsed = parseTyped(masked);
    if (masked === '') {
      setShown({ value: '', text: '' });
      if (value !== '') onChange('');
      return;
    }
    if (parsed) {
      setShown({ value: parsed, text: masked });
      if (parsed !== value) onChange(parsed);
      return;
    }
    setShown({ value, text: masked });
  }

  /**
   * Saiu do campo com uma data pela metade ou que não existe: completa o ano quando dá ("15/12");
   * senão o texto fica, marcado, com o motivo embaixo. Antes ele sumia sem aviso (A290).
   */
  function onBlurText() {
    if (text === '' || parseTyped(text)) return;
    const completed = completeTyped(text, today);
    const parsed = parseTyped(completed);
    if (parsed) {
      setShown({ value: parsed, text: completed });
      if (parsed !== value) onChange(parsed);
      return;
    }
    setShown({ value, text, error: invalidDateMessage(text) });
  }

  function openCalendar() {
    setFocused(clampDate(value || today, min, max));
    setPosition(null);
    setOpen(true);
  }

  function closeCalendar(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) inputRef.current?.focus();
  }

  function choose(iso: string) {
    if (!inRange(iso, min, max)) return;
    emit(iso);
    closeCalendar(true);
  }

  // Posição: embaixo da caixa, ou em cima quando não cabe; nunca para fora da tela.
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const box = boxRef.current?.getBoundingClientRect();
      const popover = popoverRef.current;
      if (!box || !popover) return;
      const width = popover.offsetWidth;
      const height = popover.offsetHeight;
      const below = box.bottom + GAP;
      const above = box.top - GAP - height;
      // Dentro de um diálogo, embaixo só se couber nele: senão cobria o Cancelar do rodapé (A310).
      const frame = boxRef.current?.closest('[role="dialog"]')?.getBoundingClientRect();
      const floor = Math.min(window.innerHeight - 8, frame ? frame.bottom : Infinity);
      const fitsBelow = below + height <= floor;
      const fitsBelowInWindow = below + height <= window.innerHeight - 8;
      // Embaixo dentro do diálogo; senão em cima; senão embaixo do campo passando da borda do
      // diálogo (preso ao pé da tela, abria longe do campo; A318); sem lugar em nenhum (celular
      // baixo), preso ao pé da tela, para o "Hoje" não ficar de fora.
      const top = fitsBelow
        ? below
        : above >= 8
          ? above
          : fitsBelowInWindow
            ? below
            : Math.max(8, window.innerHeight - height - 8);
      const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8));
      setPosition({ top, left });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  // O foco acompanha o dia escolhido pelas setas, e entra no calendário assim que ele tem lugar
  // na tela (antes, invisível, não recebe foco).
  const placed = position !== null;
  useEffect(() => {
    if (!open || !placed || !focused) return;
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${focused}"]`)?.focus();
  }, [open, placed, focused]);

  // Clique fora fecha, sem roubar o foco de onde a pessoa clicou.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || boxRef.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  /** Com o calendário aberto, o Esc é dele, venha do campo, do botão ou de dentro. */
  function onRootKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!open || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    closeCalendar(true);
  }

  function onPopoverKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Tab') {
      // O Tab circula dentro do calendário enquanto ele está aberto.
      const items = [
        ...(popoverRef.current?.querySelectorAll<HTMLElement>('button:not([tabindex="-1"])') ?? []),
      ];
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  function onGridKeyDown(event: KeyboardEvent<HTMLTableElement>) {
    const moves: Record<string, () => string> = {
      ArrowLeft: () => shiftDays(focused, -1),
      ArrowRight: () => shiftDays(focused, 1),
      ArrowUp: () => shiftDays(focused, -7),
      ArrowDown: () => shiftDays(focused, 7),
      Home: () => shiftDays(focused, -new Date(`${focused}T00:00:00Z`).getUTCDay()),
      End: () => shiftDays(focused, 6 - new Date(`${focused}T00:00:00Z`).getUTCDay()),
      PageUp: () => shiftMonths(focused, event.shiftKey ? -12 : -1),
      PageDown: () => shiftMonths(focused, event.shiftKey ? 12 : 1),
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      event.stopPropagation();
      setFocused(move());
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      choose(focused);
    }
  }

  const weeks = open && focused ? monthWeeks(focused) : [];
  const todayAllowed = inRange(today, min, max);

  return (
    <div
      className={[styles.root, size === 'sm' ? styles.sm : null, className]
        .filter(Boolean)
        .join(' ')}
      // O diálogo em volta não fecha junto com o calendário (ver Dialog).
      data-own-escape={open ? '' : undefined}
      onKeyDown={onRootKeyDown}
    >
      <div ref={boxRef} className={styles.box} data-disabled={disabled || undefined}>
        <input
          ref={inputRef}
          id={inputId}
          className={styles.input}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder="dd/mm/aaaa"
          maxLength={10}
          value={text}
          disabled={disabled}
          aria-describedby={
            [describedBy, error ? errorId : null].filter(Boolean).join(' ') || undefined
          }
          aria-invalid={invalid || error ? true : undefined}
          onChange={(event) => onType(event.target.value)}
          onBlur={onBlurText}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && event.altKey) {
              event.preventDefault();
              openCalendar();
            }
          }}
        />
        <button
          ref={toggleRef}
          type="button"
          className={styles.toggle}
          aria-label={label ? `Abrir calendário: ${label}` : 'Abrir calendário'}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          disabled={disabled}
          onClick={() => (open ? closeCalendar(true) : openCalendar())}
        >
          <Calendar size={size === 'sm' ? 14 : 16} aria-hidden />
        </button>
      </div>
      {error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}

      {open ? (
        <div
          ref={popoverRef}
          id={popoverId}
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          className={styles.popover}
          style={
            position
              ? { top: position.top, left: position.left }
              : { top: 0, left: 0, visibility: 'hidden' }
          }
          onKeyDown={onPopoverKeyDown}
        >
          <div className={styles.header}>
            <button
              type="button"
              className={styles.nav}
              aria-label="Mês anterior"
              onClick={() => setFocused(shiftMonths(focused, -1))}
            >
              <ChevronLeft size={18} aria-hidden />
            </button>
            <h2 id={titleId} className={styles.title} aria-live="polite">
              {monthTitle(focused)}
            </h2>
            <button
              type="button"
              className={styles.nav}
              aria-label="Próximo mês"
              onClick={() => setFocused(shiftMonths(focused, 1))}
            >
              <ChevronRight size={18} aria-hidden />
            </button>
          </div>
          <table
            ref={gridRef}
            role="grid"
            aria-labelledby={titleId}
            className={styles.grid}
            onKeyDown={onGridKeyDown}
          >
            <thead>
              <tr>
                {WEEKDAY_INITIALS.map((initial, index) => (
                  <th key={WEEKDAY_NAMES[index]} scope="col" abbr={WEEKDAY_NAMES[index]}>
                    {initial}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week) => (
                <tr key={week.find(Boolean)}>
                  {week.map((day, index) =>
                    day ? (
                      <td key={day} role="gridcell" aria-selected={day === value}>
                        <button
                          type="button"
                          data-date={day}
                          className={styles.day}
                          tabIndex={day === focused ? 0 : -1}
                          aria-label={dayLabel(day)}
                          aria-current={day === today ? 'date' : undefined}
                          aria-disabled={!inRange(day, min, max) || undefined}
                          onClick={() => {
                            setFocused(day);
                            choose(day);
                          }}
                        >
                          {Number(day.slice(8))}
                        </button>
                      </td>
                    ) : (
                      <td key={`empty-${index}`} role="gridcell" aria-hidden />
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <div className={styles.footer}>
            {todayAllowed ? (
              <button type="button" className={styles.link} onClick={() => choose(today)}>
                Hoje
              </button>
            ) : (
              <span />
            )}
            {clearable && value ? (
              <button
                type="button"
                className={styles.link}
                onClick={() => {
                  emit('');
                  closeCalendar(true);
                }}
              >
                Limpar
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

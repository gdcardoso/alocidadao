import styles from './ShortcutsHint.module.css';

/** Dica do atalho de lista com gaveta (`useRowShortcuts`): a mesma em toda fila. */
export function ShortcutsHint() {
  return (
    <span className={styles.shortcuts}>
      <kbd>J</kbd> próxima · <kbd>K</kbd> anterior · <kbd>A</kbd> ação principal · <kbd>Esc</kbd>{' '}
      fecha o painel
    </span>
  );
}

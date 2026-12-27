import { Search } from 'lucide-react';
import styles from './Lists.module.css';

/**
 * Campo de busca na linha do título das filas, o mesmo de Todos os relatos e do Mapa: quem atende
 * uma ligação acha o protocolo sem trocar de tela (A324).
 */
export function QueueSearch({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className={styles.search}>
      <Search size={16} aria-hidden="true" className={styles.searchIcon} />
      <input
        type="search"
        aria-label="Buscar endereço ou protocolo"
        placeholder="Buscar endereço ou protocolo"
        className={styles.searchInput}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

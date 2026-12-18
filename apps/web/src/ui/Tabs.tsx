import { useRef } from 'react';
import { NavLink, useLocation } from 'react-router';
import styles from './Tabs.module.css';
import { useActiveTabInView } from './use-active-tab-in-view';

export interface TabsProps {
  items: { to: string; label: string; count?: number }[];
  /** Dentro do cabeçalho da página (sem a faixa própria). */
  inline?: boolean;
  /** Nome da navegação para o leitor de tela. */
  label?: string;
}

/** Abas da W6: links com a ativa em `primary` e sublinhado de 3; o número, quando há, vem ao lado. */
export function Tabs({ items, inline = false, label = 'Seções' }: TabsProps) {
  const ref = useRef<HTMLElement>(null);
  const location = useLocation();
  // No celular a faixa rola de lado: a aba ativa não fica cortada na borda.
  useActiveTabInView(ref, location.pathname + location.search);
  return (
    <nav ref={ref} className={`${styles.tabs} ${inline ? styles.inline : ''}`} aria-label={label}>
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end
          className={({ isActive }) => `${styles.tab} ${isActive ? styles.active : ''}`}
        >
          {item.label}
          {item.count ? <span className={styles.count}>{item.count}</span> : null}
        </NavLink>
      ))}
    </nav>
  );
}

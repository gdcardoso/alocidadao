import type { LucideIcon } from 'lucide-react';
import { useRef } from 'react';
import { NavLink, useLocation } from 'react-router';
import styles from './Tabs.module.css';
import { useActiveTabInView } from './use-active-tab-in-view';
import { useScrollEdges } from './use-scroll-edges';

export interface TabsProps {
  items: {
    to: string;
    label: string;
    /** Ícone pequeno antes do nome: o mesmo que aparece onde a aba é citada (o sino). */
    icon?: LucideIcon;
    count?: number;
    /** Como o leitor de tela lê o número: "3 ocorrências". Sem ele, só o número. */
    countLabel?: (count: number) => string;
  }[];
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
  // O esmaecido só do lado que tem abas escondidas; com todas à vista, nenhum.
  const edges = useScrollEdges(ref);
  const fade = [edges.left ? styles.moreLeft : '', edges.right ? styles.moreRight : '']
    .filter(Boolean)
    .join(' ');
  return (
    <nav
      ref={ref}
      className={`${styles.tabs} ${inline ? styles.inline : ''} ${fade}`}
      aria-label={label}
    >
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end
          className={({ isActive }) => `${styles.tab} ${isActive ? styles.active : ''}`}
        >
          {item.icon ? <item.icon size={16} className={styles.icon} aria-hidden="true" /> : null}
          {item.label}
          {item.count ? (
            <>
              <span className={styles.count} aria-hidden="true">
                {item.count}
              </span>
              {/* O leitor de tela ouve "Concessionária, 3 ocorrências", não "Concessionária3". */}
              <span className={styles.srOnly}>
                , {item.countLabel ? item.countLabel(item.count) : item.count}
              </span>
            </>
          ) : null}
        </NavLink>
      ))}
    </nav>
  );
}

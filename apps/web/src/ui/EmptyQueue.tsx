import type { PanelCounts } from '@alocidadao/shared';
import { ArrowRight, CircleCheck } from 'lucide-react';
import { Link } from 'react-router';
import { MENU_GROUPS } from '../shell/menu';
import { usePanel } from '../shell/use-panel';
import styles from './EmptyQueue.module.css';

export interface EmptyQueueProps {
  /** Fila desta tela: fica de fora das sugestões. */
  current: keyof PanelCounts;
  /** O que está vazio, em uma frase (ex.: `Nenhuma ocorrência nova.`). */
  text: string;
}

/**
 * Fila vazia: fecha o ciclo em verde ("Tudo em dia") e aponta para as outras filas que ainda
 * têm trabalho, com os mesmos números do menu.
 */
export function EmptyQueue({ current, text }: EmptyQueueProps) {
  const { counts, context } = usePanel();
  const next = MENU_GROUPS.flatMap((group) => group.items).filter((item) => {
    if (!item.counter || item.counter.key === current) return false;
    if (item.adminOnly && context.role !== 'tenant_admin') return false;
    return (counts?.[item.counter.key] ?? 0) > 0;
  });

  return (
    <section className={styles.empty} aria-labelledby="empty-queue-title">
      <span className={styles.mark} aria-hidden="true">
        <CircleCheck size={28} />
      </span>
      <h2 id="empty-queue-title" className={styles.title}>
        Tudo em dia
      </h2>
      <p className={styles.text}>{text}</p>
      {next.length > 0 ? (
        <div className={styles.next}>
          <p className={styles.nextLabel}>Ainda tem trabalho em</p>
          <ul className={styles.links}>
            {next.map((item) => (
              <li key={item.to}>
                <Link to={item.to} className={styles.link}>
                  <item.icon size={18} aria-hidden="true" />
                  <span>{item.label}</span>
                  <span className={styles.count}>{counts?.[item.counter!.key]}</span>
                  <ArrowRight size={16} aria-hidden="true" className={styles.arrow} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

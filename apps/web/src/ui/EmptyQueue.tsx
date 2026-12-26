import type { PanelCounts } from '@alocidadao/shared';
import { ArrowRight, CircleCheck, Inbox } from 'lucide-react';
import { Link } from 'react-router';
import { QUEUE_TABS } from '../shell/queue-tabs';
import { usePanel } from '../shell/use-panel';
import styles from './EmptyQueue.module.css';

export interface EmptyQueueProps {
  /** Fila desta tela: fica de fora das sugestões. */
  current: keyof PanelCounts;
  /** O que está vazio, em uma frase (ex.: `Nenhuma ocorrência nova.`). */
  text: string;
}

/**
 * Fila vazia. Com as outras filas também vazias, fecha o ciclo em verde ("Tudo em dia"). Com
 * trabalho em outra fila, diz só que esta está vazia, sem o verde (ele afirmava "tudo em dia"
 * ao lado de 15 atrasadas), e aponta para elas com os mesmos números do menu.
 */
export function EmptyQueue({ current, text }: EmptyQueueProps) {
  const { counts } = usePanel();
  const next = QUEUE_TABS.filter(
    (tab) => tab.counter !== current && !tab.waiting && (counts?.[tab.counter] ?? 0) > 0,
  );

  const allDone = next.length === 0;

  return (
    <section className={styles.empty} aria-labelledby="empty-queue-title">
      <span className={allDone ? styles.mark : styles.markNeutral} aria-hidden="true">
        {allDone ? <CircleCheck size={28} /> : <Inbox size={28} />}
      </span>
      <h2 id="empty-queue-title" className={styles.title}>
        {allDone ? 'Tudo em dia' : 'Nada nesta fila'}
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
                  <span>{item.longLabel}</span>
                  <span className={styles.count}>{counts?.[item.counter]}</span>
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

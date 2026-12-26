import { WORK_ORDER_STATUS_LABELS } from '@alocidadao/shared';
import type { Ref } from 'react';
import { Link } from 'react-router';
import { Badge } from '../ui/Badge';
import { workOrderTone } from '../ui/status-tone';
import { activeWorkTodo, type TeamActiveWork } from './team-errors';
import styles from './Teams.module.css';

export interface ActiveWorkRefusalProps {
  work: TeamActiveWork;
  /** O que a pessoa tentou: entra na frase ("antes de mover a equipe"). */
  action: 'mover' | 'desativar';
  /** Para o diálogo levar o foco à recusa quando ela aparece. */
  ref?: Ref<HTMLDivElement>;
}

/**
 * Recusa de mover ou desativar uma equipe com atividade em andamento (#23): quantas são, as mais
 * antigas (com link para a ocorrência) e o que fazer. Anunciada a quem usa leitor de tela.
 */
export function ActiveWorkRefusal({ work, action, ref }: ActiveWorkRefusalProps) {
  const one = work.count === 1;
  const todo = activeWorkTodo(work);
  return (
    <div ref={ref} tabIndex={-1} className={styles.refusal}>
      {/* Só o resumo é anunciado; a lista fica para quem quiser percorrer. */}
      <p className={styles.refusalText} role="alert">
        {one
          ? 'Esta equipe tem 1 atividade em andamento.'
          : `Esta equipe tem ${work.count} atividades em andamento.`}{' '}
        {todo
          ? `Antes de ${action} a equipe, ${todo}.`
          : `Conclua ou reatribua ${one ? 'essa atividade' : 'essas atividades'} antes de ${action} a equipe.`}
      </p>
      <ActiveWorkItems work={work} />
    </div>
  );
}

/** As atividades mais antigas, com link para a ocorrência, e quantas faltam. */
export function ActiveWorkItems({ work }: { work: TeamActiveWork }) {
  const rest = work.count - work.items.length;
  return (
    <>
      <ul className={styles.refusalList}>
        {work.items.map((item) => (
          <li key={item.occurrenceId}>
            <Link to={`/mapa?ocorrencia=${item.occurrenceId}`} className={styles.refusalLink}>
              {item.protocol || 'Sem protocolo'}
            </Link>{' '}
            · {item.title}
            {item.status ? (
              <>
                {' '}
                <Badge tone={workOrderTone(item.status)} size="sm">
                  {WORK_ORDER_STATUS_LABELS[item.status]}
                </Badge>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {rest > 0 ? (
        <p className={styles.refusalText}>
          {rest === 1 ? 'E mais 1 atividade.' : `E mais ${rest} atividades.`}
        </p>
      ) : null}
    </>
  );
}

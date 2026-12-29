import { ANONYMOUS_CITIZEN_LABEL, type CitizenReport } from '@alocidadao/shared';
import { ImageOff } from 'lucide-react';
import { formatDayMonth } from '../format/date';
import { CitizenAnswers } from '../occurrence/CitizenAnswers';
import styles from './CitizenReports.module.css';

export interface CitizenReportsProps {
  reports: CitizenReport[];
  /** Dica à direita do título (ex.: "para comparar"). */
  hint: string;
}

/**
 * O que os cidadãos relataram (texto, foto e data), para quem decide algo que eles vão ler:
 * publicar na Revisão, recusar no Impedimento.
 */
export function CitizenReports({ reports, hint }: CitizenReportsProps) {
  if (reports.length === 0) return null;
  return (
    <section className={styles.section}>
      <div className={styles.titleRow}>
        <h3 className={styles.title}>
          {reports.length === 1 ? 'O que o cidadão relatou' : 'O que os cidadãos relataram'}
        </h3>
        <span className={styles.hint}>{hint}</span>
      </div>
      <ul className={styles.reports}>
        {reports.map((report) => (
          <li key={report.protocol} className={styles.report}>
            {report.photoUrl ? (
              <img
                src={report.photoUrl}
                alt={`Foto do relato ${report.protocol}`}
                className={styles.thumb}
              />
            ) : (
              <span className={styles.noThumb}>
                <ImageOff size={18} aria-hidden="true" />
                sem foto
              </span>
            )}
            <span className={styles.text}>
              <span className={styles.description}>
                {report.description.trim() || 'O cidadão não escreveu descrição.'}
              </span>
              <span className={styles.meta}>
                {report.protocol} · {formatDayMonth(new Date(report.createdAt))}
                {report.anonymous ? ` · ${ANONYMOUS_CITIZEN_LABEL}` : null}
              </span>
              {/* O que o cidadão informou na abertura: quem reagenda ou publica vê o problema e o risco. */}
              {report.problem || report.answers.length > 0 ? (
                <CitizenAnswers answers={report.answers} problem={report.problem} />
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

import type { OccurrenceDetail } from '@alocidadao/shared';
import { Send } from 'lucide-react';
import { formatDateTime } from '../format/date';
import styles from './PublicationCard.module.css';
import { ReportThumb } from './ReportThumb';

/**
 * O que quem relatou recebeu na conclusão: o texto e as fotos publicadas na Revisão. Na gaveta de
 * uma ocorrência concluída, é o que o gestor consulta para responder a uma contestação.
 */
export function PublicationCard({
  publication,
}: {
  publication: NonNullable<OccurrenceDetail['publication']>;
}) {
  return (
    <section className={styles.card} aria-labelledby="publication-title">
      <h3 id="publication-title" className={styles.title}>
        <Send size={16} aria-hidden="true" />O que quem relatou recebeu
      </h3>
      <p className={styles.meta}>
        {[`Publicado em ${formatDateTime(new Date(publication.publishedAt))}`, publication.teamName]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className={styles.note}>{publication.publicNote ?? 'Publicado sem texto.'}</p>
      {publication.photoUrls.length > 0 ? (
        <ul className={styles.photos} aria-label="Fotos publicadas">
          {publication.photoUrls.map((url, index) => (
            <li key={url}>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                aria-label={`Foto publicada ${index + 1}`}
              >
                {/* Foto que não carrega vira o ícone "Foto indisponível", como nos relatos. */}
                <ReportThumb url={url} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.meta}>Nenhuma foto publicada.</p>
      )}
    </section>
  );
}

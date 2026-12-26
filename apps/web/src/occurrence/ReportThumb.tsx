import { ImageIcon, ImageOff } from 'lucide-react';
import { useState } from 'react';
import styles from './PointPanel.module.css';

/**
 * Miniatura da foto do relato. Sem foto, o ícone de imagem; com foto que não carrega, o ícone de
 * imagem cortada e o nome "Foto indisponível" (antes era um quadrado cinza vazio, que parecia
 * carregando para sempre).
 */
export function ReportThumb({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    return <img className={styles.thumb} src={url} alt="" onError={() => setFailed(true)} />;
  }
  if (url) {
    return (
      <span
        className={`${styles.thumb} ${styles.thumbEmpty}`}
        role="img"
        aria-label="Foto indisponível"
      >
        <ImageOff size={20} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className={`${styles.thumb} ${styles.thumbEmpty}`} aria-hidden="true">
      <ImageIcon size={20} />
    </span>
  );
}

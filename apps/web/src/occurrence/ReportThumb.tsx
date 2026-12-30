import { ImageIcon, ImageOff } from 'lucide-react';
import { useState } from 'react';
import styles from './PointPanel.module.css';

/**
 * Miniatura da foto do relato. Sem foto, o ícone de imagem; com foto que não carrega, o ícone de
 * imagem cortada e o nome "Foto indisponível" (antes era um quadrado cinza vazio, que parecia
 * carregando para sempre).
 */
export function ReportThumb({ url, large = false }: { url: string | null; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  const size = large ? `${styles.thumb} ${styles.thumbLarge}` : styles.thumb;
  if (url && !failed) {
    const image = <img className={size} src={url} alt="" onError={() => setFailed(true)} />;
    // Na tela cheia, a foto abre no tamanho original em outra aba (para ler placa, número).
    return large ? (
      <a
        className={styles.photoLink}
        href={url}
        target="_blank"
        rel="noreferrer"
        aria-label="Abrir a foto em tamanho real"
      >
        {image}
      </a>
    ) : (
      image
    );
  }
  if (url) {
    return (
      <span className={`${size} ${styles.thumbEmpty}`} role="img" aria-label="Foto indisponível">
        <ImageOff size={20} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className={`${size} ${styles.thumbEmpty}`} aria-hidden="true">
      <ImageIcon size={20} />
    </span>
  );
}

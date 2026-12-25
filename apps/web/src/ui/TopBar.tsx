import { ArrowLeft, SlidersHorizontal } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { CardMeta } from './CardMeta';
import styles from './TopBar.module.css';

export interface TopBarProps {
  title: string;
  subtitle?: ReactNode;
  /**
   * Versão curta do subtítulo para o celular baixo (até 700 de altura), com o que importa (as
   * atrasadas, a instrução da aba). O leitor de tela segue lendo o subtítulo inteiro.
   */
  subtitleShort?: string;
  /** Botão à direita do título. */
  actions?: ReactNode;
  /**
   * Ação principal curta que fica na linha do título também no celular (onde `actions` desce
   * para a linha de baixo). No desktop, vai depois de `actions`, à direita.
   */
  titleAction?: ReactNode;
  /** Linha de filtros (W1/W2/W5). Com ela, a barra fica na variante "com filtros". */
  filters?: ReactNode;
  /** Seta de voltar à esquerda do título (P2). */
  onBack?: () => void;
  /** Abas entre o título e os filtros ("Minha fila"). */
  tabs?: ReactNode;
  /**
   * Quantos filtros estão ativos. Com o valor, no celular os filtros recolhem num botão
   * "Filtros (n)" para o conteúdo (o mapa) caber na primeira tela.
   */
  activeFilters?: number;
  /**
   * O que está ativo, ao lado do botão recolhido ("Com a equipe · Iluminação"): só o número não
   * diz qual recorte a lista mostra.
   */
  activeSummary?: string;
}

/**
 * Subtítulo em texto com " · " vira `CardMeta`: cada parte quebra inteira e o "·" nunca fica
 * pendurado no fim da linha ("…das suas secretarias · / 8 atrasadas").
 */
function subtitleContent(subtitle: ReactNode): ReactNode {
  return typeof subtitle === 'string' && subtitle.includes(' · ') ? (
    <CardMeta items={subtitle.split(' · ')} />
  ) : (
    subtitle
  );
}

/**
 * Barra superior em três variantes do Pencil:
 * - com `filters`: título + ação, e a linha de filtros embaixo;
 * - só `actions`: título e botão na mesma linha (W6/W7);
 * - nenhum dos dois: simples (W3/W4).
 */
export function TopBar({
  title,
  subtitle,
  subtitleShort,
  actions,
  titleAction,
  filters,
  onBack,
  tabs,
  activeFilters,
  activeSummary,
}: TopBarProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const summaryId = useId();
  const collapsible = activeFilters !== undefined;
  // No celular baixo o subtítulo fica numa linha: o texto com " · " entra ali como frase corrida,
  // com uma reticência só no fim (o `CardMeta` encolheria cada parte). O leitor de tela segue
  // ouvindo o subtítulo inteiro. Subtítulo que já é `CardMeta` (ReactNode) quebra em linhas.
  const shortText =
    subtitleShort ??
    (typeof subtitle === 'string' && subtitle.includes(' · ') ? subtitle : undefined);
  const titleBlock = (
    <div className={styles.titles}>
      <h1 className={styles.title}>{title}</h1>
      {subtitle ? (
        <p className={styles.subtitle}>
          {shortText ? (
            <>
              <span className={styles.subtitleFull}>{subtitleContent(subtitle)}</span>
              <span className={styles.subtitleShort} aria-hidden="true">
                {shortText}
              </span>
            </>
          ) : (
            subtitleContent(subtitle)
          )}
        </p>
      ) : null}
    </div>
  );
  const titles = titleAction ? (
    <div className={styles.titleLine}>
      {titleBlock}
      <div className={styles.titleAction}>{titleAction}</div>
    </div>
  ) : (
    titleBlock
  );

  if (onBack) {
    return (
      <header className={`${styles.bar} ${styles.withAction}`}>
        <button type="button" className={styles.back} aria-label="Voltar" onClick={onBack}>
          <ArrowLeft size={18} aria-hidden />
        </button>
        {titles}
        {actions}
      </header>
    );
  }
  if (filters || tabs) {
    return (
      <header className={`${styles.bar} ${styles.withFilters} ${tabs ? styles.withTabs : ''}`}>
        <div className={styles.row}>
          {titles}
          {actions}
        </div>
        {tabs}
        {collapsible ? (
          <div className={styles.filtersBar}>
            <button
              type="button"
              className={styles.filtersToggle}
              aria-expanded={filtersOpen}
              aria-controls={filtersId}
              aria-describedby={activeSummary && !filtersOpen ? summaryId : undefined}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              {activeFilters ? `Filtros (${activeFilters})` : 'Filtros'}
            </button>
            {activeSummary && !filtersOpen ? (
              <span id={summaryId} className={styles.filtersSummary}>
                {activeSummary}
              </span>
            ) : null}
          </div>
        ) : null}
        {filters ? (
          <div
            id={filtersId}
            className={styles.filters}
            data-collapsible={collapsible ? 'true' : undefined}
            data-open={filtersOpen ? 'true' : undefined}
          >
            {filters}
          </div>
        ) : null}
      </header>
    );
  }
  if (actions) {
    return (
      <header className={`${styles.bar} ${styles.withAction}`}>
        {titles}
        {actions}
      </header>
    );
  }
  return <header className={`${styles.bar} ${styles.simple}`}>{titles}</header>;
}

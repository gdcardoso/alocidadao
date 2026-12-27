import { lazy, Suspense } from 'react';
import type { SelectionMapProps } from './SelectionMapView';
import styles from './SelectionMap.module.css';

export type { SelectionMapProps } from './SelectionMapView';

/** O maplibre (o maior pedaço do pacote) só desce quando um mapa de seleção aparece (A02). */
const SelectionMapView = lazy(() =>
  import('./SelectionMapView').then((module) => ({ default: module.SelectionMap })),
);

/** Mapa de seleção (triagem, roteiros), carregado sob demanda; a moldura guarda o lugar. */
export function SelectionMap(props: SelectionMapProps) {
  const frame = props.className ? `${styles.frame} ${props.className}` : styles.frame;
  return (
    <Suspense fallback={<div className={frame} aria-busy="true" aria-label={props.label} />}>
      <SelectionMapView {...props} />
    </Suspense>
  );
}

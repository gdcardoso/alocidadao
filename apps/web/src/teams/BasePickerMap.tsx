import { lazy, Suspense } from 'react';
import type { BasePickerMapProps } from './BasePickerMapView';
import styles from './Teams.module.css';

export type { BasePickerMapProps } from './BasePickerMapView';

/** O maplibre só desce quando o mapa da base aparece (A02). */
const BasePickerMapView = lazy(() =>
  import('./BasePickerMapView').then((module) => ({ default: module.BasePickerMap })),
);

/** Mapa para marcar a base da equipe, carregado sob demanda; a caixa guarda o lugar. */
export function BasePickerMap(props: BasePickerMapProps) {
  return (
    <Suspense fallback={<div className={styles.map} aria-busy="true" aria-label="Mapa da base" />}>
      <BasePickerMapView {...props} />
    </Suspense>
  );
}

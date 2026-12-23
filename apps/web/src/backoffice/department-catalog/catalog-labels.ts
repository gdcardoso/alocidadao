import type { DepartmentCatalogOrigin } from '@alocidadao/shared';

/** "1 prefeitura" ou "3 prefeituras". */
export function tenantCountLabel(count: number): string {
  return count === 1 ? '1 prefeitura' : `${count} prefeituras`;
}

/** "Nenhuma secretaria marcada", "1 secretaria marcada", "3 secretarias marcadas". */
export function selectedCountLabel(count: number): string {
  if (count === 0) return 'Nenhuma secretaria marcada';
  return count === 1 ? '1 secretaria marcada' : `${count} secretarias marcadas`;
}

/** Como a entrada chegou ao catálogo. */
export const ORIGIN_LABELS: Record<DepartmentCatalogOrigin, string> = {
  base: 'Lista base',
  migration: 'Migração',
  created: 'Criada pela equipe',
};

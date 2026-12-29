import { ZONE_LABELS, type Zone } from '@alocidadao/shared';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export const activityCountLabel = (count: number) => plural(count, 'atividade', 'atividades');
export const tenantCountLabel = (count: number) => plural(count, 'prefeitura', 'prefeituras');
export const requestCountLabel = (count: number) =>
  plural(count, 'solicitação aberta', 'solicitações abertas');
export const problemCountLabel = (count: number) => plural(count, 'problema', 'problemas');
export const fieldCountLabel = (count: number) => plural(count, 'campo extra', 'campos extras');

/** "Urbana", "Rural": o selo curto da lista (o nome inteiro fica em `ZONE_LABELS`). */
export const ZONE_SHORT: Record<Zone, string> = { urban: 'Urbana', rural: 'Rural' };

export function zonesText(zones: readonly Zone[]): string {
  return zones.map((zone) => ZONE_LABELS[zone]).join(' e ');
}

/** Valor de `?aba=` de cada aba da página Atividades (a primeira não leva parâmetro). */
export const CATALOG_TABS = [
  { key: 'activities', param: null, label: 'Atividades' },
  { key: 'problems', param: 'problemas', label: 'Problemas' },
  { key: 'forms', param: 'formularios', label: 'Formulários' },
  { key: 'groups', param: 'categorias', label: 'Categorias internas' },
] as const;
export type CatalogTab = (typeof CATALOG_TABS)[number]['key'];

export function catalogTabFrom(param: string | null): CatalogTab {
  return CATALOG_TABS.find((tab) => tab.param === param)?.key ?? 'activities';
}

export function catalogTabHref(tab: CatalogTab): string {
  const param = CATALOG_TABS.find((item) => item.key === tab)?.param;
  return param ? `/backoffice/atividades?aba=${param}` : '/backoffice/atividades';
}

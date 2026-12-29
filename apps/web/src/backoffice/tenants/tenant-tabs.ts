import type { TenantDetail } from '@alocidadao/shared';

export type TenantTab =
  | 'overview'
  | 'contract'
  | 'teams'
  | 'managers'
  | 'stations'
  | 'workflows'
  | 'categories'
  | 'parameters'
  | 'citizens'
  | 'audit';

export interface TenantTabDef {
  key: TenantTab;
  /** Valor de `?aba=`; `null` na Visão geral, que não leva parâmetro. */
  param: string | null;
  label: string;
  /** Só o admin da equipe interna vê a aba. */
  adminOnly: boolean;
}

export const TENANT_TABS: readonly TenantTabDef[] = [
  { key: 'overview', param: null, label: 'Visão geral', adminOnly: false },
  { key: 'contract', param: 'contrato', label: 'Dados e contrato', adminOnly: false },
  { key: 'teams', param: 'equipes', label: 'Equipes e agentes', adminOnly: false },
  { key: 'managers', param: 'gestores', label: 'Gestores', adminOnly: false },
  { key: 'stations', param: 'postos', label: 'Secretarias', adminOnly: false },
  { key: 'workflows', param: 'workflows', label: 'Workflows', adminOnly: false },
  { key: 'categories', param: 'atividades', label: 'Atividades', adminOnly: false },
  { key: 'parameters', param: 'parametros', label: 'Parâmetros', adminOnly: false },
  { key: 'citizens', param: 'cidadaos', label: 'Cidadãos', adminOnly: false },
  { key: 'audit', param: 'auditoria', label: 'Auditoria', adminOnly: true },
];

/**
 * As 10 abas em 5 grupos (A229): no topo, só os grupos; dentro de Pessoas e Configuração, uma
 * segunda linha com as abas. Os endereços (`?aba=`) não mudam: links antigos continuam valendo.
 */
export interface TenantTabGroup {
  key: string;
  label: string;
  tabs: readonly TenantTab[];
}

export const TENANT_TAB_GROUPS: readonly TenantTabGroup[] = [
  { key: 'overview', label: 'Visão geral', tabs: ['overview'] },
  { key: 'contract', label: 'Dados e contrato', tabs: ['contract'] },
  { key: 'people', label: 'Pessoas', tabs: ['teams', 'managers', 'citizens'] },
  {
    key: 'setup',
    label: 'Configuração',
    tabs: ['stations', 'categories', 'workflows', 'parameters'],
  },
  { key: 'audit', label: 'Auditoria', tabs: ['audit'] },
];

/** Aba escolhida por `?aba=`; sem parâmetro (ou com valor desconhecido) é a Visão geral. */
export function tabFromSearch(params: URLSearchParams): TenantTab {
  // `?aba=categorias` é o endereço antigo da aba Atividades: links salvos continuam valendo.
  const raw = params.get('aba');
  const param = raw === 'categorias' ? 'atividades' : raw;
  return TENANT_TABS.find((tab) => tab.param !== null && tab.param === param)?.key ?? 'overview';
}

/** Link da aba dentro da P3 (a Visão geral fica sem parâmetro). */
export function tabSearch(tab: TenantTab): string {
  const param = TENANT_TABS.find((def) => def.key === tab)?.param;
  return param ? `?aba=${param}` : '';
}

/** Propriedades de toda aba da P3 além da Visão geral. */
export interface TenantTabProps {
  tenant: TenantDetail;
  /** Admin da equipe interna: edita; o suporte só consulta. */
  isAdmin: boolean;
}

/** Abas só leitura: levam ao painel da prefeitura (modo suporte) no caminho dado. */
export interface ReadOnlyTabProps extends TenantTabProps {
  onOpenPanel: (path: string) => void;
}

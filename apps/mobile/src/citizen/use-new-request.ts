import type { CategoryOption, GeoPoint, LocateResponse, Zone } from '@alocidadao/shared';
import { usePreventRemove } from 'expo-router';
import { createContext, use } from 'react';
import type { OutboxMunicipality } from '../offline/outbox';
import { hasDraftData, type LocationPhase, type NewRequestDraft } from './new-request';

export type CategoriesState =
  { phase: 'loading' } | { phase: 'ready'; list: CategoryOption[] } | { phase: 'missing' };

export type LocateServed = Extract<LocateResponse, { status: 'served' }>;

export interface NewRequestState {
  draft: NewRequestDraft;
  locationPhase: LocationPhase;
  /** Ponto cuja busca de endereço já terminou (com ou sem endereço). */
  addressLookedUp: GeoPoint | null;
  categories: CategoriesState;
  /** Aba de zona escolhida pelo cidadão; `null` até ele tocar numa. */
  zone: Zone | null;
  /** Aviso do passo 1 (ex.: a atividade deixou de estar disponível no envio). */
  notice: string | null;
  /** Saída já decidida: libera o descarte sem confirmação até a navegação acontecer. */
  exiting: boolean;
}

export interface NewRequestActions {
  setDraft(update: (d: NewRequestDraft) => NewRequestDraft): void;
  /** Trocar de atividade troca o formulário: só fica o que ainda vale. */
  chooseActivity(category: CategoryOption): void;
  setZone(zone: Zone): void;
  setNotice(notice: string | null): void;
  retryLocate(): Promise<void>;
  /** Volta do ajuste no mapa: o ponto novo, com o endereço buscado de novo. */
  setLocation(point: GeoPoint): void;
  /** A grade passa a ser a da prefeitura que o `locate` achou (e fica guardada para sem rede). */
  showServed(served: LocateServed): void;
  /** Sai da Nova sem pedir confirmação: `go` navega para fora da pilha inteira. */
  leave(go: () => void): void;
  goNotServed(municipality: OutboxMunicipality | null): void;
  /** Fechar (X / Cancelar) em qualquer passo: com rascunho, pede confirmação; sai da pilha inteira. */
  close(): void;
  /**
   * Saída bloqueada pelo rascunho: abre a confirmação e, ao descartar, repete a ação (`null`:
   * veio do Fechar, e descartar só sai da Nova).
   */
  askDiscard(action: BlockedAction | null): void;
}

/** Ação de navegação que a confirmação do descarte segurou. */
export type BlockedAction = Parameters<
  NonNullable<Parameters<typeof usePreventRemove>[1]>
>[0]['data']['action'];

export const NewRequestStateContext = createContext<NewRequestState | null>(null);
export const NewRequestActionsContext = createContext<NewRequestActions | null>(null);

/** Estado da Nova; só dentro da pilha `nova/`. */
export function useNewRequestState(): NewRequestState {
  const state = use(NewRequestStateContext);
  if (!state) throw new Error('useNewRequestState fora do NewRequestProvider');
  return state;
}

/** Ações da Nova, estáveis: quem só dispara ações não renderiza a cada letra da observação. */
export function useNewRequestActions(): NewRequestActions {
  const actions = use(NewRequestActionsContext);
  if (!actions) throw new Error('useNewRequestActions fora do NewRequestProvider');
  return actions;
}

/** Estado e ações juntos, para as telas da pilha. */
export function useNewRequest(): NewRequestState & NewRequestActions {
  return { ...useNewRequestState(), ...useNewRequestActions() };
}

/**
 * Só o passo 1 (a base da pilha `nova/`) chama: com rascunho, sair da Nova (voltar do sistema,
 * gesto, troca de rota, mesmo disparada de um passo acima) pede confirmação. Voltar do passo 2 ao
 * 1 não remove a base e não pergunta nada.
 */
export function useDiscardGuard(): void {
  const { draft, exiting } = useNewRequestState();
  const { askDiscard } = useNewRequestActions();
  usePreventRemove(hasDraftData(draft) && !exiting, ({ data }) => askDiscard(data.action));
}

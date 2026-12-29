import type { GeoPoint } from '@alocidadao/shared';
import * as Location from 'expo-location';
import { toAccuracyM } from './location-accuracy';

export const LOCATION_TIMEOUT_MS = 15_000;
/** Posição já lida pelo aparelho que ainda serve para marcar o problema: 1 min e até 50 m. */
const RECENT_MAX_AGE_MS = 60_000;
const RECENT_MAX_ACCURACY_M = 50;

export type CurrentPoint =
  { point: GeoPoint; accuracyM: number | null } | { error: 'permission_denied' | 'unavailable' };

/**
 * A tela do Google ("Precisão de localização") já foi recusada nesta abertura do app. Ela tira o
 * app da frente e, ao voltar, a lista do agente atualizava e pedia de novo, sem fim (M01).
 */
let settingsDialogDeclined = false;

/**
 * Posição atual com precisão alta. No Android, o pedido pode abrir a tela do Google para ligar a
 * "Precisão de localização"; recusada (ou desligada), a leitura falhava mesmo com o GPS
 * funcionando e a pessoa não conseguia abrir a solicitação (M01). Na falha, usa a última posição
 * recente do aparelho ou lê de novo só com os sensores já ligados, sem a tela.
 */
async function readPosition(askSettings: boolean): Promise<Location.LocationObject> {
  if (askSettings && !settingsDialogDeclined) {
    try {
      return await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    } catch {
      settingsDialogDeclined = true;
    }
  }
  const recent = await Location.getLastKnownPositionAsync({
    maxAge: RECENT_MAX_AGE_MS,
    requiredAccuracy: RECENT_MAX_ACCURACY_M,
  });
  return (
    recent ??
    Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.High,
      mayShowUserSettingsDialog: false,
    })
  );
}

/**
 * Adaptador nativo: pede a permissão e lê a posição atual, com limite de 15 s. `askSettings`
 * falso nunca abre a tela do Google: para leituras de fundo, como a distância na lista do agente.
 */
export async function getCurrentPoint({
  askSettings = true,
}: { askSettings?: boolean } = {}): Promise<CurrentPoint> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return { error: 'permission_denied' };
    const position = await Promise.race([
      readPosition(askSettings),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), LOCATION_TIMEOUT_MS);
      }),
    ]);
    if (position === null) return { error: 'unavailable' };
    return {
      point: { lat: position.coords.latitude, lng: position.coords.longitude },
      accuracyM: toAccuracyM(position.coords.accuracy),
    };
  } catch {
    return { error: 'unavailable' };
  } finally {
    // O GPS respondeu antes: o temporizador não fica pendurado.
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Posição boa o bastante para a distância na lista: até 5 min e 200 m. */
const ROUGH_MAX_AGE_MS = 5 * 60_000;
const ROUGH_MAX_ACCURACY_M = 200;

/**
 * Posição para mostrar distâncias (lista do agente): a última do aparelho, se recente, ou uma
 * leitura em precisão equilibrada. A lista atualiza a cada volta ao app, e ligar o GPS em alta
 * precisão a cada vez gastava bateria no campo (P7). Nunca abre a tela do Google.
 */
export async function getRoughPoint(): Promise<CurrentPoint> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return { error: 'permission_denied' };
    const recent = await Location.getLastKnownPositionAsync({
      maxAge: ROUGH_MAX_AGE_MS,
      requiredAccuracy: ROUGH_MAX_ACCURACY_M,
    });
    const position =
      recent ??
      (await Promise.race([
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
          mayShowUserSettingsDialog: false,
        }),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), LOCATION_TIMEOUT_MS);
        }),
      ]));
    if (position === null) return { error: 'unavailable' };
    return {
      point: { lat: position.coords.latitude, lng: position.coords.longitude },
      accuracyM: toAccuracyM(position.coords.accuracy),
    };
  } catch {
    return { error: 'unavailable' };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Última posição conhecida do aparelho, sem pedir permissão nem esperar o GPS; `null` sem ela. */
export async function getLastKnownPoint(): Promise<GeoPoint | null> {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) return null;
    const position = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
    return position ? { lat: position.coords.latitude, lng: position.coords.longitude } : null;
  } catch {
    return null;
  }
}

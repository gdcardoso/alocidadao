import { CLUSTER_RADIUS_MAX_M } from '@alocidadao/shared';

/** Mensagem do campo, ou `null` quando o valor é um raio válido (inteiro de 1 a 500). */
export function clusterRadiusError(value: string): string | null {
  if (value.trim() === '') return 'Informe o raio em metros.';
  const meters = Number(value);
  if (!Number.isInteger(meters) || meters < 1 || meters > CLUSTER_RADIUS_MAX_M) {
    return `Use um número inteiro de 1 a ${CLUSTER_RADIUS_MAX_M} metros.`;
  }
  return null;
}

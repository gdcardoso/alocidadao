import { useState } from 'react';

/**
 * "Atribuição liberada" (#50): o texto da região viva quando o bloqueio cai com a tela aberta
 * (juntou ou marcou "É outro problema"). Abrir já liberado não anuncia nada.
 */
export function useReleaseAnnouncement(blocked: boolean | undefined): string {
  const [previous, setPrevious] = useState(blocked);
  const [message, setMessage] = useState('');
  // Ajuste de estado durante a renderização: só reage à virada de bloqueado para liberado.
  if (blocked !== previous) {
    setPrevious(blocked);
    setMessage(previous === true && blocked === false ? 'Atribuição liberada' : '');
  }
  return message;
}

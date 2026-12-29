import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Lê `message` no leitor de tela do iOS quando ela aparece ou muda. No Android quem lê é a
 * região viva (`accessibilityLiveRegion`), que o VoiceOver não conhece: sem isso, erros e avisos
 * passavam em silêncio no iPhone (audit A1). Mensagem vazia não é lida.
 */
export function useAnnounce(message: string | null | undefined): void {
  const last = useRef<string | null>(null);
  useEffect(() => {
    const current = message?.trim() ? message : null;
    if (Platform.OS === 'ios' && current && current !== last.current) {
      AccessibilityInfo.announceForAccessibility(current);
    }
    last.current = current;
  }, [message]);
}

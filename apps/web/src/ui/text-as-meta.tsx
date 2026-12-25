import type { ReactNode } from 'react';
import { CardMeta } from './CardMeta';

/**
 * Subtítulo em texto com " · " vira `CardMeta`: cada parte quebra inteira e o "·" nunca fica
 * pendurado no fim da linha ("…das suas secretarias · / 8 atrasadas"). Vale para o `TopBar` e
 * para o `Dialog`. Em `wrap`: a frase longa quebra em linhas, não corta.
 */
export function textAsMeta(subtitle: ReactNode): ReactNode {
  return typeof subtitle === 'string' && subtitle.includes(' · ') ? (
    <CardMeta wrap items={subtitle.split(' · ')} />
  ) : (
    subtitle
  );
}

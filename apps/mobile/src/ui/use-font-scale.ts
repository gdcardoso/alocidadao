import { useEffect, useState } from 'react';
import { AppState, Dimensions, PixelRatio } from 'react-native';

/**
 * A partir desta escala de fonte do sistema, a Nova muda de leiaute (grade em 2 colunas, pílula do
 * local fora da foto). O degrau do Android é 1,3 (depois de 1,15), mas chega como 1,2999…: o limite
 * fica entre os dois.
 */
export const LARGE_FONT_SCALE = 1.25;

/**
 * Escala de fonte do sistema, atualizada. No Android a tela trata sozinha a mudança de fonte
 * (`fontScale` no manifesto, para não perder o rascunho da Nova), e aí o `useWindowDimensions`
 * pode não avisar. A pessoa muda a fonte nas Configurações, então o app sempre volta a ficar
 * ativo depois: é aí que a escala é relida.
 */
export function useFontScale(): number {
  const [scale, setScale] = useState(PixelRatio.getFontScale);
  useEffect(() => {
    const read = () => setScale(PixelRatio.getFontScale());
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') read();
    });
    const dimensions = Dimensions.addEventListener('change', read);
    return () => {
      appState.remove();
      dimensions.remove();
    };
  }, []);
  return scale;
}

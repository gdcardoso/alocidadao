import { useEffect, useState } from 'react';
import { AppState, Dimensions, PixelRatio } from 'react-native';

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

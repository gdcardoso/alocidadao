import { Platform } from 'react-native';

/**
 * Espaço que a lista deixa no fim para o último cartão não ficar embaixo da ação Nova
 * (`NewRequestAction`): Android, FAB de 56 + margem de 16 + folga de 16; iOS, botão de 52 +
 * margem de 12 + folga de 16.
 */
export const NEW_REQUEST_ACTION_SPACE = Platform.OS === 'ios' ? 80 : 88;

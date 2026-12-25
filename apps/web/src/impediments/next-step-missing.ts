import { PHOTO_FAILED } from '../occurrence/photo-upload';

/**
 * Campo só vazio é o próximo passo (cinza); o âmbar fica para o que foi preenchido e não serve
 * (texto curto demais, foto que falhou).
 */
export const isNextStep = (text: string) =>
  text !== PHOTO_FAILED && !text.startsWith('Escreva pelo menos');

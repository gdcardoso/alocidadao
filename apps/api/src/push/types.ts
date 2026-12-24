export interface PushMessage {
  title: string;
  body: string;
  data: Record<string, string>;
  /** Imagem da notificação (só Android, pelo FCM): link temporário da foto do serviço (#11). */
  imageUrl?: string;
}

export type PushResult =
  { kind: 'sent' } | { kind: 'invalid_token' } | { kind: 'retry'; reason: string };

export interface PushSender {
  send(token: string, message: PushMessage): Promise<PushResult>;
}

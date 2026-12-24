import { COMPLETION_OPEN_LABEL, COMPLETION_PHOTO_ALT, completionEmail } from '@alocidadao/shared';
import type { FastifyBaseLogger } from 'fastify';
import { button, escapeHtml, layout } from './layout.js';

/** Imagem embutida no corpo: o HTML a referencia por `cid:<contentId>`. */
export interface EmailAttachment {
  filename: string;
  content: Uint8Array;
  contentType: string;
  contentId: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  /** Versão em HTML; o texto continua indo junto, para quem não mostra HTML. */
  html?: string;
  /** Nome de exibição do remetente; o endereço continua o de `EMAIL_FROM`. */
  fromName?: string;
  /** Imagens embutidas no HTML (Resend: `attachments[].content_id`). */
  attachments?: EmailAttachment[];
}

export interface EmailSender {
  send(msg: EmailMessage): Promise<void>;
}

/** Só fora de produção: a mensagem (com o código) sai no log da API. */
export function createLogEmailSender(log: FastifyBaseLogger): EmailSender {
  return {
    send: async ({ attachments, ...msg }) => {
      // Os bytes dos anexos não vão para o log: só o nome e o tamanho.
      const files = attachments?.map((a) => ({ filename: a.filename, bytes: a.content.length }));
      log.info(files ? { ...msg, attachments: files } : msg, 'E-mail (log, sem provedor)');
    },
  };
}

/** Nome de exibição entre aspas (RFC 5322), com `\` e `"` escapados, se tiver caractere especial. */
function displayName(name: string): string {
  return /[,;<>"()@:[\]\\]/.test(name) ? `"${name.replace(/[\\"]/g, '\\$&')}"` : name;
}

/** Envio pelo Resend (https://resend.com/docs/api-reference/emails/send-email). */
export function createResendEmailSender({
  apiKey,
  from,
  fetch: fetchFn = fetch,
}: {
  apiKey: string;
  from: string;
  fetch?: typeof fetch;
}): EmailSender {
  return {
    send: async ({ to, subject, text, html, fromName, attachments }) => {
      const address = /<([^>]+)>/.exec(from)?.[1] ?? from;
      const sender = fromName ? `${displayName(fromName)} <${address}>` : from;
      const response = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: sender,
          to: [to],
          subject,
          text,
          ...(html ? { html } : {}),
          ...(attachments?.length
            ? {
                // https://resend.com/docs/dashboard/emails/embed-inline-images
                attachments: attachments.map((a) => ({
                  filename: a.filename,
                  content: Buffer.from(a.content).toString('base64'),
                  content_type: a.contentType,
                  content_id: a.contentId,
                })),
              }
            : {}),
        }),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`Resend recusou o e-mail: ${response.status} ${detail}`);
      }
    },
  };
}

export function codeEmail(to: string, code: string): EmailMessage {
  return {
    to,
    subject: 'Seu código do Alô Cidadão',
    text: `Seu código é ${code}. Ele vale por 10 minutos. Se você não pediu este código, ignore este e-mail.`,
  };
}

/** `content_id` da foto do serviço no e-mail de conclusão. */
export const COMPLETION_PHOTO_CID = 'foto-servico';

/** Link que abre a solicitação no app do cidadão (o mesmo destino do toque na push). */
export const requestAppLink = (requestId: string) => `alocidadao://solicitacao/${requestId}`;

/**
 * Aviso da conclusão ao cidadão: a prefeitura concluiu e ele confere as fotos no app. O texto
 * continua igual; o HTML repete o texto, embute a primeira foto publicada (quando veio) e traz o
 * link para abrir a solicitação. Com as imagens bloqueadas, sobra o texto e o link.
 */
export function completionEmailMessage(
  to: string,
  protocol: string,
  options: { requestId?: string | null; photo?: { bytes: Uint8Array; contentType: string } } = {},
): EmailMessage {
  const { subject, text } = completionEmail(protocol);
  const { requestId, photo } = options;
  const paragraphs = [escapeHtml(text)];
  if (photo) {
    paragraphs.push(
      `<p style="margin:0 0 14px"><img src="cid:${COMPLETION_PHOTO_CID}" alt="${escapeHtml(COMPLETION_PHOTO_ALT)}" width="520" style="display:block;width:100%;max-width:520px;height:auto;border:0;border-radius:8px"></p>`,
    );
  }
  if (requestId) {
    paragraphs.push(
      `<p style="text-align:center;margin:20px 0">${button(COMPLETION_OPEN_LABEL, requestAppLink(requestId))}</p>`,
    );
  }
  const html = layout({
    headerSuffix: `Solicitação ${protocol}`,
    paragraphs,
    footer: 'Você recebe este e-mail porque registrou esta solicitação no Alô Cidadão.',
  });
  return {
    to,
    subject,
    text,
    html,
    ...(photo
      ? {
          attachments: [
            {
              filename: 'foto-servico.jpg',
              content: photo.bytes,
              contentType: photo.contentType || 'image/jpeg',
              contentId: COMPLETION_PHOTO_CID,
            },
          ],
        }
      : {}),
  };
}

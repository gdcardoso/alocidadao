import { COMPLETION_PHOTO_ALT, completionEmail } from '@alocidadao/shared';
import { describe, expect, it, vi } from 'vitest';
import { completionEmailMessage, createLogEmailSender, createResendEmailSender } from './email.js';

describe('createResendEmailSender', () => {
  it('posts the message to Resend', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init! });
      return new Response(JSON.stringify({ id: 'abc' }), { status: 200 });
    }) as typeof fetch;
    const sender = createResendEmailSender({
      apiKey: 're_test',
      from: 'Alô Cidadão <nao-responda@alocidadao.com.br>',
      fetch: fakeFetch,
    });

    await sender.send({ to: 'maria@exemplo.com', subject: 'Assunto', text: 'Corpo' });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.resend.com/emails');
    expect(calls[0]!.init.method).toBe('POST');
    const headers = new Headers(calls[0]!.init.headers);
    expect(headers.get('authorization')).toBe('Bearer re_test');
    expect(headers.get('content-type')).toBe('application/json');
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      from: 'Alô Cidadão <nao-responda@alocidadao.com.br>',
      to: ['maria@exemplo.com'],
      subject: 'Assunto',
      text: 'Corpo',
    });
  });

  it('throws when Resend refuses the message', async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ message: 'invalid' }), { status: 422 })) as typeof fetch;
    const sender = createResendEmailSender({
      apiKey: 're_test',
      from: 'x@y.com',
      fetch: fakeFetch,
    });
    await expect(sender.send({ to: 'a@b.com', subject: 's', text: 't' })).rejects.toThrow(/422/);
  });

  it('sends html and the display name when the message has them', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(init!.body as string));
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const sender = createResendEmailSender({
      apiKey: 're_test',
      from: 'Alô Cidadão <nao-responda@alocidadao.com.br>',
      fetch: fakeFetch,
    });
    await sender.send({
      to: 'a@b.com',
      subject: 's',
      text: 't',
      html: '<p>t</p>',
      fromName: 'Alô Cidadão · Prefeitura de Goiânia',
    });
    await sender.send({ to: 'a@b.com', subject: 's', text: 't' });
    expect(bodies[0]).toMatchObject({
      from: 'Alô Cidadão · Prefeitura de Goiânia <nao-responda@alocidadao.com.br>',
      html: '<p>t</p>',
    });
    expect(bodies[1]!.from).toBe('Alô Cidadão <nao-responda@alocidadao.com.br>');
    expect(bodies[1]).not.toHaveProperty('html');
  });

  it('quotes a display name with special characters per RFC 5322', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(init!.body as string));
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const sender = createResendEmailSender({
      apiKey: 're_test',
      from: 'Alô Cidadão <nao-responda@alocidadao.com.br>',
      fetch: fakeFetch,
    });
    await sender.send({
      to: 'a@b.com',
      subject: 's',
      text: 't',
      fromName: 'Alô Cidadão · Prefeitura de Silva, "Sul"',
    });
    expect(bodies[0]!.from).toBe(
      '"Alô Cidadão · Prefeitura de Silva, \\"Sul\\"" <nao-responda@alocidadao.com.br>',
    );
  });
});

describe('e-mail de conclusão com a foto do serviço (#11)', () => {
  const photo = { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), contentType: 'image/jpeg' };
  const requestId = '11111111-1111-4111-8111-111111111111';

  it('o Resend recebe o anexo embutido em base64 com o content_id', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fakeFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(init!.body as string));
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const sender = createResendEmailSender({
      apiKey: 're_test',
      from: 'x@y.com',
      fetch: fakeFetch,
    });
    await sender.send(completionEmailMessage('a@b.com', '2026-000123', { requestId, photo }));
    expect(bodies[0]!.attachments).toEqual([
      {
        filename: 'foto-servico.jpg',
        content: Buffer.from(photo.bytes).toString('base64'),
        content_type: 'image/jpeg',
        content_id: 'foto-servico',
      },
    ]);
    expect(bodies[0]!.html).toContain('src="cid:foto-servico"');
  });

  it('com foto: o texto continua, o HTML embute a foto com texto alternativo e o link do app', () => {
    const message = completionEmailMessage('a@b.com', '2026-000123', { requestId, photo });
    const { subject, text } = completionEmail('2026-000123');
    expect(message).toMatchObject({ to: 'a@b.com', subject, text });
    expect(message.html).toContain(`alt="${COMPLETION_PHOTO_ALT}"`);
    expect(message.html).toContain(`href="alocidadao://solicitacao/${requestId}"`);
    expect(message.html).toContain('Abrir a solicitação no app');
    expect(message.attachments).toHaveLength(1);
  });

  it('sem foto: o HTML sai sem imagem e sem anexo, ainda com o texto e o link', () => {
    const message = completionEmailMessage('a@b.com', '2026-000123', { requestId });
    expect(message.html).not.toContain('<img');
    expect(message.html).toContain('alocidadao://solicitacao/');
    expect(message).not.toHaveProperty('attachments');
  });

  it('o envio pelo log não grava os bytes do anexo', async () => {
    const info = vi.fn();
    const log = { info } as unknown as Parameters<typeof createLogEmailSender>[0];
    await createLogEmailSender(log).send(
      completionEmailMessage('a@b.com', '2026-000123', { requestId, photo }),
    );
    expect(info.mock.calls[0]![0].attachments).toEqual([
      { filename: 'foto-servico.jpg', bytes: 4 },
    ]);
  });
});

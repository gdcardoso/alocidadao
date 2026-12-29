import { ApiError } from '@alocidadao/api-client';
import { describe, expect, it } from 'vitest';
import {
  cityFromLocate,
  deleteAccountErrorMessage,
  pendingCount,
  phoneChangeErrorMessage,
  signOutWarning,
} from './profile-view';

describe('profile view', () => {
  it('sign out warning agrees in number with the waiting uploads', () => {
    expect(signOutWarning(1)).toBe(
      'Você tem 1 envio que ainda não chegou à prefeitura. Se sair agora, ele será apagado.',
    );
    expect(signOutWarning(3)).toBe(
      'Você tem 3 envios que ainda não chegaram à prefeitura. Se sair agora, eles serão apagados.',
    );
  });

  it('pendingCount conta o que a saída apagaria sem ter chegado ao servidor (audit F5)', () => {
    expect(
      pendingCount([
        { status: 'pending' },
        { status: 'sending' },
        { status: 'done' },
        { status: 'conflict', fieldReportId: 'fr-1' },
        { status: 'conflict', fieldReportId: null },
        { status: 'failed' },
        { status: 'rejected' },
      ]),
    ).toBe(5);
  });

  it('phone change explains a number already in use', () => {
    expect(phoneChangeErrorMessage(new ApiError(409, { code: 'phone_in_use' }))).toBe(
      'Este número já está em outra conta.',
    );
    expect(phoneChangeErrorMessage(new ApiError(400, { code: 'code_invalid' }))).toBe(
      'Código incorreto. Confira e tente de novo.',
    );
  });

  it('deleting the account as last admin shows the message', () => {
    expect(deleteAccountErrorMessage(new ApiError(409, { code: 'last_platform_admin' }))).toBe(
      'Você é o último Admin da equipe Alô Cidadão. Passe o papel a outra pessoa antes de excluir a conta.',
    );
    expect(deleteAccountErrorMessage(new ApiError(500, { code: 'internal' }))).toBe(
      'Algo deu errado. Tente de novo.',
    );
  });

  it('cityFromLocate uses the tenant city or the municipality', () => {
    expect(
      cityFromLocate({
        status: 'served',
        tenant: {
          id: '7d0c6a3e-8f43-4c1e-9a55-2b4f0f6d1a10',
          displayName: 'Prefeitura de São Paulo',
          city: 'São Paulo',
          state: 'SP',
          centralPhone: null,
        },
        categories: [],
      }),
    ).toBe('São Paulo');
    expect(
      cityFromLocate({
        status: 'not_served',
        municipality: { ibgeCode: '3509502', name: 'Campinas', state: 'SP' },
      }),
    ).toBe('Campinas');
    expect(cityFromLocate({ status: 'not_served', municipality: null })).toBeNull();
  });
});

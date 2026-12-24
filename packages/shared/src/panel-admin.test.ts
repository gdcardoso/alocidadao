import { describe, expect, it } from 'vitest';
import {
  agentCreateBodySchema,
  agentUpdateBodySchema,
  categoryClusterRadiusUpdateBodySchema,
  categoryCreateBodySchema,
  categoryUpdateBodySchema,
  managerCreateBodySchema,
  managerUpdateBodySchema,
  teamCreateBodySchema,
} from './panel-admin.js';

const ID = '11111111-1111-4111-8111-111111111111';

describe('teamCreateBodySchema', () => {
  it('team body turns a blank address into null', () => {
    const body = teamCreateBodySchema.parse({
      name: '  Equipe Sul ',
      departmentId: ID,
      baseAddress: '   ',
      baseLocation: null,
    });
    expect(body.name).toBe('Equipe Sul');
    expect(body.baseAddress).toBeNull();
    const withAddress = teamCreateBodySchema.parse({
      name: 'Equipe Sul',
      departmentId: ID,
      baseAddress: ' Rua A, 1 ',
      baseLocation: { lat: -23.5, lng: -46.6 },
    });
    expect(withAddress.baseAddress).toBe('Rua A, 1');
    expect(
      teamCreateBodySchema.safeParse({
        name: 'A',
        departmentId: ID,
        baseAddress: null,
        baseLocation: null,
      }).success,
    ).toBe(false);
  });
});

describe('agentUpdateBodySchema', () => {
  it('agent update is discriminated by action', () => {
    expect(
      agentUpdateBodySchema.safeParse({ action: 'change_phone', phone: '+5511988771020' }).success,
    ).toBe(true);
    expect(
      agentUpdateBodySchema.safeParse({ action: 'change_phone', phone: '+551134567890' }).success,
    ).toBe(false);
    expect(agentUpdateBodySchema.safeParse({ action: 'add_team', teamId: ID }).success).toBe(true);
    expect(agentUpdateBodySchema.safeParse({ action: 'remove_team', teamId: ID }).success).toBe(
      true,
    );
    expect(agentUpdateBodySchema.safeParse({ action: 'add_team' }).success).toBe(false);
    // "Mudar de equipe" saiu: o agente pode estar em várias.
    expect(agentUpdateBodySchema.safeParse({ action: 'move', teamId: ID }).success).toBe(false);
    expect(agentUpdateBodySchema.safeParse({ action: 'deactivate' }).success).toBe(true);
    expect(agentUpdateBodySchema.safeParse({ action: 'reactivate' }).success).toBe(true);
    expect(agentUpdateBodySchema.safeParse({ action: 'delete' }).success).toBe(false);
    expect(
      agentUpdateBodySchema.parse({ action: 'change_email', email: 'Ana@Exemplo.com' }),
    ).toEqual({ action: 'change_email', email: 'ana@exemplo.com' });
    expect(agentUpdateBodySchema.safeParse({ action: 'change_email', email: 'x' }).success).toBe(
      false,
    );
  });
});

describe('agentCreateBodySchema', () => {
  it('agent body requires the email and lowercases it', () => {
    const body = agentCreateBodySchema.parse({
      name: 'Ana Souza',
      phone: '+5511988771020',
      email: 'Ana@Exemplo.com',
    });
    expect(body.email).toBe('ana@exemplo.com');
    expect(
      agentCreateBodySchema.safeParse({ name: 'Ana Souza', phone: '+5511988771020' }).success,
    ).toBe(false);
  });
});

describe('manager bodies', () => {
  it('manager body lowercases the email and needs a department', () => {
    const body = managerCreateBodySchema.parse({
      name: 'Ana Souza',
      cpf: '529.982.247-25',
      email: 'Ana@Prefeitura.GOV.br',
      departmentIds: [ID],
    });
    expect(body.email).toBe('ana@prefeitura.gov.br');
    expect(body.cpf).toBe('52998224725');
    expect(
      managerCreateBodySchema.safeParse({
        name: 'Ana Souza',
        cpf: '52998224725',
        email: 'ana@x.gov.br',
        departmentIds: [],
      }).success,
    ).toBe(false);
    expect(
      managerUpdateBodySchema.safeParse({
        action: 'update',
        email: 'a@x.gov.br',
        departmentIds: [],
      }).success,
    ).toBe(false);
    expect(
      managerUpdateBodySchema.safeParse({
        action: 'update',
        email: 'A@x.gov.br',
        departmentIds: [ID],
      }).success,
    ).toBe(true);
    expect(managerUpdateBodySchema.safeParse({ action: 'deactivate' }).success).toBe(true);
  });
});

describe('category cluster radius body (backoffice)', () => {
  it('accepts whole meters from 1 to 500', () => {
    const parse = (clusterRadiusM: unknown) =>
      categoryClusterRadiusUpdateBodySchema.safeParse({ clusterRadiusM }).success;
    expect(parse(1)).toBe(true);
    expect(parse(500)).toBe(true);
    expect(parse(0)).toBe(false);
    expect(parse(501)).toBe(false);
    expect(parse(20.5)).toBe(false);
    expect(parse('30')).toBe(false);
  });
});

describe('category bodies', () => {
  const base = {
    name: 'Buraco',
    icon: 'construction',
    iconGroup: 'infrastructure',
    departmentId: ID,
    defaultDeadlineDays: 7,
    active: true,
  };

  it('category body rejects an icon outside the options and has no radius (backoffice only)', () => {
    expect(categoryCreateBodySchema.safeParse(base).success).toBe(true);
    expect(categoryCreateBodySchema.safeParse({ ...base, icon: 'rocket' }).success).toBe(false);
    expect(categoryCreateBodySchema.parse({ ...base, clusterRadiusM: 40 })).not.toHaveProperty(
      'clusterRadiusM',
    );
    expect(categoryUpdateBodySchema.safeParse({ clusterRadiusM: 40 }).success).toBe(false);
    expect(categoryCreateBodySchema.safeParse({ ...base, defaultDeadlineDays: 7.5 }).success).toBe(
      false,
    );
    expect(categoryCreateBodySchema.safeParse({ ...base, defaultDeadlineDays: 366 }).success).toBe(
      false,
    );
  });

  it('category update needs at least one field', () => {
    expect(categoryUpdateBodySchema.safeParse({}).success).toBe(false);
    expect(categoryUpdateBodySchema.safeParse({ active: false }).success).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { ACTIVITY_PROBLEMS_MAX } from './activity-catalog.js';
import {
  activityCreateBodySchema,
  activityUpdateBodySchema,
  activityZones,
  catalogListQuerySchema,
  TENANT_ACTIVITY_BATCH_MAX,
  tenantActivityReleaseBodySchema,
  tenantActivityUpdateBodySchema,
  unknownLinkFields,
} from './activity-catalog-admin.js';

/** UUIDs válidos e distintos: o pacote não tem os tipos do Node para usar node:crypto. */
let counter = 0;
const randomUUID = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

const base = {
  name: 'Pavimentação e Vias',
  icon: 'construction',
  groupId: randomUUID(),
  zones: ['urban'],
  problemIds: [randomUUID()],
  allowOther: true,
  formId: null,
  clusterRadiusM: 30,
  mode: 'request',
};

const issues = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message) ?? [];

describe('activityCreateBodySchema', () => {
  it('aceita a atividade e mantém a ordem dos problemas', () => {
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    const parsed = activityCreateBodySchema.parse({ ...base, problemIds: ids });
    expect(parsed.problemIds).toEqual(ids);
    expect(parsed.newProblems).toEqual([]);
  });

  it('exige ao menos um problema, contando os criados na mesma tela', () => {
    expect(issues(activityCreateBodySchema.safeParse({ ...base, problemIds: [] }))).toContain(
      'problems_required',
    );
    expect(
      activityCreateBodySchema.safeParse({
        ...base,
        problemIds: [],
        newProblems: [{ name: 'Buraco', risk: true }],
      }).success,
    ).toBe(true);
  });

  it('recusa problema repetido, por id ou por nome (sem acento e caixa)', () => {
    const id = randomUUID();
    expect(issues(activityCreateBodySchema.safeParse({ ...base, problemIds: [id, id] }))).toContain(
      'duplicate_problem',
    );
    expect(
      issues(
        activityCreateBodySchema.safeParse({
          ...base,
          newProblems: [
            { name: 'Calçada', risk: false },
            { name: 'calcada', risk: false },
          ],
        }),
      ),
    ).toContain('duplicate_problem');
  });

  it(`recusa mais de ${ACTIVITY_PROBLEMS_MAX} problemas no total`, () => {
    const ids = Array.from({ length: ACTIVITY_PROBLEMS_MAX }, () => randomUUID());
    expect(
      issues(
        activityCreateBodySchema.safeParse({
          ...base,
          problemIds: ids,
          newProblems: [{ name: 'Mais um', risk: false }],
        }),
      ),
    ).toContain('too_many_problems');
  });

  it('recusa ícone fora da lista e zona repetida ou vazia', () => {
    expect(activityCreateBodySchema.safeParse({ ...base, icon: 'nao-existe' }).success).toBe(false);
    expect(activityCreateBodySchema.safeParse({ ...base, zones: [] }).success).toBe(false);
    expect(activityCreateBodySchema.safeParse({ ...base, zones: ['urban', 'urban'] }).success).toBe(
      false,
    );
    expect(activityCreateBodySchema.safeParse({ ...base, zones: ['urban', 'rural'] }).success).toBe(
      true,
    );
  });
});

describe('activityUpdateBodySchema', () => {
  it('exige algum campo; trocar a lista de problemas exige ao menos um', () => {
    expect(activityUpdateBodySchema.safeParse({}).success).toBe(false);
    expect(issues(activityUpdateBodySchema.safeParse({ problemIds: [] }))).toContain(
      'problems_required',
    );
    // Só acrescentar não troca a lista: não precisa de problemIds.
    expect(
      activityUpdateBodySchema.safeParse({ newProblems: [{ name: 'Novo', risk: false }] }).success,
    ).toBe(true);
    expect(activityUpdateBodySchema.safeParse({ active: false }).success).toBe(true);
  });
});

describe('tenantActivityUpdateBodySchema', () => {
  it('só aceita URL https nos campos de link', () => {
    const field = randomUUID();
    expect(
      tenantActivityUpdateBodySchema.safeParse({
        linkUrls: { [field]: 'https://prefeitura.gov.br/iptu' },
      }).success,
    ).toBe(true);
    for (const url of ['http://prefeitura.gov.br', 'javascript:alert(1)', 'prefeitura.gov.br']) {
      expect(tenantActivityUpdateBodySchema.safeParse({ linkUrls: { [field]: url } }).success).toBe(
        false,
      );
    }
    expect(
      tenantActivityUpdateBodySchema.safeParse({ linkUrls: { 'nao-uuid': 'https://a.gov.br' } })
        .success,
    ).toBe(false);
  });

  it('exige algum campo e prazo de ao menos 1 dia', () => {
    expect(tenantActivityUpdateBodySchema.safeParse({}).success).toBe(false);
    expect(tenantActivityUpdateBodySchema.safeParse({ deadlineDays: 0 }).success).toBe(false);
    expect(tenantActivityUpdateBodySchema.safeParse({ workflowId: null }).success).toBe(true);
  });
});

describe('tenantActivityReleaseBodySchema', () => {
  const item = () => ({
    activityId: randomUUID(),
    departmentId: randomUUID(),
    deadlineDays: 7,
    workflowId: null,
  });

  it(`aceita de 1 a ${TENANT_ACTIVITY_BATCH_MAX} atividades, sem repetir`, () => {
    expect(tenantActivityReleaseBodySchema.safeParse({ items: [item()] }).success).toBe(true);
    expect(tenantActivityReleaseBodySchema.safeParse({ items: [] }).success).toBe(false);
    expect(
      tenantActivityReleaseBodySchema.safeParse({
        items: Array.from({ length: TENANT_ACTIVITY_BATCH_MAX + 1 }, item),
      }).success,
    ).toBe(false);
    const repeated = item();
    expect(
      tenantActivityReleaseBodySchema.safeParse({
        items: [repeated, { ...item(), activityId: repeated.activityId }],
      }).success,
    ).toBe(false);
  });
});

describe('auxiliares', () => {
  it('unknownLinkFields devolve os campos que o formulário não tem', () => {
    expect(unknownLinkFields({ a: 'https://x.gov.br', b: 'https://y.gov.br' }, ['a'])).toEqual([
      'b',
    ]);
    expect(unknownLinkFields({}, ['a'])).toEqual([]);
  });

  it('activityZones lê as duas colunas na ordem urbana, rural', () => {
    expect(activityZones({ zoneUrban: true, zoneRural: true })).toEqual(['urban', 'rural']);
    expect(activityZones({ zoneUrban: false, zoneRural: true })).toEqual(['rural']);
  });

  it('catalogListQuerySchema converte includeInactive', () => {
    expect(catalogListQuerySchema.parse({})).toEqual({ includeInactive: false });
    expect(catalogListQuerySchema.parse({ includeInactive: 'true' })).toEqual({
      includeInactive: true,
    });
  });
});

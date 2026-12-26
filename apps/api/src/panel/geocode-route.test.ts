import { createDatabase } from '@alocidadao/db';
import { geocodeResponseSchema } from '@alocidadao/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { panelAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';
import type { Bounds, Geocoder } from './geocode.js';

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

const calls: { query: string; bounds: Bounds | null }[] = [];
let answer: Awaited<ReturnType<Geocoder['geocode']>> | Error = null;
const geocoder: Geocoder = {
  async geocode(query, bounds) {
    calls.push({ query, bounds });
    if (answer instanceof Error) throw answer;
    return answer;
  },
};

let app: Awaited<ReturnType<typeof buildApp>>;
let bare: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, auth: testAuthOptions, geocoder });
  bare = await buildApp({ database: appDb.db, auth: testAuthOptions });
});

afterAll(async () => {
  await app.close();
  await bare.close();
  await owner.pool.end();
  await appDb.pool.end();
});

describe('GET /panel/geocode', () => {
  it('adds the city to the address and answers the point', async () => {
    const seed = await fx.seedPanelTenant();
    const managerId = await fx.newManager(seed.tenantId, [seed.worksId]);
    answer = { lat: -23.01, lng: -47.02, label: 'Rua 82, Centro' };
    calls.length = 0;
    const response = await app.inject({
      method: 'GET',
      url: `/panel/geocode?${new URLSearchParams({ q: 'Rua 82, 50' })}`,
      headers: await panelAuthHeader(appDb.db, managerId, seed.tenantId),
    });
    expect(response.statusCode).toBe(200);
    expect(geocodeResponseSchema.parse(response.json())).toEqual({ result: answer });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.query).toMatch(/^Rua 82, 50, .+ - [A-Z]{2}$/);
  });

  it('not found is a null result; a failing service and no service are 503', async () => {
    const seed = await fx.seedPanelTenant();
    const managerId = await fx.newManager(seed.tenantId, [seed.worksId]);
    const headers = await panelAuthHeader(appDb.db, managerId, seed.tenantId);
    const url = `/panel/geocode?q=${encodeURIComponent('Rua Nenhuma')}`;

    answer = null;
    expect((await app.inject({ method: 'GET', url, headers })).json()).toEqual({ result: null });

    answer = new Error('fora do ar');
    const failed = await app.inject({ method: 'GET', url, headers });
    expect(failed.statusCode).toBe(503);
    expect(failed.json()).toEqual({ code: 'geocoder_unavailable' });

    const off = await bare.inject({ method: 'GET', url, headers });
    expect(off.statusCode).toBe(503);
  });

  it('a too short query is refused', async () => {
    const seed = await fx.seedPanelTenant();
    const managerId = await fx.newManager(seed.tenantId, [seed.worksId]);
    const response = await app.inject({
      method: 'GET',
      url: '/panel/geocode?q=ab',
      headers: await panelAuthHeader(appDb.db, managerId, seed.tenantId),
    });
    expect(response.statusCode).toBe(400);
  });
});

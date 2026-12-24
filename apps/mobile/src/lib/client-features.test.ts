import { CLIENT_FEATURES } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import { APP_CLIENT_FEATURES, clientFeatureHeaders } from './client-features';

describe('client features', () => {
  it('the app announces the utility pending, also on the queued report (#14)', () => {
    expect(APP_CLIENT_FEATURES).toEqual(['pending-utility']);
    expect(clientFeatureHeaders()).toEqual({ 'x-client-features': 'pending-utility' });
  });

  it('announces only what the API knows', () => {
    for (const feature of APP_CLIENT_FEATURES) expect(CLIENT_FEATURES).toContain(feature);
  });
});

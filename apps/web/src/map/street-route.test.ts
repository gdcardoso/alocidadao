import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chunkStops,
  fetchStreetLegs,
  legsFromOsrm,
  type LngLat,
  stopsKey,
  streetLineCoordinates,
} from './street-route';

const step = (coordinates: LngLat[]) => ({ geometry: { coordinates } });

describe('street-route', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('chave das paradas com 6 casas', () => {
    expect(
      stopsKey([
        [-49.2, -16.6],
        [-49.31234567, -16.7],
      ]),
    ).toBe('-49.200000,-16.600000;-49.312346,-16.700000');
  });

  it('divide paradas longas em janelas que se emendam', () => {
    const stops = Array.from({ length: 7 }, (_, i) => [i, 0] as LngLat);
    expect(chunkStops(stops, 3).map((chunk) => chunk.map(([x]) => x))).toEqual([
      [0, 1, 2],
      [2, 3, 4],
      [4, 5, 6],
    ]);
    expect(chunkStops(stops.slice(0, 3), 3)).toHaveLength(1);
  });

  it('junta os passos de cada perna sem repetir o ponto de emenda', () => {
    const legs = legsFromOsrm(
      {
        code: 'Ok',
        routes: [
          {
            legs: [
              {
                steps: [
                  step([
                    [0, 0],
                    [1, 0],
                  ]),
                  step([
                    [1, 0],
                    [1, 1],
                  ]),
                ],
              },
              {
                steps: [
                  step([
                    [1, 1],
                    [2, 1],
                  ]),
                ],
              },
            ],
          },
        ],
      },
      3,
    );
    expect(legs).toEqual([
      [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
      [
        [1, 1],
        [2, 1],
      ],
    ]);
  });

  it('resposta sem rota ou com pernas a menos vira null', () => {
    expect(legsFromOsrm({ code: 'NoRoute' }, 2)).toBeNull();
    expect(legsFromOsrm({ code: 'Ok', routes: [{ legs: [] }] }, 2)).toBeNull();
  });

  it('a linha passa pelos pinos desenhados e segue os trechos entre eles', () => {
    const pins: LngLat[] = [
      [0, 0],
      [5, 5],
    ];
    expect(
      streetLineCoordinates(pins, [
        [
          [0.1, 0],
          [5, 4.9],
        ],
      ]),
    ).toEqual([
      [0, 0],
      [0.1, 0],
      [5, 4.9],
      [5, 5],
    ]);
  });

  it('sem trechos (ou fora de compasso com os pinos), linha reta', () => {
    const pins: LngLat[] = [
      [0, 0],
      [5, 5],
      [9, 9],
    ];
    expect(streetLineCoordinates(pins, null)).toEqual(pins);
    expect(streetLineCoordinates(pins, [[[1, 1]]])).toEqual(pins);
  });

  it('pede ao OSRM uma vez por trajeto e devolve as pernas', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            legs: [
              {
                steps: [
                  step([
                    [1, 2],
                    [3, 4],
                  ]),
                ],
              },
            ],
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const stops: LngLat[] = [
      [1, 2],
      [3, 4],
    ];
    expect(await fetchStreetLegs(stops)).toEqual([
      [
        [1, 2],
        [3, 4],
      ],
    ]);
    expect(await fetchStreetLegs(stops)).toEqual([
      [
        [1, 2],
        [3, 4],
      ],
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toContain('/1.000000,2.000000;3.000000,4.000000?');
  });

  it('falha do serviço vira null e não fica guardada', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 429 });
    vi.stubGlobal('fetch', fetchMock);
    const stops: LngLat[] = [
      [7, 7],
      [8, 8],
    ];
    expect(await fetchStreetLegs(stops)).toBeNull();
    expect(await fetchStreetLegs(stops)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

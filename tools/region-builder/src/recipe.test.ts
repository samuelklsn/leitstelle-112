import { describe, expect, it } from 'vitest';
import { parseRecipe, recipeHospitals, recipeStations } from './recipe';

const text = `
id: test
name: Landkreis Test
osmName: Landkreis Test
center: Leitstelle Test
stations:
  - name: Rettungswache Nord
    kind: rettungswache
    number: 3
    town: Nordheim
    at: [50.1, 9.1]
    vehicles:
      - {type: rtw, count: 2}
      - {type: ktw, service: {from: 7, to: 19}}
  - name: Luftrettung
    kind: luftrettung
    number: 1
    town: Test
    at: [50, 9]
    vehicles:
      - {type: rth, callsign: Christoph 99}
  - name: SEG
    kind: rettungswache
    number: 1
    town: Test
    at: [50, 9]
    reserve: true
    callsignPrefix: Sanität
    vehicles:
      - {type: rtw, count: 2, number: 11}
hospitals:
  - {name: Klinik Test, short: KT, level: grundversorgung, at: [50, 9], departments: [innere], beds: {innere: 3}}
`;

describe('Regionsrezept', () => {
  const recipe = parseRecipe(text);
  const project = (lat: number, lon: number): [number, number] => [lon * 1000, lat * 1000];

  it('erzeugt Wachen mit Funkrufnamen, Diensten und Reserve', () => {
    const stations = recipeStations(recipe, project) as {
      id: string;
      position: number[];
      reserve?: boolean;
      vehicles: { id: string; callsign: string; type: string; service?: unknown }[];
    }[];
    expect(stations.map((s) => s.id)).toEqual(['test:wache-1', 'test:wache-2', 'test:wache-3']);
    expect(stations[0]?.position).toEqual([9100, 50100]);
    expect(stations[0]?.vehicles.map((v) => v.callsign)).toEqual([
      'Rettung Nordheim 3/83-1',
      'Rettung Nordheim 3/83-2',
      'Rettung Nordheim 3/85-1',
    ]);
    expect(stations[0]?.vehicles[2]?.service).toEqual({ from: 7, to: 19 });
    expect(stations[1]?.vehicles[0]?.callsign).toBe('Christoph 99');
    expect(stations[2]?.reserve).toBe(true);
    expect(stations[2]?.vehicles.map((v) => v.callsign)).toEqual([
      'Sanität Test 1/83-11',
      'Sanität Test 1/83-12',
    ]);
    const ids = stations.flatMap((s) => s.vehicles.map((v) => v.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('erzeugt Kliniken mit Namensraum', () => {
    expect(recipeHospitals(recipe, project)[0]).toMatchObject({ id: 'test:kh-1', short: 'KT' });
  });

  it('lehnt unvollständige Rezepte ab', () => {
    expect(() => parseRecipe('id: x')).toThrow();
  });
});

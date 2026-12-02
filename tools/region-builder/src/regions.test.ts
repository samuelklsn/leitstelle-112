import { describe, expect, it } from 'vitest';
import { loadContentLayers } from '@ls112/content';
import { readContentFiles } from '@ls112/content/node';
import { Simulation, defaultConfig, simTimeFrom, worldToMap } from '@ls112/sim';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Jede mitgelieferte Region (ADR-0021) lädt über der Basis und ist spielbar. */
const root = join(import.meta.dirname, '..', '..', '..', 'content');
const regions = readdirSync(join(root, 'regions'));

describe.each(regions)('Region %s', (id) => {
  const bundle = loadContentLayers([
    { id: 'base', files: readContentFiles(join(root, 'base')) },
    { id, files: readContentFiles(join(root, 'regions', id)) },
  ]);

  it('hat Wachen, Kliniken und Adressen im Kartengebiet', () => {
    const { width, height } = bundle.region.size;
    expect(bundle.stations.length).toBeGreaterThan(5);
    expect(bundle.hospitals.length).toBeGreaterThan(0);
    for (const p of [...bundle.stations, ...bundle.hospitals].map((x) => x.position)) {
      expect(p[0]).toBeGreaterThan(0);
      expect(p[0]).toBeLessThan(width);
      expect(p[1]).toBeGreaterThan(0);
      expect(p[1]).toBeLessThan(height);
    }
    expect(bundle.region.attribution).toMatch(/OpenStreetMap/);
    expect(bundle.region.prebuilt?.addresses.length).toBeGreaterThan(10_000);
    // Szenarien der Basis gehören zum Übungslandkreis; jede Region bringt eigene mit.
    expect(bundle.scenarios.every((s) => s.id.startsWith(`${id}:`))).toBe(true);
  });

  it('spielt eine Stunde mit Einsätzen und zeigt das echte Kartenbild', () => {
    const sim = Simulation.create(
      defaultConfig({ seed: 3, startTime: simTimeFrom(2026, 11, 24, 10), callRateFactor: 4 }),
      bundle,
    );
    sim.run(3600);
    expect(sim.raw.incidents.length).toBeGreaterThan(3);
    const map = worldToMap(sim.world);
    expect(map.roads.features.length).toBeGreaterThan(1000);
    expect(map.areas.features.length).toBeGreaterThan(100);
    expect(map.boundary.features.length).toBeGreaterThan(0);
  });
});

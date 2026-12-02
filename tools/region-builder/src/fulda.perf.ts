import { describe, expect, it } from 'vitest';
import { loadContentLayers } from '@ls112/content';
import { readContentFiles } from '@ls112/content/node';
import { Simulation, buildView, defaultConfig, simTimeFrom, worldToMap } from '@ls112/sim';
import { join } from 'node:path';

/** Leistung der ausgelieferten Region Landkreis Fulda (ADR-0021). */
describe('Region Fulda', () => {
  it('lädt über der Basis, startet und rechnet im Budget', () => {
    const root = join(import.meta.dirname, '..', '..', '..', 'content');
    let t = performance.now();
    const bundle = loadContentLayers([
      { id: 'base', files: readContentFiles(join(root, 'base')) },
      { id: 'fulda', files: readContentFiles(join(root, 'regions', 'fulda')) },
    ]);
    const loadMs = performance.now() - t;
    t = performance.now();
    const sim = Simulation.create(
      defaultConfig({ seed: 1, startTime: simTimeFrom(2026, 11, 24, 9), callRateFactor: 3 }),
      bundle,
    );
    const startMs = performance.now() - t;
    t = performance.now();
    sim.run(3600);
    const hourMs = performance.now() - t;
    t = performance.now();
    for (let i = 0; i < 300; i++) sim.step();
    const tickMs = (performance.now() - t) / 300;
    t = performance.now();
    const view = buildView(sim);
    const viewMs = performance.now() - t;
    t = performance.now();
    worldToMap(sim.world);
    const mapMs = performance.now() - t;
    console.log(
      `Laden ${loadMs.toFixed(0)} ms, Start ${startMs.toFixed(0)} ms, 1 h ${hourMs.toFixed(0)} ms, ` +
        `Tick ${tickMs.toFixed(3)} ms, Ansicht ${viewMs.toFixed(1)} ms, Karte ${mapMs.toFixed(0)} ms, ` +
        `Einsätze ${view.incidents.length.toString()}, Fahrzeuge ${view.vehicles.length.toString()}`,
    );
    expect(view.vehicles.length).toBeGreaterThan(30);
    expect(startMs).toBeLessThan(8000);
    expect(tickMs).toBeLessThan(5);
  });
});

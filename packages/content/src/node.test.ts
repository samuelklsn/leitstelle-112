import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadWithMods, readRegionName } from './node';

const content = join(import.meta.dirname, '..', '..', '..', 'content');

describe('Inhalte aus Ordnern', () => {
  it('liest den Regionsnamen, ohne alles zu laden', () => {
    expect(readRegionName(join(content, 'base'))).toBe(
      loadWithMods(join(content, 'base'), undefined).bundle.region.name,
    );
    expect(readRegionName(join(content, 'regions', 'fulda'))).toBe('Landkreis Fulda');
  });

  it('legt eine Region zwischen Basis und Mods', () => {
    const { bundle } = loadWithMods(join(content, 'base'), undefined, {
      id: 'fulda',
      dir: join(content, 'regions', 'fulda'),
    });
    expect(bundle.region.name).toBe('Landkreis Fulda');
    expect(bundle.stations.every((s) => s.id.startsWith('fulda:'))).toBe(true);
  });
});

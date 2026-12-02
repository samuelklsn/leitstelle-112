/** Lädt Inhalte aus einem Ordner (Node/Electron). Getrennt, damit der Kern ohne `fs` auskommt. */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from 'yaml';
import { ContentError, loadContent, loadContentLayers, type ContentFile, type ContentLayer } from './loader';
import type { ContentBundle } from './schema';

export function readContentFiles(...dirs: string[]): ContentFile[] {
  const files: ContentFile[] = [];
  const walk = (root: string, dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(root, full);
      else if (/\.(ya?ml|json)$/i.test(name)) {
        files.push({
          path: relative(root, full).replaceAll('\\', '/'),
          text: readFileSync(full, 'utf8'),
        });
      }
    }
  };
  for (const dir of dirs) walk(dir, dir);
  return files;
}

export function loadContentFromDirs(...dirs: string[]): ContentBundle {
  return loadContent(readContentFiles(...dirs));
}

/** Ergebnis eines Mods beim Laden: geladen oder mit Fehlern übersprungen. */
export interface ModStatus {
  readonly folder: string;
  readonly id?: string;
  readonly name?: string;
  readonly version?: string;
  readonly ok: boolean;
  readonly problems?: readonly string[];
}

/** Eine mitgelieferte Region (ADR-0021): Ordner unter `content/regions`. */
export interface RegionDir {
  readonly id: string;
  readonly dir: string;
}

/**
 * Basis, optional eine mitgelieferte Region und Mods aus Unterordnern (ADR-0019, ADR-0021). Die
 * Region muss fehlerfrei laden; jeder Mod wird einzeln geprüft: Ein fehlerhafter Mod wird
 * übersprungen und gemeldet, statt das Spiel zu blockieren.
 */
export function loadWithMods(
  baseDir: string,
  modsDir: string | undefined,
  region?: RegionDir,
): { bundle: ContentBundle; mods: ModStatus[] } {
  const base: ContentLayer = { id: 'base', files: readContentFiles(baseDir) };
  const layers: ContentLayer[] = [base];
  if (region) layers.push({ id: region.id, files: readContentFiles(region.dir) });
  const status: ModStatus[] = [];
  let bundle = loadContentLayers(layers);
  const folders =
    modsDir && existsSync(modsDir)
      ? readdirSync(modsDir)
          .filter((n) => statSync(join(modsDir, n)).isDirectory())
          .sort()
      : [];
  for (const folder of folders) {
    const layer: ContentLayer = { id: folder, files: readContentFiles(join(modsDir ?? '', folder)) };
    try {
      const next = loadContentLayers([...layers, layer]);
      layers.push(layer);
      bundle = next;
      const info = next.mods.at(-1);
      status.push({
        folder,
        ok: true,
        ...(info ? { id: info.id, name: info.name, version: info.version } : {}),
      });
    } catch (error) {
      const problems =
        error instanceof ContentError
          ? error.problems.map((p) => `${p.file}${p.path ? ` › ${p.path}` : ''}: ${p.message}`)
          : [String(error)];
      status.push({ folder, ok: false, problems: problems.slice(0, 20) });
    }
  }
  return { bundle, mods: status };
}

/**
 * Name der Region in einem Inhaltsordner, ohne alles zu laden und zu prüfen – für die
 * Regionsauswahl beim Start (ADR-0021). Liest nur Dateien mit einem `region:`-Abschnitt.
 */
export function readRegionName(dir: string): string | undefined {
  for (const file of readContentFiles(dir)) {
    if (!/^region:|^{"region":/m.test(file.text)) continue;
    const data = (file.path.toLowerCase().endsWith('.json')
      ? JSON.parse(file.text)
      : parse(file.text)) as { region?: { name?: unknown } } | null;
    if (typeof data?.region?.name === 'string') return data.region.name;
  }
  return undefined;
}

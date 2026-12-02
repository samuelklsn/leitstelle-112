/**
 * Kommandozeile des Region-Builders (ADR-0020, ADR-0021).
 *
 * Eigene Region aus einer OSM-Datei (Wachen und Kliniken aus OSM abgeleitet):
 *
 *   pnpm --filter @ls112/region-builder region -- --input kreis.osm --id mein-kreis \
 *     --name "Landkreis Musterstadt" --out "%APPDATA%/Leitstelle112/mods/mein-kreis"
 *
 * Region nach Rezept (Wachen, Fahrzeuge und Kliniken aus `regions/<id>.yaml`):
 *
 *   pnpm --filter @ls112/region-builder region -- fetch --recipe regions/fulda.yaml --cache C:/dev/osm-cache
 *   pnpm --filter @ls112/region-builder region -- build --recipe regions/fulda.yaml \
 *     --cache C:/dev/osm-cache --out ../../content/regions/fulda
 *
 * `fetch` lädt den Auszug über die Overpass-API (nur zur Build-Zeit, nie im Spiel). Aus einer
 * PBF-Datei (z. B. von Geofabrik) entsteht OSM-XML alternativ mit `osmium cat auszug.pbf -o
 * auszug.osm` (Osmium ist ein externes Werkzeug).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { QUERY_PARTS, fetchPart } from './fetch';
import { buildRegionMod, mergeOsm, parseOsm, type BuildOptions } from './osm';
import { parseRecipe } from './recipe';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function args(name: string): string[] {
  return process.argv.flatMap((a, i) => (a === `--${name}` ? [process.argv[i + 1] ?? ''] : []));
}

function fail(text: string): never {
  console.error(text);
  process.exit(2);
}

/** Stand der Daten aus dem Overpass-Kopf `<meta osm_base="…"/>`. */
function dataDate(xml: string): string | undefined {
  return /<meta\s+osm_base="(\d{4}-\d{2}-\d{2})/.exec(xml.slice(0, 2000))?.[1];
}

function write(out: string, files: Record<string, unknown>, name: string, started: number) {
  mkdirSync(out, { recursive: true });
  for (const [file, data] of Object.entries(files))
    writeFileSync(join(out, `${file}.json`), JSON.stringify(data));
  console.log(
    `Region „${name}“ geschrieben nach ${out} (${((Date.now() - started) / 1000).toFixed(1)} s).`,
  );
  console.log(
    'Kartendaten © OpenStreetMap-Mitwirkende, ODbL 1.0 – die Namensnennung steht in der Region.',
  );
}

const command = process.argv[2]?.startsWith('--') ? 'legacy' : process.argv[2];
const started = Date.now();

if (command === 'fetch' || command === 'build') {
  const recipePath = arg('recipe');
  const cache = arg('cache');
  if (!recipePath || !cache) fail(`Aufruf: ${command} --recipe <rezept.yaml> --cache <Ordner>`);
  const recipe = parseRecipe(readFileSync(recipePath, 'utf8'));
  const partFile = (part: string) => join(cache, `${recipe.id}-${part}.osm`);
  if (command === 'fetch') {
    mkdirSync(cache, { recursive: true });
    for (const part of Object.keys(QUERY_PARTS)) {
      if (existsSync(partFile(part)) && !process.argv.includes('--refresh')) {
        console.log(`${part}: vorhanden, übersprungen (--refresh lädt neu)`);
        continue;
      }
      const xml = await fetchPart(part, {
        name: recipe.osmName,
        ...(recipe.adminLevel !== undefined ? { adminLevel: recipe.adminLevel } : {}),
        log: (text) => {
          console.log(text);
        },
      });
      writeFileSync(partFile(part), xml);
    }
    console.log(`Auszug für ${recipe.name} liegt in ${cache}.`);
  } else {
    const out = arg('out') ?? fail('Aufruf: build --recipe … --cache … --out <Ordner>');
    const texts = Object.keys(QUERY_PARTS).map((part) => {
      if (!existsSync(partFile(part))) fail(`${partFile(part)} fehlt – erst „fetch“ ausführen.`);
      return readFileSync(partFile(part), 'utf8');
    });
    const date = dataDate(texts[0] ?? '');
    const osm = mergeOsm(texts.map((t) => parseOsm(t)));
    const options: BuildOptions = {
      id: recipe.id,
      name: recipe.name,
      recipe,
      ...(date ? { dataDate: date } : {}),
    };
    write(out, buildRegionMod(osm, options), recipe.name, started);
  }
} else if (command === 'legacy') {
  const inputs = args('input');
  const id = arg('id');
  const name = arg('name');
  const out = arg('out');
  if (inputs.length === 0 || !id || !name || !out)
    fail('Aufruf: --input <datei.osm> [--input …] --id <mod-id> --name <Name> --out <Mod-Ordner>');
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id))
    fail('Die ID darf nur Kleinbuchstaben, Ziffern und Bindestriche enthalten.');
  const osm = mergeOsm(inputs.map((f) => parseOsm(readFileSync(f, 'utf8'))));
  write(out, buildRegionMod(osm, { id, name }), name, started);
} else {
  fail('Befehle: fetch, build oder --input … (siehe Kopf von cli.ts)');
}

/**
 * Lädt einen OSM-Auszug für einen Landkreis über die Overpass-API (ADR-0021).
 *
 * Nur zur Build-Zeit: Das Spiel selbst greift nie aufs Netz zu (CLAUDE.md, Regel 6). Die Abfrage
 * ist in Teile zerlegt, damit öffentliche Overpass-Server sie nicht wegen Größe ablehnen; jeder
 * Teil wird mit Rückfallservern und wachsender Wartezeit wiederholt.
 */

/** Öffentliche Overpass-Server in der Reihenfolge, in der sie versucht werden. */
export const OVERPASS_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
] as const;

const ROAD_CLASSES = [
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'unclassified',
  'residential',
  'living_street',
  'road',
  'motorway_link',
  'trunk_link',
  'primary_link',
  'secondary_link',
  'tertiary_link',
].join('|');

/** Overpass-Abfragen je Teil; `{AREA}` wird durch die Gebietsauswahl ersetzt. */
export const QUERY_PARTS: Readonly<Record<string, string>> = {
  // Straßennetz mit Knoten.
  roads: `way["highway"~"^(${ROAD_CLASSES})$"]{AREA};(._;>;);out body qt;`,
  // Orte, Rettungswachen, Luftrettung, Kliniken – Flächen als Mittelpunkt.
  places: `(node["place"~"^(city|town|village|hamlet|suburb)$"]{AREA};nwr["emergency"~"^(ambulance_station|air_rescue_service)$"]{AREA};nwr["amenity"="hospital"]{AREA};);out center tags qt;`,
  // Hausadressen als Punkte.
  addresses: `(node["addr:housenumber"]["addr:street"]{AREA};way["addr:housenumber"]["addr:street"]{AREA};);out center tags qt;`,
  // Flächen und Gewässer für die Karte, mit eingebetteter Geometrie.
  landuse: `(way["landuse"~"^(forest|residential|industrial|commercial|retail)$"]{AREA};way["natural"~"^(wood|water)$"]{AREA};relation["landuse"~"^(forest|residential|industrial|commercial)$"]{AREA};relation["natural"~"^(wood|water)$"]{AREA};way["waterway"~"^(river|stream|canal)$"]{AREA};);out geom qt;`,
  // Kreisgrenze.
  boundary: `relation{BOUNDARY};out geom qt;`,
};

export interface FetchOptions {
  /** Name der Verwaltungseinheit in OSM, z. B. „Landkreis Fulda“. */
  readonly name: string;
  /** OSM-Verwaltungsebene (6 = Kreis). */
  readonly adminLevel?: number;
  readonly log?: (text: string) => void;
}

export function buildQuery(part: string, options: FetchOptions): string {
  const body = QUERY_PARTS[part];
  if (!body) throw new Error(`Unbekannter Teil: ${part}`);
  const level = (options.adminLevel ?? 6).toString();
  const sel = `["boundary"="administrative"]["admin_level"="${level}"]["name"="${options.name.replaceAll('"', '\\"')}"]`;
  return `[out:xml][timeout:300];area${sel}->.a;${body
    .replaceAll('{AREA}', '(area.a)')
    .replaceAll('{BOUNDARY}', sel)}`;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Lädt einen Teil; versucht alle Server, bis zu `rounds` Runden mit wachsender Pause. */
export async function fetchPart(part: string, options: FetchOptions, rounds = 6): Promise<string> {
  const query = buildQuery(part, options);
  const log = options.log ?? (() => undefined);
  let pause = 5000;
  for (let round = 0; round < rounds; round++) {
    for (const url of OVERPASS_ENDPOINTS) {
      log(`${part}: frage ${new URL(url).host} …`);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            'user-agent': 'leitstelle112-region-builder/2.0',
          },
          body: `data=${encodeURIComponent(query)}`,
          // Hängende Verbindungen nicht ewig abwarten.
          signal: AbortSignal.timeout(12 * 60 * 1000),
        });
        const text = await res.text();
        if (res.ok && text.startsWith('<?xml') && !text.includes('<remark> runtime error')) {
          log(`${part}: ${(text.length / 1e6).toFixed(1)} MB von ${new URL(url).host}`);
          return text;
        }
        log(`${part}: ${new URL(url).host} antwortet ${res.status.toString()}`);
      } catch (error) {
        log(`${part}: ${new URL(url).host} nicht erreichbar (${String(error)})`);
      }
    }
    await wait(pause);
    pause *= 2;
  }
  throw new Error(`Teil ${part} konnte nicht geladen werden`);
}

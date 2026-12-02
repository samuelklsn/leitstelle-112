/**
 * OSM-Import (ADR-0020): wandelt einen OpenStreetMap-Auszug (OSM-XML, z. B. aus JOSM, Overpass
 * oder `osmium cat auszug.pbf -o auszug.osm`) in ein Regionspaket für Leitstelle 112 um.
 *
 * Ergebnis ist ein Mod: Region mit fertigem Straßennetz und Adressen, dazu Wachen, Kliniken und
 * Krankentransport-Vorlagen aus den OSM-Einrichtungen. Kartendaten © OpenStreetMap-Mitwirkende,
 * Lizenz ODbL – die Namensnennung steht in der Region.
 *
 * Läuft nur zur Build-Zeit (kein Teil des deterministischen Kerns); Kosinus für die Projektion ist
 * hier erlaubt.
 */

import { flat, joinRings, ringArea, simplifyLine } from './display';
import { recipeHospitals, recipeStations, type RegionRecipe } from './recipe';
import { simplifyNetwork } from './simplify';

export interface OsmNode {
  readonly lat: number;
  readonly lon: number;
  readonly tags: Readonly<Record<string, string>>;
}

export interface OsmWay {
  readonly id: string;
  readonly refs: readonly string[];
  readonly tags: Readonly<Record<string, string>>;
  /** Eingebettete Geometrie (Overpass `out geom`) als [lat, lon]. */
  readonly geometry?: readonly (readonly [number, number])[];
  /** Mittelpunkt (Overpass `out center`). */
  readonly center?: { readonly lat: number; readonly lon: number };
}

export interface OsmMember {
  readonly type: string;
  readonly ref: string;
  readonly role: string;
  readonly geometry: readonly (readonly [number, number])[];
}

export interface OsmRelation {
  readonly id: string;
  readonly tags: Readonly<Record<string, string>>;
  readonly members: readonly OsmMember[];
  readonly center?: { readonly lat: number; readonly lon: number };
}

export interface OsmData {
  readonly nodes: ReadonlyMap<string, OsmNode>;
  readonly ways: readonly OsmWay[];
  readonly relations?: readonly OsmRelation[];
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&quot;': '"',
  '&apos;': "'",
  '&lt;': '<',
  '&gt;': '>',
};

function decode(text: string): string {
  return text.replace(/&(amp|quot|apos|lt|gt);/g, (m) => ENTITIES[m] ?? m);
}

function attrs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/([\w:]+)="([^"]*)"/g)) out[m[1] ?? ''] = decode(m[2] ?? '');
  return out;
}

function tags(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/<tag\s+k="([^"]*)"\s+v="([^"]*)"\s*\/>/g))
    out[decode(m[1] ?? '')] = decode(m[2] ?? '');
  return out;
}

function point(text: string): [number, number] | undefined {
  const a = attrs(text);
  const lat = Number(a.lat);
  const lon = Number(a.lon);
  return a.lat !== undefined && Number.isFinite(lat) && Number.isFinite(lon)
    ? [lat, lon]
    : undefined;
}

/** Stützpunkte `<nd … lat lon/>` einer eingebetteten Geometrie. */
function ndGeometry(body: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of body.matchAll(/<nd\b([^>]*?)\/>/g)) {
    const p = point(m[1] ?? '');
    if (p) out.push(p);
  }
  return out;
}

function centerOf(body: string): { lat: number; lon: number } | undefined {
  const m = /<center\b([^>]*?)\/>/.exec(body);
  const p = m ? point(m[1] ?? '') : undefined;
  return p ? { lat: p[0], lon: p[1] } : undefined;
}

/**
 * Einfacher, robuster Parser für OSM-XML: Knoten, Wege und Relationen – auch in den
 * Overpass-Formen mit eingebetteter Geometrie (`out geom`) und Mittelpunkten (`out center`).
 */
export function parseOsm(xml: string): OsmData {
  const nodes = new Map<string, OsmNode>();
  for (const m of xml.matchAll(/<node\b([^>]*?)(?:\/>|>([\s\S]*?)<\/node>)/g)) {
    const a = attrs(m[1] ?? '');
    const lat = Number(a.lat);
    const lon = Number(a.lon);
    if (a.id && Number.isFinite(lat) && Number.isFinite(lon))
      nodes.set(a.id, { lat, lon, tags: tags(m[2] ?? '') });
  }
  const ways: OsmWay[] = [];
  // Wege außerhalb von Relationen: Relationen zuerst herausschneiden, ihre Mitglieder sind keine
  // eigenständigen Wege.
  const relations: OsmRelation[] = [];
  const withoutRelations = xml.replace(
    /<relation\b([^>]*)>([\s\S]*?)<\/relation>/g,
    (_all, head: string, body: string) => {
      const a = attrs(head);
      const members: OsmMember[] = [];
      for (const mm of body.matchAll(/<member\b([^>]*?)(?:\/>|>([\s\S]*?)<\/member>)/g)) {
        const ma = attrs(mm[1] ?? '');
        members.push({
          type: ma.type ?? '',
          ref: ma.ref ?? '',
          role: ma.role ?? '',
          geometry: ndGeometry(mm[2] ?? ''),
        });
      }
      const center = centerOf(body);
      if (a.id)
        relations.push({
          id: a.id,
          tags: tags(body.replace(/<member\b[\s\S]*?(?:\/>|<\/member>)/g, '')),
          members,
          ...(center ? { center } : {}),
        });
      return '';
    },
  );
  for (const m of withoutRelations.matchAll(/<way\b([^>]*)>([\s\S]*?)<\/way>/g)) {
    const a = attrs(m[1] ?? '');
    const body = m[2] ?? '';
    const refs = [...body.matchAll(/<nd\s+ref="([^"]+)"/g)].map((r) => r[1] ?? '');
    const geometry = ndGeometry(body);
    const center = centerOf(body);
    if (a.id)
      ways.push({
        id: a.id,
        refs,
        tags: tags(body),
        ...(geometry.length > 0 ? { geometry } : {}),
        ...(center ? { center } : {}),
      });
  }
  return { nodes, ways, relations };
}

/** Mehrere Auszüge (z. B. die Teile einer Overpass-Abfrage) zu einem zusammenführen. */
export function mergeOsm(parts: readonly OsmData[]): OsmData {
  const nodes = new Map<string, OsmNode>();
  const ways = new Map<string, OsmWay>();
  const relations = new Map<string, OsmRelation>();
  for (const p of parts) {
    for (const [id, n] of p.nodes) {
      const known = nodes.get(id);
      // Tags aus einem Teil (z. B. Adresse) nicht durch einen tag-losen Knoten überschreiben.
      nodes.set(id, known && Object.keys(n.tags).length === 0 ? known : n);
    }
    for (const w of p.ways) {
      const known = ways.get(w.id);
      ways.set(w.id, known ? { ...known, ...w, tags: { ...known.tags, ...w.tags } } : w);
    }
    for (const r of p.relations ?? []) relations.set(r.id, r);
  }
  return { nodes, ways: [...ways.values()], relations: [...relations.values()] };
}

// ---------------------------------------------------------------------------- Umwandlung

export interface BuildOptions {
  /** Namensraum und Mod-ID, z. B. `mein-kreis`. */
  readonly id: string;
  /** Anzeigename, z. B. „Landkreis Musterstadt“. */
  readonly name: string;
  /** Wachen, Kliniken und Einstellungen aus einem Rezept statt aus OSM (ADR-0021). */
  readonly recipe?: RegionRecipe;
  /** Stand der OSM-Daten für die Namensnennung, z. B. „2026-12-02“. */
  readonly dataDate?: string;
}

/** Ergebnis: Dateien eines Mods (Name → JSON-Inhalt). */
export type ModFiles = Record<string, unknown>;

type Vec = readonly [number, number];

const HIGHWAY_CLASS: Record<string, number> = {
  motorway: 0,
  trunk: 1,
  primary: 1,
  secondary: 2,
  tertiary: 3,
  unclassified: 3,
  residential: 5,
  living_street: 5,
  road: 5,
  motorway_link: 6,
  trunk_link: 6,
  primary_link: 6,
  secondary_link: 6,
  tertiary_link: 6,
};

const PLACE = {
  city: { kind: 'kreisstadt', radius: 3000, population: 60_000 },
  town: { kind: 'stadt', radius: 1500, population: 12_000 },
  village: { kind: 'gemeinde', radius: 600, population: 1200 },
  hamlet: { kind: 'gemeinde', radius: 250, population: 150 },
} as const;

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replaceAll('ä', 'ae')
      .replaceAll('ö', 'oe')
      .replaceAll('ü', 'ue')
      .replaceAll('ß', 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'ort'
  );
}

function dist2(a: Vec, b: Vec): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
}

/** Größte zusammenhängende Komponente (ungerichtet) – abgehängte Reststücke fallen weg. */
function largestComponent(n: number, edges: readonly [number, number][]): boolean[] {
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r] ?? r;
    while (parent[x] !== r) {
      const next = parent[x] ?? r;
      parent[x] = r;
      x = next;
    }
    return r;
  };
  for (const [a, b] of edges) parent[find(a)] = find(b);
  const size = new Map<number, number>();
  for (let i = 0; i < n; i++) size.set(find(i), (size.get(find(i)) ?? 0) + 1);
  let best = 0;
  let bestSize = -1;
  for (const [root, s] of size) if (s > bestSize) [best, bestSize] = [root, s];
  return Array.from({ length: n }, (_, i) => find(i) === best);
}

/** Wandelt OSM-Daten in die Dateien eines Region-Mods um. */
export function buildRegionMod(osm: OsmData, options: BuildOptions): ModFiles {
  const ns = options.id;
  const roadWays = osm.ways.filter(
    (w) => w.tags.highway !== undefined && HIGHWAY_CLASS[w.tags.highway] !== undefined,
  );
  if (roadWays.length === 0) throw new Error('Keine Straßen im OSM-Auszug gefunden');

  // Projektion: lokale Meter ab der Südwest-Ecke (gleichabstandsnahe Zylinderprojektion).
  const used = new Set<string>();
  for (const w of roadWays) for (const r of w.refs) used.add(r);
  const usedNodes = [...used].map((id) => osm.nodes.get(id)).filter((n): n is OsmNode => !!n);
  const minLat = minOf(usedNodes.map((n) => n.lat));
  const maxLat = maxOf(usedNodes.map((n) => n.lat));
  const minLon = minOf(usedNodes.map((n) => n.lon));
  const metersPerDegLat = 111_320;
  const metersPerDegLon = 111_320 * Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
  const project = (n: { lat: number; lon: number }): Vec => [
    Math.round((n.lon - minLon) * metersPerDegLon * 10) / 10 + 200,
    Math.round((n.lat - minLat) * metersPerDegLat * 10) / 10 + 200,
  ];

  // Orte aus place-Knoten.
  const towns: {
    id: string;
    name: string;
    kind: string;
    x: number;
    y: number;
    radius: number;
    population: number;
    tagged: boolean;
  }[] = [];
  for (const node of osm.nodes.values()) {
    const place = node.tags.place as keyof typeof PLACE | undefined;
    const name = node.tags.name;
    if (!place || !name || !(place in PLACE)) continue;
    const spec = PLACE[place];
    const pop = Number(node.tags.population);
    const [x, y] = project(node);
    let id = `${ns}:${slug(name)}`;
    while (towns.some((t) => t.id === id)) id += '-2';
    towns.push({
      id,
      name,
      kind: spec.kind,
      x,
      y,
      radius: spec.radius,
      population: Number.isFinite(pop) && pop > 0 ? Math.round(pop) : spec.population,
      tagged: Number.isFinite(pop) && pop > 0,
    });
  }
  if (towns.length === 0) throw new Error('Keine Orte (place=city/town/village/hamlet) gefunden');
  estimatePopulation(osm, towns, project, options.recipe?.population);
  towns.sort((a, b) => b.population - a.population);
  const nearestTown = (p: Vec) =>
    towns.reduce((best, t) => (dist2(p, [t.x, t.y]) < dist2(p, [best.x, best.y]) ? t : best));
  const townAt = (p: Vec) => {
    const t = nearestTown(p);
    return dist2(p, [t.x, t.y]) <= (t.radius * 1.5) ** 2 ? t : undefined;
  };

  // Knoten und Segmente; Straßen je Name und Ort.
  const nodeIndex = new Map<string, number>();
  const nodes: Vec[] = [];
  const indexOf = (ref: string): number | undefined => {
    const known = nodeIndex.get(ref);
    if (known !== undefined) return known;
    const node = osm.nodes.get(ref);
    if (!node) return undefined;
    nodeIndex.set(ref, nodes.length);
    nodes.push(project(node));
    return nodes.length - 1;
  };
  const streets: { name: string; town: string | null; roadClass: number }[] = [];
  const streetKey = new Map<string, number>();
  const rawSegments: [number, number, number, number, number][] = [];
  for (const w of roadWays) {
    const cls = HIGHWAY_CLASS[w.tags.highway ?? ''] ?? 5;
    const refs = w.tags.oneway === '-1' ? [...w.refs].reverse() : w.refs;
    const idx = refs.map(indexOf).filter((i): i is number => i !== undefined);
    if (idx.length < 2) continue;
    const mid = nodes[idx[Math.floor(idx.length / 2)] ?? 0] ?? [0, 0];
    const town = cls >= 4 || cls === 3 ? townAt(mid) : undefined;
    const name = w.tags.name ?? w.tags.ref ?? 'Unbenannte Straße';
    const key = `${name}|${town?.id ?? ''}`;
    let street = streetKey.get(key);
    if (street === undefined) {
      street = streets.length;
      streets.push({ name, town: town?.id ?? null, roadClass: cls === 3 && town ? 4 : cls });
      streetKey.set(key, street);
    }
    const oneway = ['yes', '1', 'true', '-1'].includes(w.tags.oneway ?? '') ? 1 : 0;
    const roadClass = cls === 3 && town ? 4 : cls;
    for (let i = 0; i + 1 < idx.length; i++)
      rawSegments.push([idx[i] ?? 0, idx[i + 1] ?? 0, roadClass, street, oneway]);
  }

  // Nur das zusammenhängende Netz behalten und neu nummerieren.
  const keep = largestComponent(
    nodes.length,
    rawSegments.map(([a, b]) => [a, b]),
  );
  const remap = new Map<number, number>();
  const connected: Vec[] = [];
  nodes.forEach((p, i) => {
    if (keep[i]) {
      remap.set(i, connected.length);
      connected.push(p);
    }
  });
  // Gerade Abschnitte vereinfachen: weniger Knoten, schnelleres Routing, gleiche Geometrie.
  const simplified = simplifyNetwork(
    connected,
    rawSegments
      .filter(([a, b]) => a !== b && remap.has(a) && remap.has(b))
      .map(([a, b, c, s, o]) => [remap.get(a) ?? 0, remap.get(b) ?? 0, c, s, o] as const),
  );
  const finalNodes = simplified.nodes;
  const segments = simplified.segs;

  // Räumlicher Index für die nächsten Knoten (Raster 250 m).
  const CELL = 250;
  const grid = new Map<string, number[]>();
  finalNodes.forEach(([x, y], i) => {
    const k = `${Math.floor(x / CELL).toString()}|${Math.floor(y / CELL).toString()}`;
    const list = grid.get(k) ?? [];
    list.push(i);
    grid.set(k, list);
  });
  const nearestNode = (p: Vec): number => {
    const cx = Math.floor(p[0] / CELL);
    const cy = Math.floor(p[1] / CELL);
    for (let r = 1; r < 200; r++) {
      let best = -1;
      let bestD = Number.POSITIVE_INFINITY;
      for (let dx = -r; dx <= r; dx++)
        for (let dy = -r; dy <= r; dy++)
          for (const i of grid.get(`${(cx + dx).toString()}|${(cy + dy).toString()}`) ?? []) {
            const d = dist2(p, finalNodes[i] ?? [0, 0]);
            if (d < bestD) [best, bestD] = [i, d];
          }
      if (best >= 0) return best;
    }
    return 0;
  };
  const streetNodes = new Map<number, number[]>();
  for (const [a, b, , s] of segments) {
    const list = streetNodes.get(s) ?? [];
    list.push(a, b);
    streetNodes.set(s, list);
  }

  // Hausadressen aus addr:*; fehlen sie, werden Hausnummern entlang der Wohnstraßen gesetzt.
  const addresses: [number, string, string, number, number, number][] = [];
  const centroid = (refs: readonly string[]): Vec | undefined => {
    const pts = refs
      .map((r) => osm.nodes.get(r))
      .filter((n): n is OsmNode => !!n)
      .map(project);
    if (pts.length === 0) return undefined;
    return [
      pts.reduce((s, p) => s + p[0], 0) / pts.length,
      pts.reduce((s, p) => s + p[1], 0) / pts.length,
    ];
  };
  // Straßen je Name und das erste Stück je Knoten – große Landkreise haben Zehntausende Adressen.
  const streetsByName = new Map<string, number[]>();
  streets.forEach((s, i) => {
    if (!streetNodes.has(i)) return;
    streetsByName.set(s.name, [...(streetsByName.get(s.name) ?? []), i]);
  });
  const segAtNode = new Map<number, (typeof segments)[number]>();
  for (const s of segments) {
    if (!segAtNode.has(s[0])) segAtNode.set(s[0], s);
    if (!segAtNode.has(s[1])) segAtNode.set(s[1], s);
  }
  const addAddress = (streetName: string, number: string, p: Vec) => {
    const town = nearestTown(p);
    const candidates = (streetsByName.get(streetName) ?? []).map((i) => ({ s: streets[i], i }));
    // Gleichnamige Straßen in mehreren Orten: die des Ortes, sonst die nächstgelegene.
    const street =
      candidates.find((x) => x.s?.town === town.id) ??
      candidates
        .map((x) => ({
          ...x,
          d: minOf((streetNodes.get(x.i) ?? []).map((n) => dist2(p, finalNodes[n] ?? [0, 0]))),
        }))
        .sort((a, b) => a.d - b.d)[0];
    if (!street || (street.s?.town !== town.id && candidates.length === 0)) {
      // Straßenname nicht im Netz (Schreibweise, Fußweg): nächster Knoten und dessen Straße.
      const node = nearestNode(p);
      const seg = segAtNode.get(node);
      if (seg) addresses.push([seg[3], number, town.id, Math.round(p[0]), Math.round(p[1]), node]);
      return;
    }
    const own = streetNodes.get(street.i) ?? [];
    const node = own.reduce((best, i) =>
      dist2(p, finalNodes[i] ?? [0, 0]) < dist2(p, finalNodes[best] ?? [0, 0]) ? i : best,
    );
    addresses.push([street.i, number, town.id, Math.round(p[0]), Math.round(p[1]), node]);
  };
  for (const node of osm.nodes.values()) {
    const nr = node.tags['addr:housenumber'];
    const st = node.tags['addr:street'];
    if (nr && st) addAddress(st, nr, project(node));
  }
  const seenAddress = new Set<string>();
  for (const w of osm.ways) {
    const nr = w.tags['addr:housenumber'];
    const st = w.tags['addr:street'];
    if (!nr || !st) continue;
    const c = w.center ? project(w.center) : centroid(w.refs);
    if (!c) continue;
    // Gebäude mit mehreren Eingängen: jede Adresse nur einmal je Ort.
    const key = `${st}|${nr}|${nearestTown(c).id}`;
    if (seenAddress.has(key)) continue;
    seenAddress.add(key);
    addAddress(st, nr, c);
  }
  for (const town of towns) {
    if (addresses.filter((a) => a[2] === town.id).length >= 30) continue;
    // Zu wenige Adressen in OSM: alle 30 m beidseitig Hausnummern an Wohnstraßen des Ortes.
    streets.forEach((s, si) => {
      if (s.town !== town.id || s.roadClass < 4 || s.roadClass > 5) return;
      let odd = 1;
      let even = 2;
      for (const [a, b, , sid] of segments) {
        if (sid !== si) continue;
        const pa = finalNodes[a] ?? [0, 0];
        const pb = finalNodes[b] ?? [0, 0];
        const len = Math.sqrt(dist2(pa, pb));
        const count = Math.floor(len / 30);
        for (let k = 0; k < count; k++) {
          const t = (k + 0.5) / count;
          const x = pa[0] + (pb[0] - pa[0]) * t;
          const y = pa[1] + (pb[1] - pa[1]) * t;
          const nx = (pb[1] - pa[1]) / len;
          const ny = -(pb[0] - pa[0]) / len;
          addresses.push([
            si,
            odd.toString(),
            town.id,
            Math.round(x + nx * 12),
            Math.round(y + ny * 12),
            t < 0.5 ? a : b,
          ]);
          addresses.push([
            si,
            even.toString(),
            town.id,
            Math.round(x - nx * 12),
            Math.round(y - ny * 12),
            t < 0.5 ? a : b,
          ]);
          odd += 2;
          even += 2;
        }
      }
    });
  }
  if (addresses.length === 0) throw new Error('Keine Adressen ableitbar');

  // Einsatzorte im Freien: Mitte überörtlicher Straßen zwischen zwei Orten.
  const roadSections: [number, string, string, number][] = [];
  streets.forEach((s, si) => {
    if (s.town !== null || s.roadClass < 1 || s.roadClass > 3) return;
    const own = streetNodes.get(si) ?? [];
    if (own.length < 2) return;
    const first = nearestTown(finalNodes[own[0] ?? 0] ?? [0, 0]);
    const last = nearestTown(finalNodes[own.at(-1) ?? 0] ?? [0, 0]);
    if (first.id === last.id) return;
    roadSections.push([si, first.id, last.id, own[Math.floor(own.length / 2)] ?? 0]);
  });

  // Einrichtungen: Kliniken und Rettungswachen – Feuerwachen gehören nicht ins Spiel (ADR-0021).
  const facilities = (pred: (t: Readonly<Record<string, string>>) => boolean) => {
    const out: { name: string; p: Vec }[] = [];
    for (const node of osm.nodes.values())
      if (pred(node.tags)) out.push({ name: node.tags.name ?? '', p: project(node) });
    for (const w of osm.ways) {
      const c = pred(w.tags) ? centroid(w.refs) : undefined;
      if (c) out.push({ name: w.tags.name ?? '', p: c });
    }
    return out;
  };
  const hospitalsRaw = facilities((t) => t.amenity === 'hospital');
  const ambulanceRaw = facilities((t) => t.emergency === 'ambulance_station');
  const biggest = towns[0];
  if (!biggest) throw new Error('Kein Ort');
  const center: Vec = [biggest.x, biggest.y];
  if (hospitalsRaw.length === 0) hospitalsRaw.push({ name: `Klinikum ${biggest.name}`, p: center });
  if (ambulanceRaw.length === 0)
    ambulanceRaw.push({ name: `Rettungswache ${biggest.name}`, p: center });

  const recipe = options.recipe;
  const projectLatLon = (lat: number, lon: number): [number, number] => {
    const [x, y] = project({ lat, lon });
    return [Math.round(x), Math.round(y)];
  };
  const hospitals = recipe
    ? recipeHospitals(recipe, projectLatLon)
    : hospitalsRaw.map((h, i) => {
        const town = nearestTown(h.p);
        const name = h.name || `Krankenhaus ${town.name}`;
        return {
          id: `${ns}:kh-${(i + 1).toString()}`,
          name,
          short: name.slice(0, 16),
          level: i === 0 ? 'schwerpunktversorgung' : 'grundversorgung',
          position: [Math.round(h.p[0]), Math.round(h.p[1])],
          departments:
            i === 0
              ? [
                  'innere',
                  'chirurgie',
                  'unfallchirurgie',
                  'neurologie',
                  'stroke',
                  'herzkatheter',
                  'paediatrie',
                  'gynaekologie',
                  'psychiatrie',
                  'intensiv',
                ]
              : ['innere', 'chirurgie'],
          beds:
            i === 0
              ? { innere: 6, chirurgie: 4, unfallchirurgie: 4, stroke: 2, intensiv: 2 }
              : { innere: 4, chirurgie: 3 },
        };
      });
  const stations: unknown[] = recipe ? recipeStations(recipe, projectLatLon) : [];
  if (!recipe)
    ambulanceRaw.forEach((s, i) => {
      const town = nearestTown(s.p);
      const no = (i + 1).toString();
      stations.push({
        id: `${ns}:rw-${no}`,
        name: s.name || `Rettungswache ${town.name}`,
        kind: 'rettungswache',
        position: [Math.round(s.p[0]), Math.round(s.p[1])],
        vehicles: [
          {
            id: `${ns}:rtw-${no}-1`,
            callsign: `Rettung ${town.name} ${no}/83-1`,
            type: 'base:rtw',
          },
          {
            id: `${ns}:rtw-${no}-2`,
            callsign: `Rettung ${town.name} ${no}/83-2`,
            type: 'base:rtw',
          },
          {
            id: `${ns}:ktw-${no}-1`,
            callsign: `Rettung ${town.name} ${no}/85-1`,
            type: 'base:ktw',
            service: { from: 7, to: 19 },
          },
        ],
      });
    });
  const firstHospital = hospitals[0];
  if (firstHospital && !recipe) {
    stations.push({
      id: `${ns}:na-1`,
      name: `Notarztstandort ${firstHospital.name}`,
      kind: 'notarztstandort',
      position: firstHospital.position,
      vehicles: [
        { id: `${ns}:nef-1`, callsign: `Rettung ${biggest.name} 1/82-1`, type: 'base:nef' },
      ],
    });
  }
  // Wald und größter Fluss für die Karte.
  const forests = osm.ways
    .filter((w) => w.tags.landuse === 'forest' || w.tags.natural === 'wood')
    .map((w) => {
      const pts = w.refs
        .map((r) => osm.nodes.get(r))
        .filter((n): n is OsmNode => !!n)
        .map(project);
      const step = Math.max(1, Math.ceil(pts.length / 200));
      return {
        ...(w.tags.name ? { name: w.tags.name } : {}),
        points: pts
          .filter((_, i) => i % step === 0)
          .map(([x, y]) => [Math.round(x), Math.round(y)]),
      };
    })
    .filter((f) => f.points.length >= 3);
  const rivers = osm.ways.filter((w) => w.tags.waterway === 'river');
  const longest = rivers.sort((a, b) => b.refs.length - a.refs.length)[0];
  const riverPoints = longest
    ? longest.refs
        .map((r) => osm.nodes.get(r))
        .filter((n): n is OsmNode => !!n)
        .map(project)
    : [];

  const display = buildDisplay(osm, project, roadWays, (w) => {
    const cls = HIGHWAY_CLASS[w.tags.highway ?? ''] ?? 5;
    if (cls !== 3) return cls;
    const refs = w.refs;
    const mid = osm.nodes.get(refs[Math.floor(refs.length / 2)] ?? '');
    return mid && townAt(project(mid)) ? 4 : 3;
  });

  const width = Math.ceil(maxOf(finalNodes.map((p) => p[0])) + 200);
  const height = Math.ceil(maxOf(finalNodes.map((p) => p[1])) + 200);
  const clampInside = (p: number[]) => [
    Math.min(width, Math.max(0, p[0] ?? 0)),
    Math.min(height, Math.max(0, p[1] ?? 0)),
  ];
  for (const h of hospitals) h.position = clampInside(h.position);
  for (const s of stations as { position: number[] }[]) s.position = clampInside(s.position);

  let seed = 0;
  for (const ch of ns) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const region = {
    id: `${ns}:region`,
    name: options.name,
    center: recipe?.center ?? `ILS ${options.name.replace(/^Landkreis\s+/, '')}`,
    seed,
    size: { width, height },
    geo: {
      originLon: minLon - 200 / metersPerDegLon,
      originLat: minLat - 200 / metersPerDegLat,
      metersPerDegLon,
      metersPerDegLat,
    },
    attribution: `Kartendaten © OpenStreetMap-Mitwirkende, ODbL 1.0 (openstreetmap.org/copyright)${options.dataDate ? `, Stand ${options.dataDate}` : ''}`,
    towns: towns.map((t) => ({
      id: t.id,
      name: t.name,
      kind: t.kind,
      radius: t.radius,
      population: t.population,
      x: Math.round(t.x),
      y: Math.round(t.y),
      blockSize: 120,
    })),
    roads: [],
    ...(riverPoints.length >= 2
      ? {
          river: {
            name: longest?.tags.name ?? 'Fluss',
            points: riverPoints.map(([x, y]) => [Math.round(x), Math.round(y)]),
            width: 20,
          },
        }
      : {}),
    forests,
    display,
    prebuilt: {
      nodes: finalNodes.map(([x, y]) => [x, y]),
      segments: segments.map((s) => [...s]),
      streets,
      addresses,
      roadSections,
    },
  };
  const hospitalIds = hospitals.map((h) => h.id);
  return {
    mod: {
      mod: {
        id: ns,
        name: options.name,
        version: '1.0.0',
        description:
          recipe?.description ??
          `Echte Region aus OpenStreetMap: ${towns.length.toString()} Orte, ${finalNodes.length.toString()} Knoten, ${addresses.length.toString()} Adressen.`,
        replaces: ['stations', 'hospitals', 'transportOrders', 'scenarios'],
      },
      ...(recipe?.settingsOverride ? { settingsOverride: recipe.settingsOverride } : {}),
    },
    region: { region },
    einrichtungen: {
      stations,
      hospitals,
      transportOrders: [
        {
          id: `${ns}:einweisung`,
          name: 'Einweisung zur stationären Aufnahme',
          weight: 4,
          keyword: 'base:ktp',
          toHospitals: hospitalIds,
          leadMinutes: [20, 150],
          pickupMinutes: [8, 15],
          handoverMinutes: [8, 12],
          naca: [1, 2],
          ageRange: [55, 95],
        },
        {
          id: `${ns}:entlassung`,
          name: 'Entlassung nach Hause',
          weight: 4,
          keyword: 'base:ktp',
          fromHospitals: hospitalIds,
          leadMinutes: [30, 120],
          pickupMinutes: [10, 20],
          handoverMinutes: [5, 10],
          naca: [1, 1],
          ageRange: [60, 98],
        },
      ],
    },
  };
}

// ---------------------------------------------------------------------------- Kartenbild

const AREA_KIND: Readonly<Record<string, 'forest' | 'residential' | 'industrial' | 'water'>> = {
  forest: 'forest',
  wood: 'forest',
  residential: 'residential',
  industrial: 'industrial',
  commercial: 'industrial',
  retail: 'industrial',
  water: 'water',
};

function areaKind(tags: Readonly<Record<string, string>>) {
  return AREA_KIND[tags.landuse ?? ''] ?? AREA_KIND[tags.natural ?? ''];
}

/**
 * Kartenbild aus den Wegen, Flächen und der Grenze (ADR-0021). Straßen bleiben unvereinfacht bis
 * auf 2 m, Flächen auf 8 m; sehr kleine Flächen fallen weg.
 */
function buildDisplay(
  osm: OsmData,
  project: (n: { lat: number; lon: number }) => Vec,
  roadWays: readonly OsmWay[],
  roadClass: (w: OsmWay) => number,
) {
  const geomOf = (w: OsmWay): Vec[] =>
    w.geometry
      ? w.geometry.map(([lat, lon]) => project({ lat, lon }))
      : w.refs
          .map((r) => osm.nodes.get(r))
          .filter((n): n is OsmNode => !!n)
          .map(project);
  const roads: [number, string, number[]][] = [];
  for (const w of roadWays) {
    const pts = simplifyLine(geomOf(w), 2);
    if (pts.length < 2) continue;
    roads.push([roadClass(w), w.tags.name ?? w.tags.ref ?? '', flat(pts)]);
  }
  // Große Straßen zuletzt zeichnen lassen: nach Klasse absteigend sortiert.
  roads.sort((a, b) => b[0] - a[0]);

  const areas: ['forest' | 'residential' | 'industrial' | 'water', number[][]][] = [];
  const addArea = (kind: (typeof areas)[number][0], ring: Vec[]) => {
    if (ring.length < 4 || ringArea(ring) < 2500) return;
    const simple = simplifyLine(ring, 8);
    if (simple.length >= 4) areas.push([kind, [flat(simple)]]);
  };
  const waterways: ['river' | 'stream' | 'canal', string, number[]][] = [];
  for (const w of osm.ways) {
    const kind = areaKind(w.tags);
    if (kind) {
      const g = geomOf(w);
      const first = g[0];
      const last = g.at(-1);
      if (first && last && first[0] === last[0] && first[1] === last[1]) addArea(kind, g);
      continue;
    }
    const ww = w.tags.waterway;
    if (ww === 'river' || ww === 'stream' || ww === 'canal') {
      const pts = simplifyLine(geomOf(w), 5);
      if (pts.length >= 2) waterways.push([ww, w.tags.name ?? '', flat(pts)]);
    }
  }
  const boundary: number[][] = [];
  for (const r of osm.relations ?? []) {
    const outer = r.members
      .filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry.length >= 2)
      .map((m) => m.geometry.map(([lat, lon]) => project({ lat, lon })));
    if (r.tags.boundary === 'administrative') {
      for (const ring of joinRings(outer)) boundary.push(flat(simplifyLine(ring, 10)));
      continue;
    }
    const kind = areaKind(r.tags);
    if (kind) for (const ring of joinRings(outer)) addArea(kind, ring);
  }
  // Wasser über Wald und Siedlung zeichnen: Reihenfolge der Flächen nach Art.
  const order = { forest: 0, residential: 1, industrial: 2, water: 3 } as const;
  areas.sort((a, b) => order[a[0]] - order[b[0]]);
  return { roads, areas, waterways, boundary };
}

// Ohne Spread: Zehntausende Knoten sprengen sonst den Aufrufstapel.
function minOf(values: readonly number[]): number {
  let m = Infinity;
  for (const v of values) if (v < m) m = v;
  return m;
}

function maxOf(values: readonly number[]): number {
  let m = -Infinity;
  for (const v of values) if (v > m) m = v;
  return m;
}

/** Bewohner je Adresse, wenn kein Gesamtwert bekannt ist (Annahme: ländlicher Raum, ~2,8). */
const PEOPLE_PER_ADDRESS = 2.8;

/**
 * Einwohner der Orte ohne OSM-Angabe aus der Zahl ihrer Adressen schätzen. Ist die Einwohnerzahl
 * der ganzen Region bekannt (Rezept), wird der Rest auf die Orte ohne Angabe verteilt. Radius und
 * Art folgen danach aus der Größe – Ortsteile ohne Angabe wären sonst alle gleich groß.
 */
function estimatePopulation(
  osm: OsmData,
  towns: {
    x: number;
    y: number;
    radius: number;
    population: number;
    kind: string;
    tagged?: boolean;
  }[],
  project: (n: { lat: number; lon: number }) => Vec,
  total: number | undefined,
): void {
  const counts = new Map<(typeof towns)[number], number>();
  const count = (p: Vec) => {
    let best = towns[0];
    let bestD = Infinity;
    for (const t of towns) {
      const d = dist2(p, [t.x, t.y]);
      if (d < bestD) [best, bestD] = [t, d];
    }
    if (best) counts.set(best, (counts.get(best) ?? 0) + 1);
  };
  for (const n of osm.nodes.values())
    if (n.tags['addr:housenumber'] && n.tags['addr:street']) count(project(n));
  for (const w of osm.ways)
    if (w.center && w.tags['addr:housenumber'] && w.tags['addr:street']) count(project(w.center));
  const untagged = towns.filter((t) => !t.tagged);
  const untaggedAddresses = untagged.reduce((s, t) => s + (counts.get(t) ?? 0), 0);
  if (untaggedAddresses === 0) return;
  const tagged = towns.filter((t) => t.tagged).reduce((s, t) => s + t.population, 0);
  const perAddress =
    total !== undefined && total > tagged
      ? (total - tagged) / untaggedAddresses
      : PEOPLE_PER_ADDRESS;
  for (const t of untagged)
    t.population = Math.max(20, Math.round((counts.get(t) ?? 0) * perAddress));
  for (const t of towns) {
    // Fläche wächst etwa mit der Einwohnerzahl: Radius ~ Wurzel.
    t.radius = Math.max(200, Math.min(4000, Math.round(12 * Math.sqrt(t.population))));
    t.kind = t.population >= 40_000 ? 'kreisstadt' : t.population >= 5000 ? 'stadt' : 'gemeinde';
  }
}

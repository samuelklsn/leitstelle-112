import { RoadClass } from '@ls112/routing';
import { degToRad, detCos, detSin, type Vec } from './geometry';
import type { World } from './types';

/** Minimale GeoJSON-Typen – genug für MapLibre, ohne zusätzliche Abhängigkeit. */
export interface GeoFeature {
  readonly type: 'Feature';
  readonly properties: Readonly<Record<string, string | number | boolean>>;
  readonly geometry:
    | { readonly type: 'Point'; readonly coordinates: readonly [number, number] }
    | { readonly type: 'LineString'; readonly coordinates: readonly (readonly [number, number])[] }
    | {
        readonly type: 'Polygon';
        readonly coordinates: readonly (readonly (readonly [number, number])[])[];
      };
}

export interface GeoCollection {
  readonly type: 'FeatureCollection';
  readonly features: readonly GeoFeature[];
}

export interface WorldMap {
  readonly bounds: readonly [[number, number], [number, number]];
  readonly roads: GeoCollection;
  readonly areas: GeoCollection;
  readonly water: GeoCollection;
  readonly labels: GeoCollection;
  /** Grenze des Bereichs (nur echte Regionen). */
  readonly boundary: GeoCollection;
  readonly attribution: string | null;
}

/** Umrechnung lokaler Meter in Länge/Breite (lineare Näherung, genügt für einen Landkreis). */
export function toLonLat(world: World, x: number, y: number): [number, number] {
  const g = world.region.geo;
  return [round6(g.originLon + x / g.metersPerDegLon), round6(g.originLat + y / g.metersPerDegLat)];
}

function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

const CLASS_NAMES: Record<number, string> = {
  [RoadClass.Motorway]: 'motorway',
  [RoadClass.Primary]: 'primary',
  [RoadClass.Secondary]: 'secondary',
  [RoadClass.Tertiary]: 'tertiary',
  [RoadClass.UrbanMain]: 'urban_main',
  [RoadClass.Residential]: 'residential',
  [RoadClass.Link]: 'link',
};

/**
 * Fügt die Straßenstücke je Straße zu durchgehenden Linien zusammen – weniger Objekte für die
 * Karte und lang genug, damit Straßennamen entlang der Linie Platz finden.
 */
export function streetLines(
  world: World,
): { streetId: number; roadClass: number; nodes: number[] }[] {
  const byStreet = new Map<number, number[]>();
  world.segments.forEach((s, i) => {
    const list = byStreet.get(s.streetId) ?? [];
    list.push(i);
    byStreet.set(s.streetId, list);
  });
  const out: { streetId: number; roadClass: number; nodes: number[] }[] = [];
  for (const [streetId, segs] of byStreet) {
    // Knoten → anliegende Stücke dieser Straße.
    const at = new Map<number, number[]>();
    for (const i of segs) {
      const s = world.segments[i];
      if (!s) continue;
      at.set(s.from, [...(at.get(s.from) ?? []), i]);
      at.set(s.to, [...(at.get(s.to) ?? []), i]);
    }
    const used = new Set<number>();
    const walk = (start: number, first: number) => {
      const nodes = [start];
      let cur = start;
      let seg: number | undefined = first;
      let roadClass: number = world.segments[first]?.roadClass ?? 0;
      while (seg !== undefined && !used.has(seg)) {
        used.add(seg);
        const s = world.segments[seg];
        if (!s) break;
        roadClass = Math.min(roadClass, s.roadClass);
        cur = s.from === cur ? s.to : s.from;
        nodes.push(cur);
        const next = at.get(cur) ?? [];
        // Nur an einfachen Durchgangsknoten weiterlaufen, an Kreuzungen neu beginnen.
        seg = next.length === 2 ? next.find((x) => x !== seg) : undefined;
      }
      out.push({ streetId, roadClass, nodes });
    };
    for (const [n, list] of at) {
      if (list.length === 2) continue;
      for (const s of list) if (!used.has(s)) walk(n, s);
    }
    // Ringe ohne Anfang (z. B. ein Kreisverkehr).
    for (const s of segs) {
      const seg = world.segments[s];
      if (seg && !used.has(s)) walk(seg.from, s);
    }
  }
  return out;
}

/** Flache Koordinatenliste [x0, y0, x1, y1, …] in Länge/Breite. */
function flatToLonLat(world: World, flat: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2)
    out.push(toLonLat(world, flat[i] ?? 0, flat[i + 1] ?? 0));
  return out;
}

/** Statische Kartendaten der Welt (einmal je Fenster übertragen). */
export function worldToMap(world: World): WorldMap {
  const ll = (p: Vec) => toLonLat(world, p[0], p[1]);
  const node = (i: number): Vec => [world.graph.x[i] ?? 0, world.graph.y[i] ?? 0];
  const display = world.region.display;

  // Echte Region: das detaillierte Kartenbild aus dem Regionspaket (ADR-0021).
  const roads: GeoFeature[] = display
    ? display.roads.map(([cls, name, line]) => ({
        type: 'Feature',
        properties: { cls: CLASS_NAMES[cls] ?? 'residential', name },
        geometry: { type: 'LineString', coordinates: flatToLonLat(world, line) },
      }))
    : streetLines(world).map((l) => ({
        type: 'Feature',
        properties: {
          cls: CLASS_NAMES[l.roadClass] ?? 'residential',
          name: world.streets[l.streetId]?.name ?? '',
        },
        geometry: { type: 'LineString', coordinates: l.nodes.map((n) => ll(node(n))) },
      }));

  const circle = (cx: number, cy: number, r: number): [number, number][] => {
    const ring: [number, number][] = [];
    for (let k = 0; k <= 32; k++) {
      const a = degToRad((k % 32) * 11.25);
      ring.push(ll([cx + detCos(a) * r, cy + detSin(a) * r]));
    }
    return ring;
  };

  const displayAreas: GeoFeature[] = (display?.areas ?? []).map(([kind, rings]) => ({
    type: 'Feature',
    properties: { kind, name: '' },
    geometry: { type: 'Polygon', coordinates: rings.map((r) => flatToLonLat(world, r)) },
  }));
  const areas: GeoFeature[] = display
    ? displayAreas
    : [
        ...world.region.forests.map((f): GeoFeature => ({
          type: 'Feature',
          properties: { kind: 'forest', name: f.name ?? '' },
          geometry: {
            type: 'Polygon',
            coordinates: [[...f.points, f.points[0] ?? [0, 0]].map((p) => ll([p[0], p[1]]))],
          },
        })),
        ...world.towns.map((t): GeoFeature => ({
          type: 'Feature',
          properties: { kind: 'town', name: t.name },
          geometry: { type: 'Polygon', coordinates: [circle(t.x, t.y, t.radius * 1.02)] },
        })),
      ];

  const displayWater: GeoFeature[] = (display?.waterways ?? []).map(([kind, name, line]) => ({
    type: 'Feature',
    properties: { kind, name, width: kind === 'river' ? 20 : 4 },
    geometry: { type: 'LineString', coordinates: flatToLonLat(world, line) },
  }));
  const water: GeoFeature[] = display
    ? displayWater
    : world.region.river
      ? [
          {
            type: 'Feature',
            properties: {
              kind: 'river',
              name: world.region.river.name,
              width: world.region.river.width,
            },
            geometry: {
              type: 'LineString',
              coordinates: world.region.river.points.map((p) => ll([p[0], p[1]])),
            },
          },
        ]
      : [];

  const labels: GeoFeature[] = world.towns.map((t) => ({
    type: 'Feature',
    properties: { kind: t.kind, name: t.name, population: t.population },
    geometry: { type: 'Point', coordinates: ll([t.x, t.y]) },
  }));

  const { width, height } = world.region.size;
  return {
    bounds: [ll([0, 0]), ll([width, height])],
    roads: { type: 'FeatureCollection', features: roads },
    areas: { type: 'FeatureCollection', features: areas },
    water: { type: 'FeatureCollection', features: water },
    labels: { type: 'FeatureCollection', features: labels },
    boundary: {
      type: 'FeatureCollection',
      features: (display?.boundary ?? []).map((ring) => ({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: flatToLonLat(world, ring) },
      })),
    },
    attribution: world.region.attribution ?? null,
  };
}

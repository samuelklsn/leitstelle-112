/**
 * Rezept einer Region (ADR-0021): Wachen, Fahrzeuge, Kliniken und Einstellungen, die OSM nicht
 * liefert. Standorte stehen als [Breite, Länge] im Rezept, die Ausstattung ist eine dokumentierte
 * Annahme. Ohne Rezept leitet der Builder alles aus den OSM-Einrichtungen ab (ADR-0020).
 */
import { parse } from 'yaml';

export type RecipeVehicleType =
  'rtw' | 'nef' | 'ktw' | 'itw' | 'naw' | 'rth' | 'lna' | 'orgl' | 'gwsan';

export interface RecipeVehicle {
  readonly type: RecipeVehicleType;
  readonly count?: number;
  /** Eigener Funkrufname (z. B. für den Rettungshubschrauber). */
  readonly callsign?: string;
  /** Laufende Nummer des ersten Fahrzeugs dieses Typs (Standard: fortlaufend ab 1). */
  readonly number?: number;
  readonly service?: Readonly<Record<string, number | boolean>>;
}

export interface RecipeStation {
  readonly name: string;
  readonly kind: 'rettungswache' | 'notarztstandort' | 'luftrettung';
  /** Wachennummer im Funkrufnamen. */
  readonly number: number;
  /** Ortsname im Funkrufnamen. */
  readonly town: string;
  readonly at: readonly [number, number];
  readonly reserve?: boolean;
  readonly turnout?: {
    readonly day: readonly [number, number];
    readonly night: readonly [number, number];
  };
  readonly callsignPrefix?: string;
  readonly vehicles: readonly RecipeVehicle[];
}

export interface RecipeHospital {
  readonly name: string;
  readonly short: string;
  readonly level: string;
  readonly at: readonly [number, number];
  readonly departments: readonly string[];
  readonly beds: Readonly<Record<string, number>>;
}

export interface RegionRecipe {
  readonly id: string;
  readonly name: string;
  readonly osmName: string;
  readonly adminLevel?: number;
  /** Einwohner der ganzen Region; verteilt auf Orte ohne OSM-Angabe nach Adressen. */
  readonly population?: number;
  readonly center: string;
  readonly description?: string;
  readonly settingsOverride?: Readonly<Record<string, unknown>>;
  readonly stations: readonly RecipeStation[];
  readonly hospitals: readonly RecipeHospital[];
}

/** Liest ein Rezept aus YAML und prüft das Nötigste. */
export function parseRecipe(text: string): RegionRecipe {
  const r = parse(text) as RegionRecipe;
  if (!r.id || !r.name || !r.osmName) throw new Error('Rezept braucht id, name und osmName');
  if (!Array.isArray(r.stations) || !Array.isArray(r.hospitals))
    throw new Error('Rezept braucht stations und hospitals');
  return r;
}

/** Kennzahl im Funkrufnamen je Fahrzeugtyp. */
const RADIO_CODE: Readonly<Record<RecipeVehicleType, string>> = {
  rtw: '83',
  nef: '82',
  ktw: '85',
  itw: '81',
  naw: '84',
  rth: '10',
  lna: '01',
  orgl: '02',
  gwsan: '58',
};

/** Wachen eines Rezepts im Inhaltsformat; `project` rechnet [Breite, Länge] in lokale Meter. */
export function recipeStations(
  recipe: RegionRecipe,
  project: (lat: number, lon: number) => [number, number],
): unknown[] {
  return recipe.stations.map((s, si) => {
    const counters = new Map<RecipeVehicleType, number>();
    const vehicles = s.vehicles.flatMap((v) => {
      const out: unknown[] = [];
      for (let k = 0; k < (v.count ?? 1); k++) {
        const next = k === 0 && v.number !== undefined ? v.number : (counters.get(v.type) ?? 0) + 1;
        counters.set(v.type, next);
        const no = `${s.number.toString()}/${RADIO_CODE[v.type]}-${next.toString()}`;
        out.push({
          id: `${recipe.id}:${v.type}-${s.number.toString()}-${RADIO_CODE[v.type]}-${next.toString()}`,
          callsign: v.callsign ?? `${s.callsignPrefix ?? 'Rettung'} ${s.town} ${no}`,
          type: `base:${v.type}`,
          ...(v.service ? { service: v.service } : {}),
        });
      }
      return out;
    });
    return {
      id: `${recipe.id}:wache-${(si + 1).toString()}`,
      name: s.name,
      kind: s.kind,
      position: project(s.at[0], s.at[1]),
      ...(s.reserve ? { reserve: true } : {}),
      ...(s.turnout ? { turnout: s.turnout } : {}),
      vehicles,
    };
  });
}

export function recipeHospitals(
  recipe: RegionRecipe,
  project: (lat: number, lon: number) => [number, number],
): {
  id: string;
  name: string;
  short: string;
  level: string;
  position: number[];
  departments: readonly string[];
  beds: Readonly<Record<string, number>>;
}[] {
  return recipe.hospitals.map((h, i) => ({
    id: `${recipe.id}:kh-${(i + 1).toString()}`,
    name: h.name,
    short: h.short,
    level: h.level,
    position: project(h.at[0], h.at[1]),
    departments: h.departments,
    beds: h.beds,
  }));
}

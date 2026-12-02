/**
 * Einstiegspunkt des Sim-Hosts (Electron utilityProcess, ADR-0005).
 * Lädt die Inhalte, verwaltet Spielstände, empfängt MessagePorts der Fenster und betreibt den Takt.
 */
import { randomInt } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { MessagePortMain } from 'electron';
import { loadWithMods } from '@ls112/content/node';
import { hashString32, simTimeFrom } from '@ls112/sim';
import type { HostMessage, RegionOption, StartPreset } from '@ls112/protocol';
import { createLogger } from '../shared/logger';
import { writeCrashReport } from '../shared/crash';
import { SimHost, type ClientPort } from './host';
import { SqliteSaveStore, type SaveStore } from './saves';

const LOOP_INTERVAL_MS = 50;

const env = process.env;
const logDir = env.LS112_LOG_DIR ?? '.';
const crashDir = env.LS112_CRASH_DIR ?? '.';
const appVersion = env.LS112_APP_VERSION ?? '0.0.0';
const log = createLogger(logDir, 'sim-host');

const started = performance.now();
const contentDir = env.LS112_CONTENT_DIR ?? 'content/base';
const modsDir = env.LS112_MODS_DIR;
const regionsDir = env.LS112_REGIONS_DIR ?? 'content/regions';

/**
 * Mitgelieferte Regionen (ADR-0021): je Unterordner von `content/regions` mit `mod.json`, dazu
 * der fiktive Übungslandkreis der Basis (ID `base`).
 */
function listRegions(): RegionOption[] {
  const out: RegionOption[] = [];
  if (existsSync(regionsDir))
    for (const folder of readdirSync(regionsDir).sort()) {
      const file = join(regionsDir, folder, 'mod.json');
      if (!statSync(join(regionsDir, folder)).isDirectory() || !existsSync(file)) continue;
      try {
        const meta = (
          JSON.parse(readFileSync(file, 'utf8')) as {
            mod?: { name?: unknown; description?: unknown };
          }
        ).mod;
        if (typeof meta?.name !== 'string') continue;
        out.push({
          id: folder,
          name: meta.name,
          ...(typeof meta.description === 'string' ? { description: meta.description } : {}),
        });
      } catch (error) {
        log.warn({ err: error, folder }, 'Region übersprungen');
      }
    }
  return out;
}
const regions = listRegions();

/** Basis, Region und Mods (ADR-0019, ADR-0021); fehlerhafte Mods werden übersprungen. */
function loadAll(region: string) {
  const result = loadWithMods(
    contentDir,
    modsDir,
    region === 'base' ? undefined : { id: region, dir: join(regionsDir, region) },
  );
  for (const m of result.mods)
    if (!m.ok) log.warn({ mod: m.folder, problems: m.problems }, 'Mod übersprungen');
  return result;
}

// Standard: die erste echte Region (Landkreis Fulda), sonst der Übungslandkreis.
const wanted = env.LS112_REGION ?? regions[0]?.id ?? 'base';
let region = wanted;
let loaded: ReturnType<typeof loadAll>;
try {
  loaded = loadAll(region);
} catch (error) {
  log.error({ err: error, region }, 'Region nicht ladbar – Übungslandkreis wird geladen');
  region = 'base';
  loaded = loadAll(region);
}
const content = loaded.bundle;
let store: SaveStore | undefined;
try {
  store = env.LS112_SAVE_FILE ? new SqliteSaveStore(env.LS112_SAVE_FILE) : undefined;
} catch (error) {
  log.error({ err: error }, 'Spielstand-Datenbank nicht verfügbar – Speichern deaktiviert');
}

/**
 * Spielbeginn (Ortszeit): heutiger Schichtbeginn oder der nächste passende Tag einer Jahreszeit.
 * Die Silvesternacht beginnt mit dem Nachtdienst um 19 Uhr. Der Host darf die Systemzeit lesen.
 */
function shiftStart(preset: StartPreset = 'today'): number {
  const now = new Date();
  const year = now.getFullYear();
  const hour = content.settings.shift.startHour;
  const month = now.getMonth() + 1;
  switch (preset) {
    case 'winter':
      return simTimeFrom(month === 1 && now.getDate() <= 20 ? year : year + 1, 1, 20, hour);
    case 'summer':
      return simTimeFrom(month <= 7 ? year : year + 1, 7, 18, hour);
    case 'newYear':
      return simTimeFrom(year, 12, 31, 19);
    case 'today':
    case 'drill':
    case 'daily':
      return simTimeFrom(year, month, now.getDate(), hour);
  }
}

const fixedSeed = env.LS112_SEED ? Number(env.LS112_SEED) >>> 0 : undefined;
// Nur für Tests: höheres Notrufaufkommen, damit kurze E2E-Läufe genug zu tun haben.
const rate = env.LS112_E2E === '1' && env.LS112_CALL_RATE ? Number(env.LS112_CALL_RATE) : 1;

const host = new SimHost({
  content,
  log,
  ...(store ? { store } : {}),
  newSeed: () => fixedSeed ?? randomInt(0, 2 ** 32 - 1),
  dailySeed: () => {
    const now = new Date();
    const date = `${now.getFullYear().toString()}-${(now.getMonth() + 1).toString().padStart(2, '0')}-${now.getDate().toString().padStart(2, '0')}`;
    return { seed: hashString32(`ls112-tag-${date}`), date };
  },
  startTime: shiftStart,
  mods: loaded.mods,
  regions: [
    ...regions,
    {
      id: 'base',
      // Name des Übungslandkreises: aus der Basis allein (die geladene Region überdeckt ihn).
      name:
        region === 'base'
          ? content.region.name
          : loadWithMods(contentDir, undefined).bundle.region.name,
      description: 'Fiktiver Übungslandkreis – klein und übersichtlich zum Einstieg.',
    },
  ],
  region,
  reloadContent: (next = region) => {
    const result = loadAll(next);
    region = next;
    return { content: result.bundle, mods: result.mods };
  },
  scenarioStart: (hour, month) => {
    const now = new Date();
    const m = month ?? now.getMonth() + 1;
    // Nächster passender Monat ab heute (das Datum selbst ist für Szenarien nebensächlich).
    const year = m < now.getMonth() + 1 ? now.getFullYear() + 1 : now.getFullYear();
    return simTimeFrom(year, m, month === undefined ? now.getDate() : 15, hour);
  },
  callRateFactor: Number.isFinite(rate) && rate > 0 ? rate : 1,
});

// Nach einem Absturz: letzten automatischen Spielstand laden.
if (env.LS112_RESUME === '1') {
  const id = store?.latestAuto();
  if (id !== undefined && host.loadGame(id)) log.info({ id }, 'Nach Absturz fortgesetzt');
}
log.info(
  {
    seed: host.sim.config.seed,
    appVersion,
    startupMs: Math.round(performance.now() - started),
    nodes: host.sim.world.graph.nodeCount,
  },
  'Sim-Host gestartet',
);

function crash(error: unknown): never {
  const file = writeCrashReport(
    crashDir,
    {
      process: 'sim-host',
      appVersion,
      extra: {
        seed: host.sim.config.seed,
        tick: host.sim.tick,
        // Letzte Befehle: damit lässt sich der Absturz per Replay nachstellen.
        lastCommands: host.sim.commandLog().slice(-200),
      },
    },
    error,
  );
  log.fatal({ err: error, crashReport: file }, 'Sim-Host abgestürzt');
  log.flush();
  process.exit(1);
}

process.on('uncaughtException', crash);
process.on('unhandledRejection', crash);

function wrapPort(port: MessagePortMain): ClientPort {
  return {
    postMessage: (message: HostMessage) => {
      port.postMessage(message);
    },
    onMessage: (listener) =>
      port.on('message', (event) => {
        listener(event.data);
      }),
    onClose: (listener) => port.on('close', listener),
  };
}

process.parentPort.on('message', (event) => {
  const data = event.data as { type?: unknown } | undefined;
  if (data?.type === 'connect-window') {
    const port = event.ports[0];
    if (!port) return;
    host.addClient(wrapPort(port));
    port.start();
  } else if (data?.type === 'reload-content') {
    host.reloadContent();
  } else if (data?.type === 'shutdown') {
    // Beim Beenden den aktuellen Stand sichern.
    host.save('auto', 'Beim Beenden');
    store?.close();
    log.flush();
    process.exit(0);
  } else if (data?.type === 'crash-test' && env.LS112_E2E === '1') {
    // Nur für E2E-Tests: provozierter Absturz, um die Wiederherstellung zu prüfen.
    throw new Error('Absichtlicher Testabsturz');
  }
});

let last = performance.now();
setInterval(() => {
  const now = performance.now();
  host.update(now - last);
  last = now;
}, LOOP_INTERVAL_MS);

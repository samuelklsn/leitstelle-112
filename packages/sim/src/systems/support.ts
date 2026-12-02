/**
 * Feuerwehr und Polizei als Hintergrund (ADR-0021).
 *
 * Beide sind im Spiel nicht disponierbar. Der Disponent verständigt sie über die
 * Nachbarleitstelle; ab dann sind sie nach einer gezogenen Anfahrtszeit vor Ort und brauchen ihre
 * Arbeitszeit. Bis dahin wartet die Besatzung – vor dem Patientenkontakt (Tür, Gewalt) oder vor
 * dem Abtransport (eingeklemmt, Tragehilfe). Wer nicht verständigt, bekommt eine Nachforderung im
 * Funk; reagiert er nicht, fordert die Besatzung selbst an – das kostet Zeit und Punkte.
 */
import { rangeInt, type Ctx } from '../context';
import { MS_PER_MINUTE, type SimTime } from '../time';
import type { Agency, IncidentState, RejectReason, SupportReason, VehicleState } from '../types';
import { countError } from './calls';
import { radio } from './vehicles';

export type SupportPhase = 'access' | 'transport';

const AGENCY: Readonly<Record<SupportReason, Agency>> = {
  door: 'fire',
  trapped: 'fire',
  carry: 'fire',
  violence: 'police',
};

const PHASE: Readonly<Record<SupportReason, SupportPhase>> = {
  door: 'access',
  violence: 'access',
  trapped: 'transport',
  carry: 'transport',
};

export function agencyOf(reason: SupportReason): Agency {
  return AGENCY[reason];
}

export function phaseOf(reason: SupportReason): SupportPhase {
  return PHASE[reason];
}

/** Feuerwehr bzw. Polizei verständigen. Wiederholtes Verständigen ändert nichts. */
export function notifyAgency(
  ctx: Ctx,
  incident: IncidentState,
  agency: Agency,
  self = false,
): RejectReason | undefined {
  if (incident.status === 'closed') return 'incidentClosed';
  if (incident.notified?.[agency] !== undefined) return undefined;
  const s = ctx.content.bundle.settings.support;
  incident.notified = { ...incident.notified, [agency]: ctx.state.time };
  const range = agency === 'fire' ? s.fireArriveMinutes : s.policeArriveMinutes;
  const arrival = ctx.state.time + rangeInt(ctx.rng.crews, range) * MS_PER_MINUTE;
  incident.agencyArrival = { ...incident.agencyArrival, [agency]: arrival };
  if (agency === 'police') incident.policeRequested = true;
  const needed = (incident.truth.support ?? []).some((x) => agencyOf(x.reason) === agency);
  // Ohne Anlass verständigt – nur ein Fehler, wenn die Meldung keinen Anlass bot.
  const hinted =
    (incident.report.hints ?? []).some((r) => agencyOf(r) === agency) ||
    (agency === 'police' && (incident.knownDanger === true || incident.truth.danger === true));
  if (!needed && !hinted && !self) addError(incident, 'supportNotNeeded', ctx);
  scheduleReady(ctx, incident);
  return undefined;
}

function addError(
  incident: IncidentState,
  code: 'supportNotNeeded' | 'supportNotNotified',
  ctx: Ctx,
): void {
  if (incident.errors.includes(code)) return;
  incident.errors.push(code);
  countError(ctx, code);
}

/**
 * Bereit ab: `null` = kein Begleitumstand in dieser Phase, `undefined` = es fehlt noch die
 * Verständigung, sonst der Zeitpunkt, ab dem die Besatzung weiterarbeiten kann.
 */
export function readyAt(incident: IncidentState, phase: SupportPhase): SimTime | null | undefined {
  const gates = (incident.truth.support ?? []).filter((x) => phaseOf(x.reason) === phase);
  if (gates.length === 0) return null;
  let at = 0;
  for (const g of gates) {
    const arrival = incident.agencyArrival?.[agencyOf(g.reason)];
    if (arrival === undefined) return undefined;
    at = Math.max(at, arrival + g.workMs);
  }
  return at;
}

/** Plant die Fertig-Meldung für alle Phasen, deren Kräfte verständigt sind. */
function scheduleReady(ctx: Ctx, incident: IncidentState): void {
  for (const phase of ['access', 'transport'] as const) {
    const at = readyAt(incident, phase);
    if (typeof at === 'number')
      ctx.schedule(Math.max(at, ctx.state.time), {
        kind: 'support/ready',
        incidentId: incident.id,
      });
  }
}

/**
 * Die Besatzung braucht Feuerwehr bzw. Polizei für diese Phase. Fehlt die Verständigung, fordert
 * sie im Funk nach (einmal je Kraft) und fordert nach einer Weile selbst an.
 */
export function requestSupport(
  ctx: Ctx,
  incident: IncidentState,
  v: VehicleState,
  phase: SupportPhase,
): void {
  const missing = (incident.truth.support ?? []).filter(
    (x) => phaseOf(x.reason) === phase && incident.notified?.[agencyOf(x.reason)] === undefined,
  );
  for (const g of missing) {
    const agency = agencyOf(g.reason);
    if (incident.supportRequested?.[agency] !== undefined) continue;
    incident.supportRequested = { ...incident.supportRequested, [agency]: ctx.state.time };
    radio(ctx, v, 'supportRequest', g.reason);
    // Der Anrufer hatte es gesagt – der Disponent hätte gleich verständigen können.
    if (g.known) addError(incident, 'supportNotNotified', ctx);
    const after = ctx.content.bundle.settings.support.selfRequestMinutes * MS_PER_MINUTE;
    ctx.schedule(ctx.state.time + after, { kind: 'support/self', incidentId: incident.id, agency });
  }
}

/** Funk an die Besatzung vor Ort: wartet auf die verständigten Kräfte. */
export function reportWaiting(
  ctx: Ctx,
  v: VehicleState,
  incident: IncidentState,
  phase: SupportPhase,
): void {
  const g = (incident.truth.support ?? []).find((x) => phaseOf(x.reason) === phase);
  if (g) radio(ctx, v, 'supportWaiting', g.reason);
}

/** Die Besatzung fordert selbst an, weil die Leitstelle nicht reagiert hat. */
export function onSupportSelf(
  ctx: Ctx,
  incident: IncidentState,
  agency: Agency,
  v: VehicleState | undefined,
): void {
  if (incident.status === 'closed' || incident.notified?.[agency] !== undefined) return;
  if (v) radio(ctx, v, 'supportSelf', agency);
  notifyAgency(ctx, incident, agency, true);
  addError(incident, 'supportNotNotified', ctx);
}

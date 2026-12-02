import { describe, expect, it } from 'vitest';
import type { Simulation } from './simulation';
import { createCall, patientFrom } from './systems/calls';
import { botAct, newSim } from './test-support';
import type { Agency, SimEvent, SupportReason, Truth } from './types';
import { MS_PER_MINUTE } from './time';

function ctxOf(sim: Simulation) {
  return (sim as unknown as { ctx: Parameters<typeof createCall>[0] }).ctx;
}

interface Run {
  readonly events: SimEvent[];
  readonly sim: Simulation;
}

/**
 * Ein Notruf mit festem Begleitumstand, abgearbeitet vom Bot-Disponenten. `notifyAt`: wann der
 * Test Feuerwehr bzw. Polizei verständigt (`'create'` = sobald der Einsatz angelegt ist,
 * `'request'` = erst auf die Nachforderung im Funk, `undefined` = nie).
 */
function run(
  reason: SupportReason,
  known: boolean,
  notifyAt: 'create' | 'request' | undefined,
  agency: Agency = reason === 'violence' ? 'police' : 'fire',
): Run {
  const sim = newSim({ callRateFactor: 0 });
  const ctx = ctxOf(sim);
  const base = patientFrom(ctx, 'base:fall');
  const truth: Truth = {
    ...base,
    addressId: sim.world.houseIds[50] ?? 0,
    patient: true,
    transport: true,
    support: [{ reason, workMs: 10 * MS_PER_MINUTE, known }],
  };
  createCall(ctx, 'emergency', truth);
  const events: SimEvent[] = [];
  for (let t = 0; t < 4 * 3600; t++) {
    if (t % 3 === 0) botAct(sim, { cheat: true });
    const incident = sim.raw.incidents[0];
    if (incident && incident.status !== 'closed' && incident.notified?.[agency] === undefined) {
      const requested = incident.supportRequested?.[agency] !== undefined;
      if (notifyAt === 'create' || (notifyAt === 'request' && requested)) {
        sim.submit({ type: 'incident/notify', incidentId: incident.id, agency });
        sim.flush();
      }
    }
    const step = sim.step();
    events.push(...step);
    if (sim.raw.incidents[0]?.status === 'closed') break;
  }
  return { events, sim };
}

const radioOf = (events: SimEvent[], message: string) =>
  events.filter((e) => e.type === 'radio' && e.message === message);

describe('Feuerwehr und Polizei als Hintergrund (ADR-0021)', () => {
  it('der Anrufer meldet eine eingeklemmte Person – sofort verständigt, keine Wartezeit', () => {
    const { events, sim } = run('trapped', true, 'create');
    const incident = sim.raw.incidents[0];
    expect(incident?.status).toBe('closed');
    expect(radioOf(events, 'supportRequest')).toHaveLength(0);
    expect(radioOf(events, 'supportDone').length).toBeGreaterThan(0);
    expect(incident?.errors).not.toContain('supportNotNotified');
    // Transportfähig erst nach der technischen Rettung.
    const arrival = incident?.agencyArrival?.fire ?? 0;
    expect(incident?.treatmentDoneAt ?? 0).toBeGreaterThanOrEqual(arrival + 10 * MS_PER_MINUTE);
  });

  it('bekannter Hinweis ohne Verständigung: Nachforderung, Fehler, Besatzung fordert selbst an', () => {
    const { events, sim } = run('trapped', true, undefined);
    const incident = sim.raw.incidents[0];
    expect(incident?.status).toBe('closed');
    const request = radioOf(events, 'supportRequest');
    expect(request).toHaveLength(1);
    expect(request[0]?.type === 'radio' && request[0].detail).toBe('trapped');
    expect(radioOf(events, 'supportSelf')).toHaveLength(1);
    expect(incident?.errors).toContain('supportNotNotified');
    expect(sim.raw.shift.errors.supportNotNotified).toBe(1);
  });

  it('verschlossene Tür zeigt sich erst vor Ort – Verständigung auf Nachforderung ist kein Fehler', () => {
    const { events, sim } = run('door', false, 'request');
    const incident = sim.raw.incidents[0];
    expect(incident?.status).toBe('closed');
    expect(radioOf(events, 'supportRequest')).toHaveLength(1);
    expect(radioOf(events, 'supportSelf')).toHaveLength(0);
    expect(incident?.errors ?? []).not.toContain('supportNotNotified');
    // Der Erstbefund kommt erst, wenn die Tür offen ist.
    const assessedAt = events.find(
      (e) => e.type === 'radio' && e.message === 'supportDone' && e.detail === 'access',
    )?.at;
    expect(assessedAt).toBeGreaterThanOrEqual(
      (incident?.agencyArrival?.fire ?? Infinity) + 10 * MS_PER_MINUTE,
    );
  });

  it('Gewalt: die Polizei ist verständigt, die Besatzung wartet auf sie', () => {
    const { sim } = run('violence', true, 'create');
    const incident = sim.raw.incidents[0];
    expect(incident?.status).toBe('closed');
    expect(incident?.policeRequested).toBe(true);
    expect(incident?.errors ?? []).not.toContain('supportNotNotified');
  });

  it('Feuerwehr ohne Anlass verständigt ist ein Fehler', () => {
    const { sim } = run('violence', false, 'create', 'fire');
    expect(sim.raw.incidents[0]?.errors).toContain('supportNotNeeded');
  });

  it('Begleitumstände erscheinen in der Meldung nur, wenn der Anrufer sie erwähnt', () => {
    const sim = newSim({ callRateFactor: 0 });
    const ctx = ctxOf(sim);
    const truth: Truth = {
      ...patientFrom(ctx, 'base:fall'),
      addressId: sim.world.houseIds[10] ?? 0,
      patient: true,
      support: [
        { reason: 'carry', workMs: MS_PER_MINUTE, known: true },
        { reason: 'door', workMs: MS_PER_MINUTE, known: false },
      ],
    };
    const call = createCall(ctx, 'emergency', truth);
    expect(call.report.hints).toEqual(['carry']);
  });
});

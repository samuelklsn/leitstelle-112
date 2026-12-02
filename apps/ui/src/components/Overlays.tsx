import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { START_PRESETS, type SaveInfo, type ShiftStats, type StartPreset } from '@ls112/protocol';
import { formatDuration } from '../format';
import { lookup } from '../lookup';
import { formatBinding } from '../keymap';
import { useSim } from '../sim-store';
import { DiagnosticsButton } from './Settings';
import css from './Dialog.module.css';
import ov from './Overlays.module.css';

export function Modal(props: {
  title: string;
  onClose?: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
}) {
  return (
    <div className={css.backdrop} role="dialog" aria-label={props.title} data-testid={props.testId}>
      <div className={css.dialog}>
        <div className={css.head}>
          <span className={css.title}>{props.title}</span>
          {props.onClose && (
            <button
              type="button"
              className={css.close}
              onClick={props.onClose}
              aria-label="Schließen"
            >
              ✕
            </button>
          )}
        </div>
        <div className={css.body}>{props.children}</div>
        {props.footer && <div className={css.foot}>{props.footer}</div>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------ Start

export function StartScreen() {
  const { t } = useTranslation();
  const world = useSim((s) => s.world);
  const newGame = useSim((s) => s.newGame);
  const openDialog = useSim((s) => s.openDialog);
  const [start, setStart] = useState<StartPreset>('today');
  const [scenario, setScenario] = useState('');
  const catalog = useSim((s) => s.catalog);
  const scenarios = catalog?.scenarios ?? world?.scenarios ?? [];
  const presets = catalog?.hilfsfristPresets ?? world?.hilfsfristPresets ?? [];
  const [hilfsfrist, setHilfsfrist] = useState('');
  const regions = catalog?.regions ?? [];
  const [region, setRegion] = useState('');
  const chosenRegion = region || catalog?.region || '';
  const regionInfo = regions.find((r) => r.id === chosenRegion);
  // Szenarien gehören zur geladenen Region; nach einem Wechsel gelten sie erst im neuen Spiel.
  const sameRegion = chosenRegion === (catalog?.region ?? chosenRegion);
  const extra = {
    ...(scenario && sameRegion ? { scenario } : {}),
    ...(hilfsfrist ? { hilfsfrist } : {}),
    ...(chosenRegion ? { region: chosenRegion } : {}),
  };
  return (
    <div className={ov.start} data-testid="start-screen">
      <div className={ov.startInner}>
        <div className={ov.logo}>
          <span className={ov.logoMark}>112</span>
          <div>
            <h1 className={ov.startTitle}>Leitstelle 112</h1>
            <p className={ov.startSub}>{t('start.subtitle')}</p>
          </div>
        </div>
        <p className={ov.region}>
          {world?.centerName} · {world?.regionName}
        </p>
        {regions.length > 1 && (
          <label className={ov.startPreset}>
            {t('start.region')}
            <select
              value={chosenRegion}
              onChange={(e) => {
                setRegion(e.target.value);
              }}
              data-testid="start-region"
            >
              {regions.map((r) => (
                <option key={r.id} value={r.id} title={r.description}>
                  {r.name}
                </option>
              ))}
            </select>
            {regionInfo?.description && (
              <small className={ov.regionNote}>{regionInfo.description}</small>
            )}
          </label>
        )}
        <div className={ov.cards}>
          <button
            type="button"
            className={ov.card}
            onClick={() => {
              newGame('free', start, extra);
            }}
            data-testid="start-free"
            autoFocus
          >
            <strong>{t('start.free')}</strong>
            <span>
              {t('start.freeText', { region: regionInfo?.name ?? world?.regionName ?? '' })}
            </span>
          </button>
          <button
            type="button"
            className={ov.card}
            onClick={() => {
              newGame('tutorial', undefined, chosenRegion ? { region: chosenRegion } : {});
            }}
            data-testid="start-tutorial"
          >
            <strong>{t('start.tutorial')}</strong>
            <span>{t('start.tutorialText')}</span>
          </button>
          <button
            type="button"
            className={ov.card}
            onClick={() => {
              openDialog({ kind: 'saves' });
            }}
          >
            <strong>{t('start.load')}</strong>
            <span>{t('start.loadText')}</span>
          </button>
        </div>
        <label className={ov.startPreset}>
          {t('start.when')}
          <select
            value={start}
            onChange={(e) => {
              const v = START_PRESETS.find((p) => p === e.target.value);
              if (v) setStart(v);
            }}
            data-testid="start-preset"
          >
            {START_PRESETS.map((p) => (
              <option key={p} value={p}>
                {t(`start.preset.${p}`)}
              </option>
            ))}
          </select>
        </label>
        {scenarios.length > 0 && sameRegion && (
          <label className={ov.startPreset}>
            {t('start.scenario')}
            <select
              value={scenario}
              onChange={(e) => {
                setScenario(e.target.value);
              }}
              data-testid="start-scenario"
            >
              <option value="">{t('start.noScenario')}</option>
              {scenarios.map((s) => (
                <option key={s.id} value={s.id} title={s.description}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {world && presets.length > 0 && (
          <label className={ov.startPreset}>
            {t('start.hilfsfrist')}
            <select
              value={hilfsfrist}
              onChange={(e) => {
                setHilfsfrist(e.target.value);
              }}
              data-testid="start-hilfsfrist"
            >
              <option value="">{world.hilfsfrist.label}</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id} title={p.source}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className={ov.disclaimer}>{t('start.disclaimer')}</p>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------ Auswertung

/** Laufbahn und Bedarfsplanung (ADR-0018). */
function CareerSection() {
  const { t } = useTranslation();
  const world = useSim((s) => s.world);
  const career = useSim((s) => s.host?.view.career);
  const command = useSim((s) => s.command);
  const [station, setStation] = useState('');
  const [kind, setKind] = useState<'rtw' | 'rtwDay' | 'ktw' | 'nef'>('rtw');
  if (!world || !career) return null;
  const rankId = world.career.ranks[career.rank]?.id ?? '';
  const stations = world.stations.filter((s) => s.kind !== 'feuerwache' && !s.reserve);
  const target = station || stations[0]?.id || '';
  const pct =
    career.nextXp !== undefined
      ? Math.min(100, Math.round((100 * career.xp) / career.nextXp))
      : 100;
  return (
    <div className={css.section} data-testid="career">
      <span className={css.label}>{t('career.title')}</span>
      <div>
        <strong>{t(`career.rank.${rankId}`)}</strong> ·{' '}
        {t('career.xp', { xp: career.xp, next: career.nextXp ?? career.xp })} ·{' '}
        {t('career.shifts', { count: career.shifts })}
      </div>
      <div className={css.bar}>
        <div style={{ width: `${pct.toString()}%`, background: 'var(--ok)' }} />
      </div>
      <span className={css.hint}>{t('career.hint')}</span>
      <span className={css.label}>
        {t('career.planning')} · {t('career.budget', { budget: career.budget })}
      </span>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <select
          value={target}
          onChange={(e) => {
            setStation(e.target.value);
          }}
          data-testid="planning-station"
        >
          {stations.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={kind}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'rtw' || v === 'rtwDay' || v === 'ktw' || v === 'nef') setKind(v);
          }}
        >
          {(['rtw', 'rtwDay', 'ktw', 'nef'] as const).map((k) => (
            <option key={k} value={k}>
              {t(`career.kind.${k}`, { cost: world.career.costs[k] })}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={css.btn}
          disabled={!target || career.budget < world.career.costs[kind]}
          onClick={() => {
            command({ type: 'planning/request', stationId: target, kind });
          }}
          data-testid="planning-request"
        >
          {t('career.request')}
        </button>
      </div>
      <span className={css.hint}>{t('career.planningHint')}</span>
    </div>
  );
}

/** Trainingsszenario: Ziele erreicht? (ADR-0019) */
function ScenarioGoals({ quota, errors }: { quota: number; errors: number }) {
  const { t } = useTranslation();
  const world = useSim((s) => s.world);
  const id = useSim((s) => s.host?.view.scenario?.id);
  const catalog = useSim((s) => s.catalog);
  const scenario = (catalog?.scenarios ?? world?.scenarios ?? []).find((x) => x.id === id);
  if (!scenario) return null;
  const goals: [string, boolean][] = [];
  if (scenario.goals.hilfsfristQuota !== undefined)
    goals.push([
      t('scenario.goalQuota', { percent: Math.round(scenario.goals.hilfsfristQuota * 100) }),
      quota >= scenario.goals.hilfsfristQuota * 100,
    ]);
  if (scenario.goals.maxErrors !== undefined)
    goals.push([
      t('scenario.goalErrors', { count: scenario.goals.maxErrors }),
      errors <= scenario.goals.maxErrors,
    ]);
  return (
    <div className={css.section} data-testid="scenario-goals">
      <span className={css.label}>{t('scenario.title', { name: scenario.name })}</span>
      {goals.map(([text, ok]) => (
        <div key={text} className={ok ? css.ok : css.bad}>
          {ok ? '✓' : '✗'} {text}
        </div>
      ))}
    </div>
  );
}

/** Tages-Herausforderung: lokale Bestleistung je Datum (nichts wird versendet). */
function ChallengeLine({ score }: { score: number }) {
  const { t } = useTranslation();
  const challenge = useSim((s) => s.host?.challenge);
  if (!challenge) return null;
  const key = `ls112.daily.${challenge}`;
  let best = Number.NEGATIVE_INFINITY;
  try {
    best = Number(globalThis.localStorage.getItem(key) ?? '-Infinity');
    if (score > best) globalThis.localStorage.setItem(key, score.toString());
  } catch {
    // Kein Speicher verfügbar – dann ohne Bestleistung.
  }
  return (
    <div className={css.hint} data-testid="daily-challenge">
      {t('career.daily', {
        date: challenge,
        best: Number.isFinite(best) ? Math.max(best, score) : score,
      })}
    </div>
  );
}

export function EvaluationDialog({ shift }: { shift: ShiftStats | undefined }) {
  const { t } = useTranslation();
  const world = useSim((s) => s.world);
  const current = useSim((s) => s.host?.view.shift);
  const openDialog = useSim((s) => s.openDialog);
  const s = shift ?? current;
  if (!s || !world) return null;
  const L = lookup(world);
  const quota =
    s.hilfsfristMeasured > 0 ? Math.round((100 * s.hilfsfristMet) / s.hilfsfristMeasured) : 100;
  // Geltende Regel des Spiels (Preset eines Landes oder Vorgabe der Region).
  const hf = useSim.getState().host?.view.hilfsfrist ?? world.hilfsfrist;
  const target = Math.round(hf.targetQuota * 100);
  const errors = Object.entries(s.errors).filter(([, n]) => n > 0);
  const rating =
    quota >= target && errors.length <= 2 ? 'excellent' : quota >= target - 15 ? 'good' : 'poor';
  const duration = (s.endedAt ?? useSim.getState().host?.view.time ?? s.startedAt) - s.startedAt;
  return (
    <Modal
      title={`${t('evaluation.title')} – ${s.endedAt !== undefined ? t('evaluation.finished', { n: s.index }) : t('evaluation.current', { n: s.index })}`}
      onClose={() => {
        openDialog(null);
      }}
      testId="evaluation"
      footer={
        <button
          type="button"
          className={`${css.btn ?? ''} ${css.primary ?? ''}`}
          onClick={() => {
            openDialog(null);
          }}
          autoFocus
        >
          {t('evaluation.continue')}
        </button>
      }
    >
      <div className={ov.rating}>{t(`evaluation.rating.${rating}`)}</div>
      <ScenarioGoals quota={quota} errors={errors.reduce((n, [, c]) => n + c, 0)} />
      <ChallengeLine score={s.score} />
      <div className={css.kpis}>
        <div className={css.kpi}>
          <span>{t('evaluation.score')}</span>
          <strong>{s.score}</strong>
        </div>
        <div className={css.kpi}>
          <span>{t('evaluation.hilfsfrist')}</span>
          <strong className={quota >= target ? css.ok : css.bad}>{quota} %</strong>
        </div>
        {s.fireMeasured > 0 && (
          <div className={css.kpi}>
            <span>{t('evaluation.fire')}</span>
            <strong>{`${Math.round((100 * s.fireMet) / s.fireMeasured).toString()} %`}</strong>
          </div>
        )}
        <div className={css.kpi}>
          <span>{t('evaluation.orders')}</span>
          <strong>
            {s.ordersDone > 0
              ? `${Math.round((100 * s.ordersOnTime) / s.ordersDone).toString()} %`
              : '–'}
          </strong>
        </div>
        <div className={css.kpi}>
          <span>{t('evaluation.response')}</span>
          <strong>
            {formatDuration(s.hilfsfristMeasured ? s.totalResponseMs / s.hilfsfristMeasured : 0)}
          </strong>
        </div>
        <div className={css.kpi}>
          <span>{t('evaluation.answer')}</span>
          <strong>{formatDuration(s.callsAccepted ? s.totalAnswerMs / s.callsAccepted : 0)}</strong>
        </div>
      </div>
      <div className={css.section}>
        <span className={css.label}>{t('evaluation.hilfsfrist')}</span>
        <div>
          {t('evaluation.hilfsfristValue', {
            met: s.hilfsfristMet,
            total: s.hilfsfristMeasured,
            quota,
          })}{' '}
          · <span className={css.hint}>{t('evaluation.target', { label: hf.label })}</span>
        </div>
        <div className={css.bar}>
          <div
            style={{
              width: `${quota.toString()}%`,
              background: quota >= target ? 'var(--ok)' : 'var(--warn)',
            }}
          />
        </div>
      </div>
      <CareerSection />
      <div className={ov.columns}>
        <div className={css.section}>
          <span className={css.label}>
            {t('evaluation.calls')} / {t('evaluation.incidents')}
          </span>
          <div>
            {s.callsReceived} {t('evaluation.calls')} · {s.incidents} {t('evaluation.incidents')} ·{' '}
            {formatDuration(duration)} h
          </div>
          <div>
            {t('evaluation.ordersValue', {
              onTime: s.ordersOnTime,
              done: s.ordersDone,
              received: s.ordersReceived,
            })}
          </div>
          <div>
            {t('evaluation.overtime')}:{' '}
            <strong className={css.mono}>{formatDuration(s.overtimeMs)}</strong>
          </div>
          <span className={css.label}>{t('evaluation.outcomes')}</span>
          {(['gut', 'beeintraechtigt', 'verstorben', 'keinPatient'] as const).map((o) => (
            <div key={o}>
              {t(`outcome.${o}`)}: <strong className={css.mono}>{s.outcomes[o]}</strong>
            </div>
          ))}
        </div>
        <div className={css.section}>
          <span className={css.label}>{t('evaluation.errors')}</span>
          {errors.length === 0 && <div className={css.ok}>{t('evaluation.noErrors')}</div>}
          {errors.map(([code, n]) => (
            <div key={code} className={css.warn}>
              {n}× {t(`error.${code}`)}
            </div>
          ))}
          {s.vehicleBusyMs && (
            <>
              <span className={css.label}>{t('evaluation.utilization')}</span>
              {Object.entries(s.vehicleBusyMs).map(([id, ms]) => {
                const pct = duration > 0 ? Math.round((100 * ms) / duration) : 0;
                return (
                  <div
                    key={id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '90px 1fr 40px',
                      gap: 6,
                      alignItems: 'center',
                    }}
                  >
                    <span className={css.mono}>
                      {L.vehicle(id)?.type} {L.vehicle(id)?.short}
                    </span>
                    <div className={css.bar}>
                      <div style={{ width: `${pct.toString()}%` }} />
                    </div>
                    <span className={css.mono}>{pct}%</span>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------------ Spielstände

export function SavesDialog() {
  const { t } = useTranslation();
  const query = useSim((s) => s.query);
  const send = useSim((s) => s.send);
  const host = useSim((s) => s.host);
  const openDialog = useSim((s) => s.openDialog);
  const [items, setItems] = useState<readonly SaveInfo[]>([]);
  const [name, setName] = useState('');
  const refresh = () => {
    void query({ type: 'saves' }).then((r) => {
      if (r.type === 'saves') setItems(r.items);
    });
  };
  useEffect(refresh, [query]);
  return (
    <Modal
      title={t('saves.title')}
      onClose={() => {
        openDialog(host ? null : { kind: 'start' });
      }}
      testId="saves"
    >
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          className={css.input}
          value={name}
          placeholder={t('saves.name')}
          onChange={(e) => {
            setName(e.target.value);
          }}
          maxLength={60}
        />
        <button
          type="button"
          className={`${css.btn ?? ''} ${css.primary ?? ''}`}
          disabled={name.trim().length === 0}
          onClick={() => {
            send({ type: 'save/write', name });
            setName('');
            setTimeout(refresh, 200);
          }}
        >
          {t('saves.save')}
        </button>
      </div>
      {items.length === 0 && <div className={css.hint}>{t('saves.empty')}</div>}
      <table className={css.table}>
        <tbody>
          {items.map((s) => (
            <tr key={s.id}>
              <td>
                <strong>{s.name}</strong>
                <div className={css.hint}>
                  {s.kind === 'auto' ? t('saves.auto') : t('saves.manual')} ·{' '}
                  {new Date(s.createdAt).toLocaleString('de-DE')}
                </div>
              </td>
              <td className={css.mono}>Schicht {s.shiftIndex}</td>
              <td>
                <button
                  type="button"
                  className={css.btn}
                  onClick={() => {
                    send({ type: 'save/load', id: s.id });
                    openDialog(null);
                  }}
                >
                  {t('saves.load')}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

// ------------------------------------------------------------------------------ Hilfe

export function HelpDialog() {
  const { t } = useTranslation();
  const openDialog = useSim((s) => s.openDialog);
  const keymap = useSim((s) => s.keymap);
  // Belegbare Tasten aus der aktuellen Belegung, feste Dialogtasten dazu.
  const keys: [string, string][] = [
    [formatBinding(keymap.pause), 'space'],
    [`${formatBinding(keymap.speed1)} – ${formatBinding(keymap.speed4)}`, 'speed'],
    [formatBinding(keymap.acceptCall), 'f2'],
    ['Alt+1 – 6', 'alt'],
    [formatBinding(keymap.dispatch), 'f3'],
    [formatBinding(keymap.destination), 'f4'],
    ['Enter', 'enter'],
    ['Strg+Enter', 'ctrlEnter'],
    [formatBinding(keymap.closeDialog), 'esc'],
    [`${formatBinding(keymap.tabIncidents)} – ${formatBinding(keymap.tabRadio)}`, 'tabs'],
    [formatBinding(keymap.windows), 'windows'],
  ];
  return (
    <Modal
      title={t('help.title')}
      onClose={() => {
        openDialog(null);
      }}
    >
      <p>{t('help.flow')}</p>
      <p>{t('help.logistics')}</p>
      <p>
        <button
          type="button"
          className={css.btn}
          onClick={() => {
            openDialog({ kind: 'keys' });
          }}
        >
          {t('help.changeKeys')}
        </button>{' '}
        <DiagnosticsButton />
      </p>
      <p className={css.hint}>{t('diagnostics.hint')}</p>
      <table className={css.table}>
        <tbody>
          {keys.map(([k, id]) => (
            <tr key={id}>
              <td className={css.mono} style={{ width: 140 }}>
                {k}
              </td>
              <td>{t(`help.keys.${id}`)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}

// ------------------------------------------------------------------------------ Tutorial

/** Leitet durch den ersten Einsatz, abgeleitet aus dem sichtbaren Spielzustand. */
export function TutorialCoach() {
  const { t } = useTranslation();
  const host = useSim((s) => s.host);
  const dialog = useSim((s) => s.dialog);
  const progress = useSim((s) => s.maskProgress);
  const [dismissed, setDismissed] = useState(false);
  if (!host || host.mode !== 'tutorial' || dismissed) return null;
  const v = host.view;
  let step = 1;
  const anyStatus = (st: number[]) =>
    v.vehicles.some((x) => x.incidentId !== null && st.includes(x.status));
  if (
    v.incidents.some((i) => i.status === 'closed') ||
    v.vehicles.some((x) => x.task === 'toHospital' || x.task === 'handover')
  )
    step = 9;
  else if (v.vehicles.some((x) => x.task === 'awaitDestination')) step = 8;
  else if (anyStatus([4])) step = 7;
  else if (v.incidents.some((i) => i.vehicleIds.length > 0)) step = 6;
  else if (v.incidents.length > 0) step = 5;
  else if (dialog?.kind === 'call') step = progress.address ? (progress.keyword ? 4 : 3) : 2;
  else if (v.calls.some((c) => c.status === 'talking')) step = 2;
  return (
    <div className={ov.coach} data-testid="tutorial-coach">
      <div className={ov.coachHead}>
        <span>
          {t('tutorial.title')} · {step}/9
        </span>
        <button
          type="button"
          className={css.close}
          onClick={() => {
            setDismissed(true);
          }}
          aria-label={t('tutorial.close')}
        >
          ✕
        </button>
      </div>
      <p>{t(`tutorial.s${step.toString()}`)}</p>
    </div>
  );
}

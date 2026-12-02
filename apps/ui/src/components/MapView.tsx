import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// Der Karten-Worker liegt als eigene Datei vor; Vite kopiert sie als Asset (offline, gleiche Herkunft).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

setWorkerUrl(workerUrl);
import type { IncidentView, VehicleView, WorldInfo } from '@ls112/protocol';
import { lookup } from '../lookup';
import { useSim } from '../sim-store';
import css from './MapView.module.css';

/**
 * Dunkler, eigener Kartenstil (ADR-0021). Beschriftungen zeichnet MapLibre ohne Glyphen-Server
 * direkt mit der Windows-Systemschrift – keine mitgelieferten Schriften, kein Netz.
 */
const FONT = ['Segoe UI'];
const FONT_BOLD = ['Segoe UI Semibold'];

type Expr = unknown;
const zoom = (...stops: [number, number][]): Expr => [
  'interpolate',
  ['exponential', 1.6],
  ['zoom'],
  ...stops.flat(),
];

/** Straßenklassen von unten nach oben: [Klasse, Farbe, Randfarbe, Breite bei z10, z13, z17]. */
const ROADS: readonly [string, string, string, number, number, number][] = [
  ['residential', '#2c3a48', '#0f161e', 0.3, 1.2, 9],
  ['urban_main', '#4a5d71', '#121b25', 0.6, 2.2, 12],
  ['tertiary', '#6b6a52', '#15191d', 0.7, 2.4, 12],
  ['secondary', '#9a8549', '#171a1c', 1, 3, 14],
  ['link', '#b77a2c', '#1a1a1a', 0.8, 2.2, 10],
  ['primary', '#c58a33', '#1a1a1a', 1.4, 3.6, 16],
  ['motorway', '#e0a92a', '#1c1a14', 1.8, 4.2, 18],
];

export function buildStyle(world: WorldInfo): StyleSpecification {
  const roadLayers = ROADS.flatMap(([cls, color, casing, a, b, c]) => {
    const filter = ['==', ['get', 'cls'], cls];
    return [
      {
        id: `road-${cls}-casing`,
        type: 'line',
        source: 'roads',
        filter,
        minzoom: cls === 'residential' ? 12 : 9,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': casing,
          'line-width': zoom([10, a + 0.8], [13, b + 1.4], [17, c + 3]),
        },
      },
      {
        id: `road-${cls}`,
        type: 'line',
        source: 'roads',
        filter,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': color, 'line-width': zoom([10, a], [13, b], [17, c]) },
      },
    ];
  });
  return {
    version: 8,
    sources: {
      areas: { type: 'geojson', data: world.map.areas as never },
      water: { type: 'geojson', data: world.map.water as never },
      roads: { type: 'geojson', data: world.map.roads as never, tolerance: 0.6 },
      labels: { type: 'geojson', data: world.map.labels as never },
      boundary: { type: 'geojson', data: world.map.boundary as never },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#0c1319' } },
      {
        id: 'forest',
        type: 'fill',
        source: 'areas',
        filter: ['==', ['get', 'kind'], 'forest'],
        paint: { 'fill-color': '#0f2219', 'fill-opacity': 0.95 },
      },
      {
        id: 'town',
        type: 'fill',
        source: 'areas',
        filter: ['in', ['get', 'kind'], ['literal', ['town', 'residential']]],
        paint: { 'fill-color': '#182330', 'fill-opacity': 0.95 },
      },
      {
        id: 'industrial',
        type: 'fill',
        source: 'areas',
        filter: ['==', ['get', 'kind'], 'industrial'],
        paint: { 'fill-color': '#1c2029', 'fill-opacity': 0.95 },
      },
      {
        id: 'lake',
        type: 'fill',
        source: 'areas',
        filter: ['==', ['get', 'kind'], 'water'],
        paint: { 'fill-color': '#123b5e' },
      },
      {
        id: 'river',
        type: 'line',
        source: 'water',
        filter: ['in', ['get', 'kind'], ['literal', ['river', 'canal']]],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#1d5687', 'line-width': zoom([10, 1.5], [14, 5], [17, 16]) },
      },
      {
        id: 'stream',
        type: 'line',
        source: 'water',
        filter: ['==', ['get', 'kind'], 'stream'],
        minzoom: 12,
        paint: { 'line-color': '#1a4a72', 'line-width': zoom([12, 0.6], [17, 3]) },
      },
      {
        id: 'boundary',
        type: 'line',
        source: 'boundary',
        paint: {
          'line-color': '#7d5fb0',
          'line-width': zoom([9, 1.2], [15, 2.5]),
          'line-dasharray': [3, 2],
          'line-opacity': 0.8,
        },
      },
      ...roadLayers,
      {
        id: 'road-label',
        type: 'symbol',
        source: 'roads',
        minzoom: 14,
        filter: ['all', ['!=', ['get', 'name'], ''], ['!=', ['get', 'cls'], 'motorway']],
        layout: {
          'symbol-placement': 'line',
          'text-field': ['get', 'name'],
          'text-font': FONT,
          'text-size': zoom([14, 10], [17, 13]),
          'text-max-angle': 35,
          'symbol-spacing': 300,
        },
        paint: {
          'text-color': '#c9d4de',
          'text-halo-color': '#0c1319',
          'text-halo-width': 1.4,
        },
      },
      {
        id: 'town-label',
        type: 'symbol',
        source: 'labels',
        layout: {
          'text-field': ['get', 'name'],
          'text-font': FONT_BOLD,
          'text-size': ['match', ['get', 'kind'], 'kreisstadt', 16, 'stadt', 14, 12],
          'text-transform': 'none',
          'text-padding': 4,
          'symbol-sort-key': ['-', 0, ['get', 'population']],
        },
        minzoom: 9,
        paint: {
          'text-color': '#e6edf3',
          'text-halo-color': '#0c1319',
          'text-halo-width': 1.8,
          'text-opacity': [
            'step',
            ['zoom'],
            ['case', ['>=', ['get', 'population'], 5000], 1, 0],
            10.5,
            ['case', ['>=', ['get', 'population'], 800], 1, 0],
            12,
            1,
          ],
        },
      },
    ] as StyleSpecification['layers'],
  };
}

/**
 * MapLibre setzt eigene Klassen auf das Marker-Element; unsere Darstellung liegt deshalb in einem
 * inneren Element, dessen Klassen wir frei ändern dürfen.
 */
function markerElement(): { outer: HTMLDivElement; inner: HTMLDivElement } {
  const outer = document.createElement('div');
  const inner = document.createElement('div');
  outer.appendChild(inner);
  return { outer, inner };
}

interface Tween {
  marker: Marker;
  el: HTMLDivElement;
  from: [number, number];
  to: [number, number];
  t0: number;
  t1: number;
}

export function MapView() {
  const { t } = useTranslation();
  const world = useSim((s) => s.world);
  const host = useSim((s) => s.host);
  const selectedIncidentId = useSim((s) => s.selectedIncidentId);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre | null>(null);
  const vehicles = useRef(new Map<string, Tween>());
  const incidents = useRef(new Map<string, { marker: Marker; el: HTMLDivElement }>());
  /** Sperrungen (Baustellen, Veranstaltungen) als Marker je Ereignis. */
  const closures = useRef(new Map<string, Marker>());

  // Karte und statische Marker (Orte, Wachen, Kliniken) einmal je Welt anlegen.
  useEffect(() => {
    if (!world || !container.current) return;
    const L = lookup(world);
    const map = new MapLibre({
      container: container.current,
      style: buildStyle(world),
      bounds: world.map.bounds as [[number, number], [number, number]],
      fitBoundsOptions: { padding: 24 },
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      maxZoom: 17,
      minZoom: 9,
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    mapRef.current = map;
    // Editoren: ein Klick auf die Karte liefert lokale Koordinaten (ADR-0019).
    map.on('click', (e) => {
      const pick = useSim.getState().mapPick;
      if (!pick) return;
      pick(
        (e.lngLat.lng - world.geo.originLon) * world.geo.metersPerDegLon,
        (e.lngLat.lat - world.geo.originLat) * world.geo.metersPerDegLat,
      );
    });

    const add = (lonlat: [number, number], cls: string, text: string, title: string) => {
      const { outer, inner } = markerElement();
      inner.className = cls;
      inner.textContent = text;
      inner.title = title;
      new Marker({ element: outer }).setLngLat(lonlat).addTo(map);
    };
    for (const s of world.stations) {
      const doctor = s.kind === 'notarztstandort';
      if (s.kind === 'luftrettung') {
        add(
          L.toLonLat(s.position[0], s.position[1]),
          css.airStation ?? '',
          'LR',
          `${s.name} (${t('map.airStation')})`,
        );
        continue;
      }
      if (s.kind === 'feuerwache') {
        add(
          L.toLonLat(s.position[0], s.position[1]),
          css.fireStation ?? '',
          'FW',
          `${s.name} (${t('map.fireStation')})`,
        );
        continue;
      }
      add(
        L.toLonLat(s.position[0], s.position[1]),
        `${css.station ?? ''} ${doctor ? (css.doctorStation ?? '') : ''}`,
        doctor ? 'NA' : 'RW',
        `${s.name} (${doctor ? t('map.doctor') : t('map.station')})`,
      );
    }
    for (const h of world.hospitals) {
      add(
        L.toLonLat(h.position[0], h.position[1]),
        css.hospital ?? '',
        'H',
        `${h.name} – ${t('map.hospital')}`,
      );
    }

    // Weiche Bewegung: zwischen zwei Zustandsmeldungen (10 Hz) mit 60 FPS interpolieren.
    let frame = 0;
    const animate = () => {
      const now = performance.now();
      for (const tw of vehicles.current.values()) {
        const f = tw.t1 > tw.t0 ? Math.min(1, (now - tw.t0) / (tw.t1 - tw.t0)) : 1;
        const x = tw.from[0] + (tw.to[0] - tw.from[0]) * f;
        const y = tw.from[1] + (tw.to[1] - tw.from[1]) * f;
        tw.marker.setLngLat(L.toLonLat(x, y));
      }
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);

    const vehicleMap = vehicles.current;
    const incidentMap = incidents.current;
    const closureMap = closures.current;
    return () => {
      cancelAnimationFrame(frame);
      vehicleMap.clear();
      incidentMap.clear();
      closureMap.clear();
      map.remove();
      mapRef.current = null;
    };
  }, [world, t]);

  // Fahrzeuge und Einsätze bei jeder Zustandsmeldung aktualisieren.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !world || !host) return;
    const L = lookup(world);
    const now = performance.now();
    for (const v of host.view.vehicles) updateVehicle(map, v, now, L.vehicle(v.id)?.short ?? v.id);
    syncIncidents(
      map,
      host.view.incidents.filter((i) => i.status !== 'closed'),
    );
    syncClosures(map);

    function syncClosures(m: MapLibre) {
      const seen = new Set<string>();
      for (const e of host?.view.world.events ?? []) {
        if (!e.closure) continue;
        seen.add(e.key);
        if (closures.current.has(e.key)) continue;
        const { outer, inner } = markerElement();
        inner.className = css.closure ?? '';
        inner.textContent = '⛔';
        const name = world?.worldEvents.find((x) => x.id === e.eventId)?.name ?? '';
        inner.title = `${name}: ${L.streetName(e.closure.streetId)}`;
        inner.dataset.testid = 'closure-marker';
        const marker = new Marker({ element: outer })
          .setLngLat(L.toLonLat(e.closure.x, e.closure.y))
          .addTo(m);
        closures.current.set(e.key, marker);
      }
      for (const [key, marker] of closures.current) {
        if (!seen.has(key)) {
          marker.remove();
          closures.current.delete(key);
        }
      }
    }

    function updateVehicle(m: MapLibre, v: VehicleView, at: number, label: string) {
      let tw = vehicles.current.get(v.id);
      if (!tw) {
        const { outer, inner: el } = markerElement();
        outer.addEventListener('click', () => {
          const state = useSim.getState();
          const view = state.host?.view.vehicles.find((x) => x.id === v.id);
          state.focusVehicle(v.id);
          if (view?.incidentId) state.selectIncident(view.incidentId);
        });
        const marker = new Marker({ element: outer }).setLngLat(L.toLonLat(v.x, v.y)).addTo(m);
        tw = { marker, el, from: [v.x, v.y], to: [v.x, v.y], t0: at, t1: at };
        vehicles.current.set(v.id, tw);
      }
      const f = tw.t1 > tw.t0 ? Math.min(1, (at - tw.t0) / (tw.t1 - tw.t0)) : 1;
      tw.from = [
        tw.from[0] + (tw.to[0] - tw.from[0]) * f,
        tw.from[1] + (tw.to[1] - tw.from[1]) * f,
      ];
      tw.to = [v.x, v.y];
      tw.t0 = at;
      tw.t1 = at + 120;
      tw.el.className = `${css.vehicle ?? ''} ${css[`fms${v.status.toString()}`] ?? ''} ${v.emergency && v.moving ? (css.blue ?? '') : ''}`;
      tw.el.textContent = `${v.status.toString()} ${label}`;
      tw.el.dataset.testid = 'vehicle-marker';
      // Fahrzeuge auf ihrer Wache (Status 2) zeigt das Wachensymbol – sonst stapeln sie sich.
      // Fahrzeuge auf der Wache (frei oder außer Dienst) zeigt die Wachenmarkierung.
      tw.marker.getElement().style.display =
        (v.status === 2 && v.task === 'idle') || v.task === 'service' ? 'none' : '';
    }

    function syncIncidents(m: MapLibre, list: readonly IncidentView[]) {
      const seen = new Set<string>();
      for (const i of list) {
        seen.add(i.id);
        const a = L.address(i.addressId);
        if (!a) continue;
        let entry = incidents.current.get(i.id);
        if (!entry) {
          const { outer, inner: el } = markerElement();
          outer.addEventListener('click', () => {
            useSim.getState().selectIncident(i.id);
          });
          entry = {
            marker: new Marker({ element: outer }).setLngLat(L.toLonLat(a.x, a.y)).addTo(m),
            el,
          };
          incidents.current.set(i.id, entry);
        }
        entry.marker.setLngLat(L.toLonLat(a.x, a.y));
        // Aufträge sind geplant: Sie blinken erst, wenn der Termin ohne Fahrzeug verstrichen ist.
        const urgent = i.order
          ? i.status === 'open' && i.order.dueAt < (host?.view.time ?? 0)
          : i.status === 'open' || (i.doctorRequested && !i.finding?.needsDoctor) || i.locating;
        entry.el.className = `${css.incident ?? ''} ${i.order ? (css.incidentOrder ?? '') : ''} ${urgent ? (css.incidentUrgent ?? '') : ''} ${i.id === selectedIncidentId ? (css.incidentSelected ?? '') : ''}`;
        entry.el.textContent = L.keywordCode(i.keywordId);
        entry.el.title = `${i.id} – ${L.addressLabel(i.addressId)}`;
      }
      for (const [id, entry] of incidents.current) {
        if (!seen.has(id)) {
          entry.marker.remove();
          incidents.current.delete(id);
        }
      }
    }
  }, [host, world, selectedIncidentId]);

  // Ausgewählten Einsatz in den Blick nehmen – sobald er im Zustand angekommen ist.
  const centered = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !world || !selectedIncidentId || centered.current === selectedIncidentId) return;
    const incident = host?.view.incidents.find((i) => i.id === selectedIncidentId);
    const a = incident ? lookup(world).address(incident.addressId) : undefined;
    if (!a) return;
    centered.current = selectedIncidentId;
    map.easeTo({
      center: lookup(world).toLonLat(a.x, a.y),
      zoom: Math.max(map.getZoom(), 13.2),
      duration: 700,
    });
  }, [selectedIncidentId, world, host]);

  return (
    <div className={css.wrap}>
      <div ref={container} className={css.map} data-testid="map" />
      <div className={css.attribution}>{world?.map.attribution ?? t('map.fictional')}</div>
    </div>
  );
}

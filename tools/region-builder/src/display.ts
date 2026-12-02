/**
 * Kartenbild einer echten Region (ADR-0021): Straßen, Flächen, Gewässer und Grenze in lokalen
 * Metern, vereinfacht nach Douglas-Peucker und als flache Zahlenlisten [x0, y0, x1, y1, …].
 * Nur zum Zeichnen – das Routing nutzt das vereinfachte Netz aus `simplify.ts`.
 */

export type Vec = readonly [number, number];

/** Douglas-Peucker: Punkte, die weniger als `tolerance` Meter von der Sehne abweichen, fallen weg. */
export function simplifyLine(points: readonly Vec[], tolerance: number): Vec[] {
  if (points.length <= 2) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  const tol2 = tolerance * tolerance;
  while (stack.length > 0) {
    const [a, b] = stack.pop() ?? [0, 0];
    const pa = points[a] ?? [0, 0];
    const pb = points[b] ?? [0, 0];
    const dx = pb[0] - pa[0];
    const dy = pb[1] - pa[1];
    const len2 = dx * dx + dy * dy;
    let best = -1;
    let bestD = tol2;
    for (let i = a + 1; i < b; i++) {
      const p = points[i] ?? [0, 0];
      let d: number;
      if (len2 === 0) d = (p[0] - pa[0]) ** 2 + (p[1] - pa[1]) ** 2;
      else {
        const t = Math.max(0, Math.min(1, ((p[0] - pa[0]) * dx + (p[1] - pa[1]) * dy) / len2));
        d = (p[0] - pa[0] - t * dx) ** 2 + (p[1] - pa[1] - t * dy) ** 2;
      }
      if (d > bestD) [best, bestD] = [i, d];
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** Flache, auf ganze Meter gerundete Liste. */
export function flat(points: readonly Vec[]): number[] {
  const out: number[] = [];
  for (const p of points) out.push(Math.round(p[0]), Math.round(p[1]));
  return out;
}

/** Fläche eines Rings (Gaußsche Trapezformel, Betrag). */
export function ringArea(points: readonly Vec[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i] ?? [0, 0];
    const b = points[(i + 1) % points.length] ?? [0, 0];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

/**
 * Setzt Wegstücke (Mitglieder einer Multipolygon-Relation) zu geschlossenen Ringen zusammen.
 * Stücke werden an gleichen Endpunkten verbunden, notfalls umgedreht. Was sich nicht schließt,
 * wird verworfen.
 */
export function joinRings(pieces: readonly (readonly Vec[])[]): Vec[][] {
  const key = (p: Vec) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
  const open = pieces.filter((p) => p.length >= 2).map((p) => [...p]);
  const rings: Vec[][] = [];
  while (open.length > 0) {
    let ring = open.pop() ?? [];
    let grown = true;
    while (grown && key(ring[0] ?? [0, 0]) !== key(ring.at(-1) ?? [0, 0])) {
      grown = false;
      const end = key(ring.at(-1) ?? [0, 0]);
      for (let i = 0; i < open.length; i++) {
        const p = open[i] ?? [];
        if (key(p[0] ?? [0, 0]) === end) ring = [...ring, ...p.slice(1)];
        else if (key(p.at(-1) ?? [0, 0]) === end) ring = [...ring, ...[...p].reverse().slice(1)];
        else continue;
        open.splice(i, 1);
        grown = true;
        break;
      }
    }
    if (ring.length >= 4 && key(ring[0] ?? [0, 0]) === key(ring.at(-1) ?? [0, 0])) rings.push(ring);
  }
  return rings;
}

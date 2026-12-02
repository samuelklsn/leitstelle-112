import { describe, expect, it } from 'vitest';
import { flat, joinRings, ringArea, simplifyLine } from './display';

describe('Kartenbild', () => {
  it('Douglas-Peucker entfernt Punkte auf der Geraden und behält Knicke', () => {
    const line = [
      [0, 0],
      [10, 0.5],
      [20, 0],
      [20, 30],
    ] as const;
    expect(simplifyLine(line, 2)).toEqual([
      [0, 0],
      [20, 0],
      [20, 30],
    ]);
    expect(simplifyLine(line, 0.1)).toHaveLength(4);
  });

  it('rundet auf ganze Meter und berechnet Flächen', () => {
    expect(
      flat([
        [1.4, 2.6],
        [3, 4],
      ]),
    ).toEqual([1, 3, 3, 4]);
    expect(
      ringArea([
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
        [0, 0],
      ]),
    ).toBe(100);
  });

  it('setzt Wegstücke zu Ringen zusammen, auch umgedreht', () => {
    const rings = joinRings([
      [
        [0, 0],
        [10, 0],
      ],
      [
        [10, 10],
        [10, 0],
      ],
      [
        [10, 10],
        [0, 10],
        [0, 0],
      ],
      [
        [50, 50],
        [60, 60],
      ],
    ]);
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(5);
    expect(ringArea(rings[0] ?? [])).toBe(100);
  });
});

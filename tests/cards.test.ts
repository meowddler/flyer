import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/data/aircraft';
import { CARDS } from '../src/data/aircraft/cards';
import { climbRate, instantaneousTurn, topMach } from './performance';

describe('the choosing page', () => {
  it('has one card and one picture for every jet', () => {
    expect(CARDS.map((c) => c.id)).toEqual(AIRCRAFT.map((a) => a.id));
    for (const { id } of CARDS) expect(existsSync(`public/jets/${id}.webp`)).toBe(true);
  });

  it.each(CARDS)('tells the truth about the $id', ({ id, mach, climb, turn }) => {
    const spec = AIRCRAFT.find((a) => a.id === id)!;
    expect(Math.abs(topMach(spec, 12192) - mach)).toBeLessThan(0.05);
    expect(Math.abs(climbRate(spec, 0) / climb - 1)).toBeLessThan(0.03);
    expect(Math.abs(instantaneousTurn(spec, 0).rate / turn - 1)).toBeLessThan(0.03);
  });
});

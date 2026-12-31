import { describe, expect, it } from 'vitest';
import { summaryOf } from '../src/hud/menu';
import { Logbook, type LogFrame, rankOf, readLog } from '../src/input/logbook';
import { readSettings } from '../src/input/settings';

const frame = (over: Partial<LogFrame>): LogFrame => ({
  jet: 'tejas', flight: 1, onGround: false, crashed: false, shotDown: false, airspeed: 200, mach: 0.6, g: 1, height: 500, kills: 0, ...over,
});

describe('logbook', () => {
  it('writes down a whole flight', () => {
    const book = new Logbook();
    book.step(1, frame({ onGround: true, airspeed: 0 }));
    for (let t = 0; t < 60; t++) book.step(1, frame({ g: t === 9 ? 8.5 : 1, height: 500 + t }));
    book.step(1, frame({ kills: 2 }));
    book.step(1, frame({ onGround: true, airspeed: 60, kills: 2 }));
    expect(book.log.landings).toBe(0);
    for (let t = 0; t < 5; t++) book.step(1, frame({ onGround: true, airspeed: 10, kills: 2 }));
    expect(book.log).toMatchObject({ flights: 1, time: 61, kills: 2, landings: 1, crashes: 0, shotDown: 0, topG: 8.5, topHeight: 559, jets: { tejas: 61 } });
  });

  it('counts a loss once, by its cause, and kills again after a new fight', () => {
    const book = new Logbook();
    book.step(1, frame({ kills: 3 }));
    for (let t = 0; t < 5; t++) book.step(1, frame({ crashed: true, shotDown: true, kills: 3 }));
    book.step(1, frame({ flight: 2, kills: 0 }));
    book.step(1, frame({ flight: 2, kills: 1 }));
    for (let t = 0; t < 5; t++) book.step(1, frame({ flight: 2, crashed: true, kills: 1 }));
    expect(book.log).toMatchObject({ flights: 2, kills: 4, shotDown: 1, crashes: 1 });
  });

  it('is not a landing when the jet only rolls or hops', () => {
    const book = new Logbook();
    for (let t = 0; t < 3; t++) book.step(1, frame({}));
    book.step(1, frame({ onGround: true, airspeed: 5 }));
    expect(book.log.landings).toBe(0);
  });

  it('reads what was saved and drops what is broken', () => {
    expect(readLog('{"kills":4,"time":-3,"topG":"9","jets":{"tejas":12,"rafale":null}}')).toMatchObject({ kills: 4, time: 0, topG: 0, jets: { tejas: 12 } });
    for (const broken of [null, 'null', '{', '[]', '{"jets":5}']) expect(readLog(broken).kills).toBe(0);
  });

  it('gives ranks in order', () => {
    const log = readLog(null);
    expect(rankOf(log)).toMatchObject({ name: 'Cadet', share: 0, missing: 30 });
    expect(rankOf({ ...log, kills: 2, landings: 1 })).toMatchObject({ name: 'Cadet', missing: 5 });
    expect(rankOf({ ...log, kills: 3 }).name).toBe('Flying Officer');
    expect(rankOf({ ...log, kills: 9999 })).toMatchObject({ name: 'Air Commodore', next: null, share: 1 });
  });
});

describe('flight plan', () => {
  it('remembers the airbase, and starts at the first one', () => {
    expect(readSettings(null).base).toBe('home');
    expect(readSettings('{"base":"mountain"}').base).toBe('mountain');
    expect(readSettings('{"base":"moon"}').base).toBe('home');
  });

  it('is said in one line', () => {
    const plan = { mode: 'free', base: 'mountain', start: 'shelter', time: 'evening', enemy: 'easy' } as const;
    expect(summaryOf(plan)).toBe('Free flight, from the shelter. Mountain base, evening.');
    expect(summaryOf({ ...plan, start: 'map' })).toBe('Free flight, from your place on the map. Evening.');
    expect(summaryOf({ ...plan, mode: 'practice' })).toBe('Practice over the mountain base. Evening, easy enemy.');
  });
});

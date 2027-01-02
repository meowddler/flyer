import { expect, it } from 'vitest';
import { each, eachOf, finish, spread, type Steps } from '../src/render/steps';

function* work(log: number[]): Steps<number> {
  const doubled = yield* each([1, 2, 3], (n) => { log.push(n); return n * 2; });
  const nested = yield* eachOf(doubled, function* (n, i) { yield; return n + i; });
  return nested.reduce((a, b) => a + b, 0);
}

it('makes the same at once and bit by bit', async () => {
  expect(finish(work([]))).toBe(15);
  expect(await spread(work([]), 0)).toBe(15);
});

it('lets others work in between', async () => {
  const log: string[] = [];
  const busy = function* (): Steps<void> {
    for (let i = 0; i < 4; i++) {
      for (const from = performance.now(); performance.now() - from < 6;);
      log.push('work');
      yield;
    }
  };
  const timer = setInterval(() => log.push('picture'), 1);
  await spread(busy(), 5);
  clearInterval(timer);
  expect(log.join(' ')).toMatch(/work.* picture.* work.* picture.* work/);
});

it('passes on what goes wrong', async () => {
  const broken = function* (): Steps<void> { yield; throw new Error('no part'); };
  await expect(spread(broken(), 0)).rejects.toThrow('no part');
});

/** Long work that stops now and then, so that it can be spread over many pictures. What it makes comes at the end. */
export type Steps<T> = Generator<void, T>;

/** All of it at once. */
export function finish<T>(work: Steps<T>): T {
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

/** The longest that work goes on before it lets the next picture be drawn, ms. */
const SLICE = 4;

/** A little at a time: `rest` is the pause between two slices, ms. */
export async function spread<T>(work: Steps<T>, rest: number): Promise<T> {
  for (;;) {
    const from = performance.now();
    do {
      const step = work.next();
      if (step.done) return step.value;
    } while (performance.now() - from < SLICE);
    await new Promise((done) => { setTimeout(done, rest); });
  }
}

/** Like `map`, with a stop after each. */
export function* each<T, R>(list: readonly T[], make: (item: T, i: number) => R): Steps<R[]> {
  const made: R[] = [];
  for (const [i, item] of list.entries()) {
    made.push(make(item, i));
    yield;
  }
  return made;
}

/** The same for work that has stops of its own. */
export function* eachOf<T, R>(list: readonly T[], make: (item: T, i: number) => Steps<R>): Steps<R[]> {
  const made: R[] = [];
  for (const [i, item] of list.entries()) {
    made.push(yield* make(item, i));
    yield;
  }
  return made;
}

/** The pages of the menu. */
export type MenuPage = 'main' | 'plan' | 'log' | 'settings' | 'keys';

/** Where the player is, as far as the menus go. */
export interface Place {
  /** A start is under way. */
  opening: boolean;
  choosing: boolean;
  /** The map is open. */
  map?: boolean;
  /** The menu page in sight, or null while flying. */
  page: MenuPage | null;
  /** There is a flight to go back to. */
  started: boolean;
}

/** What Esc does there. The key list handles its own. */
export function onEscape({ opening, choosing, map, page, started }: Place): 'none' | 'leave-map' | 'leave-chooser' | 'main-page' | 'pause' | 'resume' {
  if (opening) return 'none';
  if (map) return 'leave-map';
  if (choosing) return 'leave-chooser';
  if (page === null) return 'pause';
  if (page !== 'main') return 'main-page';
  return started ? 'resume' : 'none';
}

/** The item an arrow key moves to, round from the last to the first. -1 stands for none yet. */
export function stepTo(current: number, count: number, key: string): number | null {
  if (count === 0) return null;
  if (key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowUp') return current <= 0 ? count - 1 : current - 1;
  return null;
}

/** Where an item is in the window, in pixels. */
export interface Box { left: number; top: number; right: number; bottom: number }

/** On a page of tiles, the item an arrow key moves to: the nearest one on that side, one in the same row or column first. Null if there is none. */
export function nearestTo(current: number, boxes: readonly Box[], key: string): number | null {
  const from = boxes[current];
  const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
  if (!from || !way) return null;
  const [x, y] = way as [number, number];
  const middle = (b: Box): [number, number] => [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
  let best: number | null = null;
  let least = Infinity;
  boxes.forEach((to, i) => {
    const [dx, dy] = [middle(to)[0] - middle(from)[0], middle(to)[1] - middle(from)[1]];
    const along = dx * x + dy * y;
    if (i === current || along <= 1) return;
    // How far they miss each other sideways: nothing if they share a row or a column.
    const beside = x ? Math.max(0, to.top - from.bottom, from.top - to.bottom) : Math.max(0, to.left - from.right, from.left - to.right);
    // Something in no common row or column counts only if it lies wholly on that side.
    const beyond = x ? (x > 0 ? to.left >= from.right : to.right <= from.left) : y > 0 ? to.top >= from.bottom : to.bottom <= from.top;
    if (beside && !beyond) return;
    const cost = along + 4 * beside + 0.2 * Math.abs(x ? dy : dx);
    if (cost < least) [best, least] = [i, cost];
  });
  return best;
}

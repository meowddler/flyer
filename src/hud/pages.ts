/** Where the player is, as far as the menus go. */
export interface Place {
  /** A start is under way. */
  opening: boolean;
  choosing: boolean;
  /** The menu page in sight, or null while flying. */
  page: 'main' | 'settings' | null;
  /** There is a flight to go back to. */
  started: boolean;
}

/** What Esc does there. The key list handles its own. */
export function onEscape({ opening, choosing, page, started }: Place): 'none' | 'leave-chooser' | 'main-page' | 'pause' | 'resume' {
  if (opening) return 'none';
  if (choosing) return 'leave-chooser';
  if (page === 'settings') return 'main-page';
  if (page === null) return 'pause';
  return started ? 'resume' : 'none';
}

/** The item an arrow key moves to, round from the last to the first. -1 stands for none yet. */
export function stepTo(current: number, count: number, key: string): number | null {
  if (count === 0) return null;
  if (key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowUp') return current <= 0 ? count - 1 : current - 1;
  return null;
}

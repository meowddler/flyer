/** Longest wait behind the loading screen, ms: on a slow connection the menu comes before the jet, with a bar of its own, as when another jet is picked. */
const PATIENCE = 8000;
const TURN = 520;

/**
 * The loading screen. It is written into `index.html`, look and all, so that it is there with the browser's very first picture: everything else arrives
 * later, and until then the window would be white. This only moves its line on, and lets it melt into the menu once there is something to see.
 */
export class Boot {
  private readonly root = document.getElementById('boot');
  private share = 0;

  /** `land` is done when there is a picture behind the menu, with or without the jet. */
  constructor(land: Promise<unknown>) {
    void Promise.all([land, new Promise((late) => { setTimeout(late, PATIENCE); })]).then(() => this.finish());
  }

  /** How much is done, 0 to 1. It never goes back. */
  reach(share: number): void {
    this.share = Math.max(this.share, share);
    this.root?.style.setProperty('--done', String(this.share));
  }

  /** Once the next two pictures have been drawn, the title goes to its place in the menu and the rest fades away. */
  finish(): void {
    const { root } = this;
    if (!root || root.dataset['going']) return;
    root.dataset['going'] = 'yes';
    this.reach(1);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const [title, place] = [root.querySelector('b')!, document.querySelector('#menu-title svg')!];
      const [from, to] = [title.getBoundingClientRect(), place.getBoundingClientRect()];
      // The menu's tiles rise from now on, not unseen while everything loads.
      document.documentElement.classList.remove('booting');
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const how = { duration: TURN, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' } as const;
      if (!still) title.animate({ translate: `${to.left - from.left}px ${to.top - from.top}px`, scale: String(to.width / from.width) }, how);
      // Until now the menu's own title was under the loading screen: painting it for the first time takes up to half a second. The moving one stands in for it.
      document.documentElement.classList.add('melting');
      root.classList.add('going');
      setTimeout(() => {
        root.remove();
        document.documentElement.classList.remove('melting');
      }, TURN);
    }));
  }
}

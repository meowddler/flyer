import type { Body } from '../sim/body';
import { element } from './menu';

/** What the pilot can still see: a veil over the picture and the display, under the menus. It costs nothing while sight is good. */
export class Sight {
  private readonly veil = element('sight');
  private readonly note = element('sight-note');
  private shown = '';

  update(body: Body): void {
    const { out } = body;
    // In steps too small to see, so that it is redrawn only when it changes, and is really gone at the end.
    const [grey, tunnel, black, red] = [body.grey, body.tunnel, body.black, body.red].map((v) => Math.round(v * 100) / 100) as [number, number, number, number];
    const look = [grey, tunnel, black, red, out > 0].join();
    if (look === this.shown) return;
    this.shown = look;
    const { style } = this.veil;
    this.veil.hidden = grey + tunnel + black + red === 0;
    this.note.hidden = out === 0;
    if (this.veil.hidden) return;
    style.backdropFilter = grey > 0 ? `grayscale(${grey})` : 'none';
    const [inner, edge] = [Math.round(80 - 76 * tunnel), Math.min(1, tunnel * 1.6)];
    style.backgroundImage = [
      `linear-gradient(rgb(0 0 0 / ${black}), rgb(0 0 0 / ${black}))`,
      `radial-gradient(ellipse, transparent ${inner}%, rgb(0 0 0 / ${edge}) ${inner + 32}%)`,
      `radial-gradient(ellipse, rgb(150 0 0 / ${red * 0.72}), rgb(90 0 0 / ${red * 0.95}))`,
    ].join();
  }
}

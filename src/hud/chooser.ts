import type { JetCard } from '../data/aircraft/cards';
import type { AircraftSpec } from '../sim/aircraft';
import { element } from './menu';

const FEET_PER_MINUTE = 196.85;

/** The page where the player picks a jet. Arrow keys move between the cards and Enter flies, as in any form. */
export class Chooser {
  readonly stage = element('stage');
  private readonly root = element<HTMLFormElement>('choose');
  private readonly cards = element('cards');
  private readonly fly = element<HTMLButtonElement>('choose-fly');
  private readonly retry = element<HTMLButtonElement>('choose-retry');
  private readonly bar = element<HTMLProgressElement>('load-bar');
  private readonly status = element('load-status');
  private picked = '';

  constructor(
    private readonly jets: readonly { spec: AircraftSpec; card: JetCard }[],
    private readonly on: { pick: (id: string) => void; fly: () => void; back: () => void; drag: (across: number, down: number) => void; scroll: (direction: number) => void },
  ) {
    for (const { spec, card } of jets) {
      const label = document.createElement('label');
      const input = document.createElement('input');
      Object.assign(input, { type: 'radio', name: 'jet', value: spec.id });
      const picture = document.createElement('img');
      Object.assign(picture, { src: `${import.meta.env.BASE_URL}jets/${spec.id}.webp`, alt: '', width: 320, height: 160 });
      const name = document.createElement('span');
      name.textContent = spec.name;
      const country = document.createElement('small');
      country.textContent = card.country;
      label.append(input, picture, name, country);
      this.cards.append(label);
    }
    this.cards.addEventListener('change', (e) => {
      this.select((e.target as HTMLInputElement).value);
      this.on.pick(this.picked);
    });
    this.root.addEventListener('submit', (e) => {
      e.preventDefault();
      this.on.fly();
    });
    this.retry.addEventListener('click', () => this.on.pick(this.picked));
    element('choose-back').addEventListener('click', () => this.on.back());
    // Anywhere but on the panels, the page is a window onto the jet.
    const onPanel = (e: Event): boolean => (e.target as HTMLElement).closest('section, #cards, button') !== null;
    let hand: { id: number; x: number; y: number } | null = null;
    this.root.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || hand || onPanel(e)) return;
      // Keeps the chosen card focused, so the arrow keys go on working, and selects no text.
      e.preventDefault();
      hand = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.root.setPointerCapture(e.pointerId);
      this.root.classList.add('dragging');
    });
    this.root.addEventListener('mousedown', (e) => { if (!onPanel(e)) e.preventDefault(); });
    this.root.addEventListener('pointermove', (e) => {
      if (e.pointerId !== hand?.id) return;
      this.on.drag(e.clientX - hand.x, e.clientY - hand.y);
      [hand.x, hand.y] = [e.clientX, e.clientY];
    });
    this.root.addEventListener('lostpointercapture', () => {
      hand = null;
      this.root.classList.remove('dragging');
    });
    this.root.addEventListener('wheel', (e) => {
      if (onPanel(e)) return;
      e.preventDefault();
      if (e.deltaY) this.on.scroll(e.deltaY);
    }, { passive: false });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(id: string): void {
    this.root.hidden = false;
    this.select(id);
    this.cards.querySelector<HTMLInputElement>('input:checked')?.focus();
  }

  hide(): void {
    this.root.hidden = true;
  }

  /** `done` runs from 0 to 1, or is null when the size is unknown. `flying` once the player has asked to fly. */
  loading(done: number | null, flying: boolean): void {
    this.bar.hidden = false;
    this.retry.hidden = true;
    if (done === null) this.bar.removeAttribute('value');
    else this.bar.value = done;
    const percent = done === null ? '' : ` ${Math.round(done * 100)}%`;
    this.status.textContent = `Loading${percent}`;
    this.fly.disabled = flying;
    this.fly.textContent = flying ? 'Taking off when loaded' : 'Fly this jet';
  }

  ready(): void {
    this.bar.hidden = this.retry.hidden = true;
    this.status.textContent = '';
    this.fly.disabled = false;
    this.fly.textContent = 'Fly this jet';
  }

  failed(): void {
    this.bar.hidden = true;
    this.retry.hidden = false;
    this.status.textContent = 'The model did not load. Try again, or fly with a simple shape.';
    this.fly.disabled = false;
    this.fly.textContent = 'Fly anyway';
  }

  private select(id: string): void {
    this.picked = id;
    for (const input of this.cards.querySelectorAll('input')) input.checked = input.value === id;
    const { spec, card } = this.jets.find((j) => j.spec.id === id)!;
    element('jet-name').textContent = spec.name;
    element('jet-about').textContent = card.about;
    const best = (of: (j: { spec: AircraftSpec; card: JetCard }) => number): number => Math.max(...this.jets.map(of));
    const rows: [string, string, number][] = [
      ['Top speed', `Mach ${card.mach.toFixed(1)}`, card.mach / best((j) => j.card.mach)],
      ['Climb', `${(Math.round((card.climb * FEET_PER_MINUTE) / 1000) * 1000).toLocaleString('en')} ft/min`, card.climb / best((j) => j.card.climb)],
      ['Turn', `${card.turn.toFixed(0)}° a second`, card.turn / best((j) => j.card.turn)],
      ['Roll', `${spec.handling.maxRollRate}° a second`, spec.handling.maxRollRate / best((j) => j.spec.handling.maxRollRate)],
      ['G limit', `${spec.limits.maxG} G`, spec.limits.maxG / best((j) => j.spec.limits.maxG)],
      ['Weight', `${(spec.mass / 1000).toFixed(1)} t`, spec.mass / best((j) => j.spec.mass)],
    ];
    element('jet-figures').replaceChildren(...rows.map(([term, value, share]) => {
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      dt.textContent = term;
      const dd = document.createElement('dd');
      dd.textContent = value;
      row.style.setProperty('--share', share.toFixed(3));
      row.append(dt, dd);
      return row;
    }));
  }
}

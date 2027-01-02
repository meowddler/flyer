import { type Log, rankOf } from '../input/logbook';
import { BASES, type BaseName, DAY_TIMES, GRAPHICS, MODES, PLACES, SENSITIVITY_RANGE, type Settings } from '../input/settings';
import { LEVELS } from '../sim/ace';
import type { Stage } from '../render/title';
import { type MenuPage, nearestTo, stepTo } from './pages';

export interface MenuActions {
  /** Fly from the main screen, or resume from a pause. */
  go: () => void;
  restart: () => void;
  choose: () => void;
  map: () => void;
  leave: () => void;
  retry: () => void;
  change: () => void;
  /** A page has been opened. */
  turned: (page: MenuPage) => void;
  clearLog: () => void;
  sound: (kind: 'move' | 'pick' | 'back' | 'go') => void;
}

const PAGES: Record<MenuPage, string> = { main: 'menu-main', plan: 'menu-plan', log: 'menu-log', settings: 'menu-settings', keys: 'menu-keys' };
export const BASE_NAMES: Record<BaseName, string> = { home: 'Main airbase', mountain: 'Mountain base' };
const LEVEL_NAMES = { practice: 'harmless', easy: 'easy', normal: 'medium', hard: 'hard' } as const;

/** What a tile of the first page says about its flight. */
export function planOfTile(mode: Settings['mode'], { base, start, time, enemy }: Pick<Settings, 'base' | 'start' | 'time' | 'enemy'>): string {
  if (mode === 'free') return start === 'map' ? 'from the map' : BASE_NAMES[base];
  return `${LEVEL_NAMES[enemy]} enemy, ${time}, ${BASE_NAMES[base].toLowerCase()}`;
}
const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

/** Hours and minutes. */
const span = (s: number): string => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 60)} min`);

/** The main screen and the pause menu, with their pages: flight plan, logbook, settings and keys. */
export class Menu {
  private readonly root = element('menu');
  private readonly slab = element('slab');
  private readonly top = element('top');
  private readonly deck = element('deck');
  private readonly resume = element<HTMLButtonElement>('resume');
  private readonly restart = element<HTMLButtonElement>('restart');
  private readonly tiles = [...document.querySelectorAll<HTMLElement>('.tile[data-mode]')];
  private readonly leave = element<HTMLButtonElement>('main-menu');
  private readonly planFly = element<HTMLButtonElement>('plan-fly');
  private readonly jet = element('menu-jet');
  private readonly bar = element<HTMLProgressElement>('menu-bar');
  private readonly status = element('menu-status');
  private readonly retry = element<HTMLButtonElement>('menu-retry');
  private readonly clear = element<HTMLButtonElement>('clear-log');
  private readonly mouse = element<HTMLInputElement>('mouse-stick');
  private readonly sensitivity = element<HTMLInputElement>('sensitivity');
  private readonly volume = element<HTMLInputElement>('volume');
  private readonly invert = element<HTMLInputElement>('invert-y');
  private readonly gEffects = element<HTMLInputElement>('g-effects');
  private at: MenuPage = 'main';
  /** Set while the panel slides away: the menu is closed already, and only its picture is still there. */
  private leaving = 0;

  constructor(private readonly settings: Settings, private readonly on: MenuActions) {
    this.sensitivity.min = String(SENSITIVITY_RANGE.min);
    this.sensitivity.max = String(SENSITIVITY_RANGE.max);
    const press = (button: HTMLElement, sound: 'pick' | 'back' | 'go', act: () => void): void => button.addEventListener('click', () => {
      on.sound(sound);
      act();
    });
    press(this.resume, 'go', on.go);
    for (const tile of this.tiles) {
      const mode = tile.dataset['mode'] as Settings['mode'];
      press(tile.querySelector('.name')!, 'pick', () => {
        this.fly(mode);
        if (this.page) this.turnTo('plan');
      });
      press(tile.querySelector('.fly')!, 'go', () => {
        this.fly(mode);
        // It may have asked for a place on the map first.
        if (this.page) on.go();
      });
    }
    press(this.restart, 'go', on.restart);
    press(this.planFly, 'go', () => (this.paused ? on.restart() : on.go()));
    press(element('change-jet'), 'pick', on.choose);
    for (const id of ['open-map', 'pause-map']) press(element(id), 'pick', on.map);
    press(this.leave, 'back', on.leave);
    press(this.retry, 'pick', on.retry);
    for (const page of ['plan', 'log', 'settings', 'keys'] as const) press(element(`open-${page}`), 'pick', () => this.turnTo(page));
    for (const page of ['plan', 'log', 'settings'] as const) press(element(`close-${page}`), 'back', () => this.turnTo('main'));
    // It cannot be taken back, so it asks once more.
    press(this.clear, 'pick', () => {
      if (this.clear.classList.toggle('sure')) this.clear.textContent = 'Press again to clear it';
      else on.clearLog();
    });
    const changed = (): void => {
      settings.mouseStick = this.mouse.checked;
      settings.mouseSensitivity = Number(this.sensitivity.value);
      settings.invertY = this.invert.checked;
      settings.gEffects = this.gEffects.checked;
      if (Number(this.volume.value) !== settings.volume) settings.muted = false;
      settings.volume = Number(this.volume.value);
      const picked = <T extends string>(name: string, all: readonly T[], now: T): T => all.find((v) => v === this.radios(name).find((r) => r.checked)?.value) ?? now;
      settings.start = picked('start-from', PLACES, settings.start);
      const base = picked('base', BASES, settings.base);
      // A place on the map belongs to neither base.
      if (base !== settings.base && settings.start === 'map') settings.start = 'air';
      settings.base = base;
      settings.graphics = picked('graphics', GRAPHICS, settings.graphics ?? 'high');
      settings.time = picked('day-time', DAY_TIMES, settings.time);
      settings.mode = picked('mode', MODES, settings.mode);
      settings.enemy = picked('enemy', LEVELS, settings.enemy);
      this.refresh();
      on.change();
    };
    this.root.addEventListener('input', (e) => {
      if ((e.target as HTMLInputElement).type === 'radio') on.sound('pick');
      changed();
    });
    // The arrows go from tile to tile on the first page, and up and down the others, where left and right work the choices and the slider.
    this.root.addEventListener('keydown', (e) => {
      const items = this.items();
      const now = items.indexOf(document.activeElement as HTMLElement);
      const next = this.at === 'main' && now >= 0 ? this.beside(items, now, e.key) : stepTo(now, items.length, e.key);
      if (next === null) return;
      e.preventDefault();
      items[next]!.focus();
    });
    // One item is lit at a time, whether the mouse or the keys got there last.
    const main = element(PAGES.main);
    main.addEventListener('pointermove', (e) => {
      // A mouse at rest where a button comes up has not chosen it.
      const item = e.movementX || e.movementY ? (e.target as HTMLElement).closest<HTMLElement>('button') : null;
      if (item && item !== document.activeElement) item.focus();
    });
    main.addEventListener('focusin', () => on.sound('move'));
    this.refresh();
  }

  private get paused(): boolean {
    return this.root.dataset['kind'] === 'pause';
  }

  /** The page in sight, or null when the menu is away. */
  get page(): MenuPage | null {
    return this.root.hidden || this.leaving ? null : this.at;
  }

  /** The part of the window that is free for the jet: above the tiles, or beside the panel of another page. */
  get stage(): Stage {
    const { innerWidth: width, innerHeight: height } = window;
    if (this.at !== 'main') return width < 800 ? { x: 0, y: 0, width, height: height * 0.36 } : { x: this.slab.offsetWidth, y: 0, width: width - this.slab.offsetWidth, height: height * 0.92 };
    const [top, low] = [this.top.offsetHeight, this.deck.offsetTop];
    return { x: 0, y: top, width, height: Math.max(height * 0.3, low - top) };
  }

  /** Take up this way to fly. */
  private fly(mode: Settings['mode']): void {
    if (mode === this.settings.mode) return;
    this.settings.mode = mode;
    this.refresh();
    this.on.change();
  }

  /** The main screen before a flight, or the pause menu during one. */
  show(kind: 'title' | 'pause', page: MenuPage = 'main'): void {
    const paused = kind === 'pause';
    this.root.dataset['kind'] = kind;
    element('here').textContent = paused ? 'Flight' : 'Play';
    this.planFly.textContent = paused ? 'Restart with this plan' : 'Fly';
    element('solo').hidden = element('crowd').hidden = paused;
    element('halt').hidden = element('modes').hidden = !paused;
    this.stay();
    this.root.hidden = false;
    this.refresh();
    this.turnTo(page);
    if (page === 'main') this.first.focus();
  }

  /** What is lit when the first page opens: the way to fly that was used last. */
  private get first(): HTMLElement {
    return this.paused ? this.resume : this.deck.querySelector<HTMLElement>('.now .fly')!;
  }

  /** The red tag is pulled and the tiles drop away. They take no more clicks or keys from now on. */
  hide(): void {
    (document.activeElement as HTMLElement | null)?.blur();
    if (this.root.hidden || this.leaving) return;
    this.root.inert = true;
    this.root.classList.add('leaving');
    this.leaving = window.setTimeout(() => {
      this.stay();
      this.root.hidden = true;
    }, 620);
  }

  private stay(): void {
    clearTimeout(this.leaving);
    this.leaving = 0;
    this.root.inert = false;
    this.root.classList.remove('leaving');
  }

  turnTo(page: MenuPage): void {
    const from = this.at;
    this.at = page;
    this.root.dataset['page'] = page;
    for (const [name, id] of Object.entries(PAGES)) element(id).hidden = name !== page;
    element('plan-title').textContent = this.paused ? 'Flight plan' : this.settings.mode === 'free' ? 'Free flight' : 'Practice';
    this.clear.classList.remove('sure');
    this.clear.textContent = 'Clear logbook';
    this.on.turned(page);
    if (page !== 'main') element(page === 'plan' ? 'plan-fly' : `close-${page}`).focus();
    else if (from !== 'main') (from === 'log' || from === 'settings' ? element(`open-${from}`) : this.paused ? element('open-plan') : this.first).focus();
  }

  /** `done` runs from 0 to 1, or is null when the size is unknown. `flying` once the player has asked to fly. */
  loading(name: string, done: number | null, flying: boolean): void {
    this.jet.textContent = name;
    this.bar.hidden = false;
    if (done === null) this.bar.removeAttribute('value');
    else this.bar.value = done;
    this.retry.hidden = true;
    this.status.textContent = flying ? 'Loading. The flight starts when it is ready.' : 'Loading';
  }

  ready(name: string): void {
    this.jet.textContent = name;
    this.bar.hidden = this.retry.hidden = true;
    this.status.textContent = '';
  }

  failed(name: string): void {
    this.jet.textContent = name;
    this.bar.hidden = true;
    this.retry.hidden = false;
    this.status.textContent = 'The model did not load. Fly with this simple shape, or try again.';
  }

  /** Whose jet it is and where it stands, under its name. */
  stand(text: string): void {
    element('menu-place').textContent = text;
  }

  /** Fill in the logbook. `jets` are the names to show, by id. */
  writeLog(log: Log, jets: readonly { id: string; name: string }[]): void {
    const rank = rankOf(log);
    element('log-name').textContent = rank.name;
    element<HTMLProgressElement>('log-share').value = rank.share;
    element('log-next').textContent = rank.next ? `${rank.missing} points to ${rank.next}. A kill gives 10, a landing 5, a minute in the air 1.` : 'The highest rank there is.';
    const row = (term: string, value: string, share?: number): HTMLElement => {
      const div = document.createElement('div');
      const [dt, dd] = [document.createElement('dt'), document.createElement('dd')];
      [dt.textContent, dd.textContent] = [term, value];
      if (share !== undefined) div.style.setProperty('--share', share.toFixed(3));
      div.append(dt, dd);
      return div;
    };
    element('log-figures').replaceChildren(
      row('Kills', String(log.kills)), row('Shot down', String(log.shotDown)), row('Landings', String(log.landings)), row('Crashes', String(log.crashes)),
      row('Flights', String(log.flights)), row('In the air', span(log.time)), row('Top speed', `${Math.round(log.topSpeed * 1.943844)} kt`), row('Top Mach', log.topMach.toFixed(2)),
      row('Hardest turn', `${log.topG.toFixed(1)} G`), row('Highest', `${(Math.round((log.topHeight * 3.28084) / 100) * 100).toLocaleString('en')} ft`),
    );
    const most = Math.max(60, ...jets.map(({ id }) => log.jets[id] ?? 0));
    element('log-jets').replaceChildren(...jets.map(({ id, name }) => row(name, span(log.jets[id] ?? 0), (log.jets[id] ?? 0) / most)));
  }

  private radios(name: string): HTMLInputElement[] {
    return [...this.root.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
  }

  /** The item an arrow key goes to on the first page. */
  private beside(items: HTMLElement[], now: number, key: string): number | null {
    const tile = (item: HTMLElement): Element | null => item.closest('.tile');
    const across = key === 'ArrowLeft' || key === 'ArrowRight';
    // Left and right go to another tile, not to the other button of the same one.
    const open = items.filter((item, i) => i === now || !across || !tile(item) || tile(item) !== tile(items[now]!));
    const next = nearestTo(open.indexOf(items[now]!), open.map((item) => item.getBoundingClientRect()), key);
    return next === null ? null : items.indexOf(open[next]!);
  }

  private items(): HTMLElement[] {
    return [...element(PAGES[this.at]).querySelectorAll<HTMLElement>('button, input')]
      .filter((item) => item.offsetParent !== null && !(item instanceof HTMLInputElement && item.type === 'radio' && !item.checked));
  }

  /** Show the settings as they are now. */
  refresh(): void {
    const { settings } = this;
    const check = (name: string, value: string): void => { for (const radio of this.radios(name)) radio.checked = radio.value === value; };
    check('start-from', settings.start);
    check('base', settings.base);
    check('day-time', settings.time);
    check('mode', settings.mode);
    check('enemy', settings.enemy);
    check('graphics', settings.graphics ?? 'high');
    for (const tile of this.tiles) {
      const mode = tile.dataset['mode'] as Settings['mode'];
      tile.classList.toggle('now', mode === settings.mode);
      tile.querySelector('.name small')!.textContent = capital(planOfTile(mode, settings));
    }
    element('start-from').hidden = settings.mode !== 'free';
    element('enemy').hidden = settings.mode === 'free';
    this.mouse.checked = settings.mouseStick;
    this.sensitivity.value = String(settings.mouseSensitivity);
    element('sensitivity-value').textContent = `${settings.mouseSensitivity.toFixed(1)}×`;
    this.volume.value = String(settings.volume);
    element('volume-value').textContent = settings.muted ? 'off' : `${Math.round(settings.volume * 100)}%`;
    this.invert.checked = settings.invertY;
    this.gEffects.checked = settings.gEffects;
  }
}

export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

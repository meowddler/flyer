import { type Log, rankOf } from '../input/logbook';
import { BASES, type BaseName, DAY_TIMES, MODES, PLACES, SENSITIVITY_RANGE, type Settings } from '../input/settings';
import { LEVELS } from '../sim/ace';
import { type MenuPage, stepTo } from './pages';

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
const PLACE_NAMES = { runway: 'on the runway', shelter: 'from the shelter', air: 'in the air', map: 'from your place on the map' } as const;

/** The flight that is set up, in a line. */
export function summaryOf({ mode, base, start, time, enemy }: Pick<Settings, 'mode' | 'base' | 'start' | 'time' | 'enemy'>): string {
  if (mode === 'practice') return `Practice over the ${BASE_NAMES[base].toLowerCase()}. ${time[0]!.toUpperCase()}${time.slice(1)}, ${LEVEL_NAMES[enemy]} enemy.`;
  return `Free flight, ${PLACE_NAMES[start]}. ${start === 'map' ? '' : `${BASE_NAMES[base]}, `}${start === 'map' ? time[0]!.toUpperCase() + time.slice(1) : time}.`;
}

/** Hours and minutes. */
const span = (s: number): string => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 60)} min`);

/** The main screen and the pause menu, with their pages: flight plan, logbook, settings and keys. */
export class Menu {
  private readonly root = element('menu');
  private readonly slab = element('slab');
  private readonly title = element('menu-title');
  private readonly hint = element('menu-hint');
  private readonly go = element<HTMLButtonElement>('start');
  private readonly restart = element<HTMLButtonElement>('restart');
  private readonly jetButton = element<HTMLButtonElement>('change-jet');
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
    press(this.go, 'go', on.go);
    press(this.restart, 'go', on.restart);
    press(this.planFly, 'go', () => (this.paused ? on.restart() : on.go()));
    press(this.jetButton, 'pick', on.choose);
    press(element('open-map'), 'pick', on.map);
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
    // Up and down walk the page. Left and right still work the choices and the slider.
    this.root.addEventListener('keydown', (e) => {
      const items = this.items();
      const next = stepTo(items.indexOf(document.activeElement as HTMLElement), items.length, e.key);
      if (next === null) return;
      e.preventDefault();
      items[next]!.focus();
    });
    // One item is lit at a time, whether the mouse or the keys got there last.
    const main = element(PAGES.main);
    main.addEventListener('pointerover', (e) => (e.target as HTMLElement).closest<HTMLElement>('.item')?.focus());
    main.addEventListener('focusin', (e) => {
      this.explain(e.target as HTMLElement);
      on.sound('move');
    });
    this.refresh();
  }

  private get paused(): boolean {
    return this.root.dataset['kind'] === 'pause';
  }

  /** The page in sight, or null when the menu is away. */
  get page(): MenuPage | null {
    return this.root.hidden || this.leaving ? null : this.at;
  }

  /** How much of the window the panel covers from the left, in pixels. It moves as the pages change. */
  get edge(): number {
    return this.slab.getBoundingClientRect().right;
  }

  /** The main screen before a flight, or the pause menu during one. */
  show(kind: 'title' | 'pause', page: MenuPage = 'main'): void {
    const paused = kind === 'pause';
    this.root.dataset['kind'] = kind;
    this.title.textContent = paused ? 'Paused' : 'Flyer';
    this.go.textContent = paused ? 'Resume' : 'Fly';
    this.planFly.textContent = paused ? 'Restart with this plan' : 'Fly';
    this.jetButton.textContent = paused ? 'Change jet' : 'Choose jet';
    this.restart.hidden = this.leave.hidden = !paused;
    this.stay();
    this.root.hidden = false;
    this.refresh();
    this.turnTo(page);
    if (page === 'main') this.go.focus();
  }

  /** The panel slides off. It takes no more clicks or keys from now on. */
  hide(): void {
    (document.activeElement as HTMLElement | null)?.blur();
    if (this.root.hidden || this.leaving) return;
    this.root.inert = true;
    this.root.classList.add('leaving');
    this.leaving = window.setTimeout(() => {
      this.stay();
      this.root.hidden = true;
    }, 340);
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
    this.clear.classList.remove('sure');
    this.clear.textContent = 'Clear logbook';
    this.on.turned(page);
    if (page !== 'main') element(page === 'plan' ? 'plan-fly' : `close-${page}`).focus();
    else if (from !== 'main') element(`open-${from}`).focus();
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

  private items(): HTMLElement[] {
    return [...element(PAGES[this.at]).querySelectorAll<HTMLElement>('button, input')]
      .filter((item) => item.offsetParent !== null && !(item instanceof HTMLInputElement && item.type === 'radio' && !item.checked));
  }

  /** Say what the lit item does. */
  private explain(item: HTMLElement): void {
    const { mode } = this.settings;
    this.hint.textContent = item === this.go ? (this.paused ? 'Back to your flight.' : summaryOf(this.settings))
      : item.id === 'open-map' ? (mode === 'free' ? 'The whole land. Click anywhere to fly from there.' : 'The whole land from above.') : item.dataset['hint'] ?? '';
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

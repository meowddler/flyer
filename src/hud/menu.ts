import { LEVELS } from '../sim/ace';
import { DAY_TIMES, MODES, PLACES, SENSITIVITY_RANGE, type Settings } from '../input/settings';
import { stepTo } from './pages';

export interface MenuActions {
  /** Fly from the main screen, or resume from a pause. */
  go: () => void;
  restart: () => void;
  choose: () => void;
  map: () => void;
  leave: () => void;
  retry: () => void;
  change: () => void;
}

/** The main screen, the pause menu and the settings page. */
export class Menu {
  private readonly root = element('menu');
  private readonly title = element('menu-title');
  private readonly main = element('menu-main');
  private readonly options = element('menu-settings');
  private readonly go = element<HTMLButtonElement>('start');
  private readonly restart = element<HTMLButtonElement>('restart');
  private readonly jetButton = element<HTMLButtonElement>('change-jet');
  private readonly leave = element<HTMLButtonElement>('main-menu');
  private readonly jet = element('menu-jet');
  private readonly bar = element<HTMLProgressElement>('menu-bar');
  private readonly status = element('menu-status');
  private readonly retry = element<HTMLButtonElement>('menu-retry');
  private readonly mouse = element<HTMLInputElement>('mouse-stick');
  private readonly sensitivity = element<HTMLInputElement>('sensitivity');
  private readonly sensitivityValue = element('sensitivity-value');
  private readonly volume = element<HTMLInputElement>('volume');
  private readonly volumeValue = element('volume-value');
  private readonly invert = element<HTMLInputElement>('invert-y');
  private readonly gEffects = element<HTMLInputElement>('g-effects');
  private readonly places = [...document.querySelectorAll<HTMLInputElement>('input[name="start-from"]')];
  private readonly times = [...document.querySelectorAll<HTMLInputElement>('input[name="day-time"]')];
  private readonly modes = [...document.querySelectorAll<HTMLInputElement>('input[name="mode"]')];
  private readonly enemies = [...document.querySelectorAll<HTMLInputElement>('input[name="enemy"]')];

  constructor(private readonly settings: Settings, on: MenuActions) {
    this.sensitivity.min = String(SENSITIVITY_RANGE.min);
    this.sensitivity.max = String(SENSITIVITY_RANGE.max);
    this.go.addEventListener('click', on.go);
    this.restart.addEventListener('click', on.restart);
    this.jetButton.addEventListener('click', on.choose);
    element('open-map').addEventListener('click', on.map);
    this.leave.addEventListener('click', on.leave);
    this.retry.addEventListener('click', on.retry);
    element('open-settings').addEventListener('click', () => this.turnTo('settings'));
    element('close-settings').addEventListener('click', () => this.turnTo('main'));
    const changed = (): void => {
      settings.mouseStick = this.mouse.checked;
      settings.mouseSensitivity = Number(this.sensitivity.value);
      settings.invertY = this.invert.checked;
      settings.gEffects = this.gEffects.checked;
      if (Number(this.volume.value) !== settings.volume) settings.muted = false;
      settings.volume = Number(this.volume.value);
      settings.start = PLACES.find((p) => p === this.places.find((e) => e.checked)?.value) ?? settings.start;
      settings.time = DAY_TIMES[this.times.findIndex((t) => t.checked)] ?? settings.time;
      settings.mode = MODES.find((m) => m === this.modes.find((e) => e.checked)?.value) ?? settings.mode;
      settings.enemy = LEVELS.find((l) => l === this.enemies.find((e) => e.checked)?.value) ?? settings.enemy;
      this.refresh();
      on.change();
    };
    for (const input of [this.mouse, this.sensitivity, this.volume, this.invert, this.gEffects, ...this.places, ...this.times, ...this.modes, ...this.enemies]) input.addEventListener('input', changed);
    // Up and down walk the page. Left and right still work the choices and the slider.
    this.root.addEventListener('keydown', (e) => {
      const items = this.items();
      const next = stepTo(items.indexOf(document.activeElement as HTMLElement), items.length, e.key);
      if (next === null) return;
      e.preventDefault();
      items[next]!.focus();
    });
    // One item is lit at a time, whether the mouse or the keys got there last.
    this.main.addEventListener('pointerover', (e) => (e.target as HTMLElement).closest<HTMLElement>('.item')?.focus());
    this.refresh();
  }

  /** The page in sight, or null when the menu is away. */
  get page(): 'main' | 'settings' | null {
    if (this.root.hidden) return null;
    return this.options.hidden ? 'main' : 'settings';
  }

  /** The main screen before a flight, or the pause menu during one. */
  show(kind: 'title' | 'pause'): void {
    const paused = kind === 'pause';
    this.root.dataset['kind'] = kind;
    this.title.textContent = paused ? 'Paused' : 'Flyer';
    this.go.textContent = paused ? 'Resume' : 'Fly';
    this.jetButton.textContent = paused ? 'Change jet' : 'Choose jet';
    this.restart.hidden = this.leave.hidden = !paused;
    this.options.hidden = true;
    this.main.hidden = false;
    this.refresh();
    this.root.hidden = false;
    this.go.focus();
  }

  hide(): void {
    this.root.hidden = true;
    (document.activeElement as HTMLElement | null)?.blur();
  }

  turnTo(page: 'main' | 'settings'): void {
    this.main.hidden = page !== 'main';
    this.options.hidden = page !== 'settings';
    element(page === 'main' ? 'open-settings' : 'close-settings').focus();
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

  private items(): HTMLElement[] {
    const page = this.options.hidden ? this.main : this.options;
    return [...page.querySelectorAll<HTMLElement>('button, input')]
      .filter((item) => item.offsetParent !== null && !(item instanceof HTMLInputElement && item.type === 'radio' && !item.checked));
  }

  /** Show the settings as they are now. */
  refresh(): void {
    for (const place of this.places) place.checked = place.value === this.settings.start;
    for (const time of this.times) time.checked = time.value === this.settings.time;
    for (const mode of this.modes) mode.checked = mode.value === this.settings.mode;
    element('start-from').hidden = this.settings.mode !== 'free';
    element('enemy').hidden = this.settings.mode === 'free';
    element('no-enemy').hidden = this.settings.mode !== 'free';
    for (const enemy of this.enemies) enemy.checked = enemy.value === this.settings.enemy;
    this.mouse.checked = this.settings.mouseStick;
    this.sensitivity.value = String(this.settings.mouseSensitivity);
    this.sensitivityValue.textContent = `${this.settings.mouseSensitivity.toFixed(1)}×`;
    this.volume.value = String(this.settings.volume);
    this.volumeValue.textContent = this.settings.muted ? 'off' : `${Math.round(this.settings.volume * 100)}%`;
    this.invert.checked = this.settings.invertY;
    this.gEffects.checked = this.settings.gEffects;
  }
}

export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

import { SENSITIVITY_RANGE, type Settings, type StartPlace } from '../input/settings';

/** The start, pause and settings panel. */
export class Menu {
  private readonly root = element('menu');
  private readonly start = element<HTMLButtonElement>('start');
  private readonly mouse = element<HTMLInputElement>('mouse-stick');
  private readonly sensitivity = element<HTMLInputElement>('sensitivity');
  private readonly sensitivityValue = element('sensitivity-value');
  private readonly invert = element<HTMLInputElement>('invert-y');
  private readonly places = [...document.querySelectorAll<HTMLInputElement>('input[name="start-from"]')];
  private startLabel = '';

  constructor(
    private readonly settings: Settings,
    /** Where the current flight began, or null before the first one. */
    private readonly flying: () => StartPlace | null,
    onStart: () => void,
    onChange: () => void,
  ) {
    this.sensitivity.min = String(SENSITIVITY_RANGE.min);
    this.sensitivity.max = String(SENSITIVITY_RANGE.max);
    this.start.addEventListener('click', onStart);
    const changed = (): void => {
      settings.mouseStick = this.mouse.checked;
      settings.mouseSensitivity = Number(this.sensitivity.value);
      settings.invertY = this.invert.checked;
      settings.start = this.places.find((p) => p.checked)?.value === 'air' ? 'air' : 'runway';
      this.refresh();
      onChange();
    };
    for (const input of [this.mouse, this.sensitivity, this.invert, ...this.places]) input.addEventListener('input', changed);
    this.refresh();
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(startLabel: string): void {
    this.startLabel = startLabel;
    this.refresh();
    this.root.hidden = false;
    this.start.focus();
  }

  hide(): void {
    this.root.hidden = true;
    this.start.blur();
  }

  private refresh(): void {
    const from = this.flying();
    const moving = from !== null && from !== this.settings.start;
    this.start.textContent = moving ? `Start again ${this.settings.start === 'air' ? 'in the air' : 'on the runway'}` : this.startLabel;
    for (const place of this.places) place.checked = place.value === this.settings.start;
    this.mouse.checked = this.settings.mouseStick;
    this.sensitivity.value = String(this.settings.mouseSensitivity);
    this.sensitivityValue.textContent = `${this.settings.mouseSensitivity.toFixed(1)}×`;
    this.invert.checked = this.settings.invertY;
  }
}

export function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

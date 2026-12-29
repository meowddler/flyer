import { SENSITIVITY_RANGE, type Settings } from '../input/settings';

/** The start, pause and settings panel. */
export class Menu {
  private readonly root = element('menu');
  private readonly start = element<HTMLButtonElement>('start');
  private readonly mouse = element<HTMLInputElement>('mouse-stick');
  private readonly sensitivity = element<HTMLInputElement>('sensitivity');
  private readonly sensitivityValue = element('sensitivity-value');
  private readonly invert = element<HTMLInputElement>('invert-y');

  constructor(
    private readonly settings: Settings,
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
      this.refresh();
      onChange();
    };
    for (const input of [this.mouse, this.sensitivity, this.invert]) input.addEventListener('input', changed);
    this.refresh();
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(startLabel: string): void {
    this.start.textContent = startLabel;
    this.refresh();
    this.root.hidden = false;
    this.start.focus();
  }

  hide(): void {
    this.root.hidden = true;
    this.start.blur();
  }

  private refresh(): void {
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

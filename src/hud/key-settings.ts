import { ACTIONS, defaultBindings, findSlot, keyName, rebind, refusal, type Slot } from '../input/bindings';
import type { Settings } from '../input/settings';
import { element } from './menu';

/** The menu page that changes keys. */
export class KeySettings {
  private readonly page = element('menu-keys');
  private readonly main = element('menu-main');
  private readonly list = element('key-list');
  private readonly message = element('key-message');
  private readonly swap = element<HTMLButtonElement>('key-swap');
  /** The slot waiting for a key. */
  private waiting: Slot | null = null;
  /** A key already in use, offered as a swap. */
  private offered: string | null = null;

  constructor(
    private readonly settings: Settings,
    private readonly onChange: () => void,
  ) {
    element('open-keys').addEventListener('click', () => this.open());
    element('close-keys').addEventListener('click', () => this.close());
    element('reset-keys').addEventListener('click', () => {
      this.change(defaultBindings());
      this.say('All keys are back to their defaults.');
    });
    this.swap.addEventListener('click', () => {
      if (this.waiting && this.offered) this.assign(this.waiting, this.offered);
    });
    // Caught before the game or the page can act on them.
    window.addEventListener('keydown', (e) => {
      if (this.page.hidden) return;
      const choosing = this.waiting !== null && this.offered === null;
      if (e.code === 'Escape') {
        if (this.waiting) this.stop('Nothing changed.');
        else this.close();
      } else if (choosing) this.choose(e.code);
      // Tab and Enter must still work the page.
      else {
        e.stopPropagation();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    }, true);
    window.addEventListener('mousedown', (e) => {
      if (this.page.hidden || this.waiting === null || this.offered !== null) return;
      // A left click on the page is for the page, except on the waiting button itself.
      const onSlot = (e.target as HTMLElement).closest?.('.waiting');
      if (e.button === 0 && !onSlot) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.button === 0) this.swallowClick();
      this.choose(`Mouse${e.button}`);
    }, true);
    this.page.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  open(): void {
    this.main.hidden = true;
    this.page.hidden = false;
    this.stop('Pick a key to change it.');
    element('close-keys').focus();
  }

  close(): void {
    this.stop('');
    this.page.hidden = true;
    this.main.hidden = false;
    if (!element('menu').hidden) element('open-keys').focus();
  }

  /** The press that chose the left button also ends in a click, which would start choosing again. */
  private swallowClick(): void {
    const stop = (e: Event): void => e.stopPropagation();
    window.addEventListener('click', stop, { capture: true, once: true });
    window.addEventListener('mouseup', () => setTimeout(() => window.removeEventListener('click', stop, true)), { once: true });
  }

  private choose(code: string): void {
    const slot = this.waiting!;
    const reason = refusal(code);
    if (reason) {
      this.say(`${reason} Press another key, or Esc to cancel.`);
      return;
    }
    const used = findSlot(this.settings.keys, code);
    if (used && !(used.action === slot.action && used.index === slot.index)) {
      const label = ACTIONS.find((a) => a.id === used.action)!.label;
      this.offered = code;
      this.say(`${keyName(code)} is already used for "${label}". Swap them, or press Esc to cancel.`);
      this.swap.hidden = false;
      this.swap.focus();
      return;
    }
    this.assign(slot, code);
  }

  private assign(slot: Slot, code: string): void {
    this.change(rebind(this.settings.keys, slot, code));
    this.say(`${ACTIONS.find((a) => a.id === slot.action)!.label}: ${keyName(code)}.`);
    this.list.querySelector<HTMLButtonElement>(`[data-slot="${slot.action}-${slot.index}"]`)?.focus();
  }

  private change(keys: Settings['keys']): void {
    this.settings.keys = keys;
    this.onChange();
    this.stop('');
  }

  private stop(message: string): void {
    this.waiting = this.offered = null;
    this.swap.hidden = true;
    this.say(message);
    this.fill();
  }

  private say(message: string): void {
    this.message.textContent = message;
  }

  private fill(): void {
    this.list.replaceChildren(...ACTIONS.map(({ id, label }) => {
      const row = document.createElement('div');
      const name = document.createElement('span');
      name.textContent = label;
      const buttons = document.createElement('span');
      this.settings.keys[id].forEach((code, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'key';
        button.dataset['slot'] = `${id}-${index}`;
        button.textContent = keyName(code);
        button.setAttribute('aria-label', `${label}: ${keyName(code)}. Change`);
        button.addEventListener('click', () => {
          this.stop('');
          this.waiting = { action: id, index };
          this.say(`Press a key or mouse button for "${label}". Esc cancels.`);
          const fresh = this.list.querySelector<HTMLButtonElement>(`[data-slot="${id}-${index}"]`)!;
          fresh.classList.add('waiting');
          fresh.textContent = 'Press…';
          fresh.focus();
        });
        buttons.append(button);
      });
      row.append(name, buttons);
      return row;
    }));
  }
}

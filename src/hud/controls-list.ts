import { type Action, type Bindings, keyName } from '../input/bindings';
import { element } from './menu';

/** The in-flight list, with opposite actions on one line. */
const ROWS: readonly (readonly [actions: readonly Action[], text: string])[] = [
  [['up', 'down'], 'Nose up, nose down'],
  [['left', 'right'], 'Roll left, right'],
  [['yawLeft', 'yawRight'], 'Rudder, or steer on the ground'],
  [['throttleUp', 'throttleDown'], 'Throttle up, down (or wheel)'],
  [['fire'], 'Hold: fire the gun'],
  [['missile'], 'Homing missile, once MISSILE LOCK shows'],
  [['flares'], 'Flares: fool a missile, best in a hard turn'],
  [['gear'], 'Landing gear up, down'],
  [['speedBrake'], 'Hold: speed brake and wheel brakes'],
  [['mouseSteer'], 'Hold: steer with the mouse'],
  [['look'], 'Hold: look around (wheel zooms)'],
  [['lookBehind'], 'Hold: look behind'],
  [['track'], 'Track the enemy, the runway, or nothing'],
  [['map'], 'Map: see where you are, or start elsewhere'],
  [['screen'], 'Rafale: map or radar on the middle screen'],
  [['camera'], 'Chase, cockpit, fly-by'],
  [['recentre'], 'Recentre the mouse stick'],
  [['mouse'], 'Mouse steering on, off'],
  [['respawn'], 'Start again'],
  [['pause'], 'Pause and settings (or Esc)'],
  [['controls'], 'Show or hide this list'],
  [['sound'], 'Sound on, off'],
  [['stats'], 'Frame rate'],
];

/** The controls shown over the flight, with the player's own keys. */
export class ControlsList {
  private readonly panel = element('controls');
  private readonly list = element('controls-list');

  show(visible: boolean): void {
    this.panel.hidden = !visible;
  }

  fill(bindings: Bindings): void {
    this.list.replaceChildren(...ROWS.map(([actions, text]) => {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      for (const action of actions) {
        const cap = document.createElement('kbd');
        cap.textContent = keyName(bindings[action][0]!);
        term.append(cap, ' ');
      }
      const description = document.createElement('dd');
      description.textContent = text;
      row.append(term, description);
      return row;
    }));
  }
}

import type { Airfield, Spot } from '../sim/airfield';

/** An airbase drawn as a plan, from the same file as the base itself: its wall, aprons, taxiways and runways, north to the left. */
export function planOf(field: Airfield): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const turn = ([x, z]: Spot): Spot => [z, -x];
  const wall = field.boundary.map(turn);
  const [xs, ys] = [wall.map((p) => p[0]), wall.map((p) => p[1])];
  const [left, top, right, low] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const edge = 90;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', [left - edge, top - edge, right - left + 2 * edge, low - top + 2 * edge].map(Math.round).join(' '));
  svg.setAttribute('aria-hidden', 'true');
  const line = (points: readonly Spot[], name: string, close = false, width?: number): void => {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', `M${points.map(([x, y]) => `${Math.round(x)} ${Math.round(y)}`).join('L')}${close ? 'Z' : ''}`);
    path.setAttribute('class', name);
    // So that every line can be drawn from its start to its end in the same time.
    path.setAttribute('pathLength', '1');
    if (width) path.setAttribute('stroke-width', String(width));
    svg.append(path);
  };
  line(wall, 'wall', true);
  for (const a of field.aprons) line(a.map(turn), 'apron', true);
  for (const { points, name, width } of field.taxiways) if (name || points.length === 2) line(points.map(turn), 'taxi', false, width);
  for (const { minX, maxX, minZ, maxZ } of field.runways) line([turn([(minX + maxX) / 2, minZ]), turn([(minX + maxX) / 2, maxZ])], 'strip');
  return svg;
}

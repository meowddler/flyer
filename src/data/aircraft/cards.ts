/** What the choosing page says about each jet. The figures are how it flies here; `tests/cards.test.ts` checks them. */
export interface JetCard {
  id: string;
  country: string;
  about: string;
  /** Top Mach at 40,000 ft. */
  mach: number;
  /** Best climb at sea level, m/s. */
  climb: number;
  /** Best turn at sea level, degrees a second. */
  turn: number;
}

export const CARDS: readonly JetCard[] = [
  { id: 'fa-18e', country: 'United States', about: 'A carrier fighter with two engines, a gentler G limit and strong air brakes.', mach: 1.8, climb: 275, turn: 20.9 },
  { id: 'rafale', country: 'France', about: 'The quickest climber and the quickest to roll.', mach: 1.8, climb: 290, turn: 25 },
  { id: 'tejas', country: 'India', about: 'Small and light. It turns tightest, with one engine and less climb.', mach: 1.8, climb: 208, turn: 26.1 },
  { id: 'su-30mki', country: 'India and Russia', about: 'The biggest and the fastest. Heavy, with plenty of power.', mach: 2, climb: 260, turn: 23.9 },
];

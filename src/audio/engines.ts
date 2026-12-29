/** How a jet's engines sound: which recording, and how it is tuned. */
export interface EngineVoice {
  recording: 'engine' | 'engine-big';
  /** How fast the recordings run: a big engine turns slower and sounds deeper. */
  pitch: number;
  burnerPitch: number;
  /** Change of the low and the high end, dB. */
  bass: number;
  treble: number;
  loud: number;
  /** The howl of the air intakes that Sukhois are known for, 0 to 1. */
  howl: number;
}

/** One small engine is light and sharp, two big ones are a deep roar. By ear and by engine size, not measured from the real jets. */
export const ENGINES: Readonly<Record<string, EngineVoice>> = {
  // One F404, 85 kN with afterburner.
  tejas: { recording: 'engine', pitch: 1.18, burnerPitch: 1.25, bass: -8, treble: 4, loud: 0.95, howl: 0 },
  // Two M88s, 75 kN each: small, but a pair.
  rafale: { recording: 'engine', pitch: 1.02, burnerPitch: 1.08, bass: 0, treble: 3, loud: 1, howl: 0 },
  // Two F414s, 98 kN each.
  'fa-18e': { recording: 'engine-big', pitch: 1, burnerPitch: 0.95, bass: 4, treble: 0, loud: 1, howl: 0 },
  // Two AL-31FPs, 123 kN each: the biggest.
  'su-30mki': { recording: 'engine-big', pitch: 0.78, burnerPitch: 0.75, bass: 10, treble: -3, loud: 1.05, howl: 1 },
};

/** A jet without a voice of its own still has an engine. */
export const engineOf = (jet: string): EngineVoice => ENGINES[jet] ?? ENGINES.rafale!;

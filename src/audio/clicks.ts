/** Short, quiet sounds for the menus, made from tones: a tick for moving, a rising pair for choosing, a falling one for going back, and a whoosh for take-off. */
export class Clicks {
  private ctx: AudioContext | null = null;
  private last = 0;

  /** `volume` from 0 to 1, asked for each time. */
  constructor(private readonly volume: () => number) {
    // Browsers allow sound only after a click or a key.
    const wake = (): void => {
      this.prepare();
      if (this.ctx!.state === 'suspended') void this.ctx!.resume();
    };
    for (const event of ['pointerdown', 'keydown'] as const) window.addEventListener(event, wake, true);
  }

  /** Open the sound device, silent for now. It takes a fifth of a second, which froze the picture when it waited for the first click. */
  prepare(): void {
    this.ctx ??= new AudioContext();
  }

  play(kind: 'move' | 'pick' | 'back' | 'go'): void {
    const { ctx } = this;
    const loud = this.volume() ** 1.6;
    if (!ctx || ctx.state !== 'running' || loud === 0) return;
    const now = ctx.currentTime;
    // Running over a list with the mouse is not a rattle.
    if (kind === 'move' && now - this.last < 0.04) return;
    this.last = now;
    if (kind === 'move') this.tone(1500, 1300, now, 0.035, loud * 0.05);
    else if (kind === 'pick') { this.tone(780, 800, now, 0.06, loud * 0.1); this.tone(1170, 1200, now + 0.05, 0.09, loud * 0.1); }
    else if (kind === 'back') this.tone(760, 480, now, 0.1, loud * 0.1);
    else this.whoosh(ctx, now, loud * 0.35);
  }

  private tone(from: number, to: number, at: number, long: number, loud: number): void {
    const ctx = this.ctx!;
    const [wave, gain] = [ctx.createOscillator(), ctx.createGain()];
    wave.type = 'triangle';
    wave.frequency.setValueAtTime(from, at);
    wave.frequency.exponentialRampToValueAtTime(to, at + long);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(loud, at + 0.004);
    gain.gain.exponentialRampToValueAtTime(1e-4, at + long);
    wave.connect(gain).connect(ctx.destination);
    wave.start(at);
    wave.stop(at + long + 0.02);
  }

  private whoosh(ctx: AudioContext, at: number, loud: number): void {
    const long = 1.3;
    const noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * long), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const [source, filter, gain] = [ctx.createBufferSource(), ctx.createBiquadFilter(), ctx.createGain()];
    source.buffer = noise;
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(180, at);
    filter.frequency.exponentialRampToValueAtTime(1500, at + long * 0.55);
    filter.frequency.exponentialRampToValueAtTime(200, at + long);
    gain.gain.setValueAtTime(1e-4, at);
    gain.gain.exponentialRampToValueAtTime(loud, at + long * 0.5);
    gain.gain.exponentialRampToValueAtTime(1e-4, at + long);
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start(at);
  }
}

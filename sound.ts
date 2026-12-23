import type { Move } from "chess.js";
let context: AudioContext | undefined;
export function unlock() {
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume().catch(() => {});
  } catch {
    /* Sound is optional. */
  }
}
export function sound(move?: Move) {
  const c = context;
  if (!c || c.state === "closed") return;
  const now = c.currentTime;
  function tone(
    f: number,
    delay: number,
    duration: number,
    level: number,
    drop = 1,
  ) {
    const start = now + delay,
      osc = c!.createOscillator(),
      gain = c!.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f, start);
    osc.frequency.exponentialRampToValueAtTime(f * drop, start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(c!.destination);
    osc.start(start);
    osc.stop(start + duration + 0.01);
  }
  function tap(t: number, f: number) {
    tone(f, t, 0.115, 0.19, 0.52);
    tone(f * 2.6, t, 0.047, 0.075, 0.64);
    tone(f * 5.3, t, 0.026, 0.038, 0.42);
  }
  if (move?.captured) {
    tap(0, 525);
    tap(0.043, 210);
  } else if (move?.san.startsWith("O-O")) {
    tap(0, 352);
    tap(0.107, 284);
  } else tap(0, 338);
  if (move?.san.endsWith("#"))
    [392, 523, 659, 784].forEach((f, i) => tone(f, 0.09 + i * 0.1, 0.48, 0.09));
  else if (move?.san.endsWith("+")) {
    tone(740, 0.07, 0.24, 0.075);
    tone(988, 0.116, 0.27, 0.055);
  } else if (move?.promotion) tone(660, 0.06, 0.38, 0.09);
}

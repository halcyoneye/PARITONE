import type { Preferences } from "./preferences";
export class Soundscape {
  private context: AudioContext | null = null;
  private music: HTMLAudioElement | null = null;
  private enabled = false;
  constructor(private prefs: () => Preferences) {
    document.addEventListener("visibilitychange", () => this.apply());
  }
  unlock() {
    this.enabled = true;
    this.apply();
  }
  apply() {
    const p = this.prefs();
    if (!this.enabled) return;
    if (p.music && !document.hidden) {
      this.music ??= new Audio("/audio/atmosphere.ogg");
      this.music.loop = true;
      this.music.volume = Math.max(
        0,
        Math.min(1, Number(p.musicVolume ?? 0.25)),
      );
      void this.music.play().catch(() => {});
    } else this.music?.pause();
  }
  click() {
    if (!this.prefs().sound) return;
    try {
      this.context ??= new AudioContext();
      void this.context.resume();
      const o = this.context.createOscillator(),
        gain = this.context.createGain(),
        t = this.context.currentTime;
      o.type = "sine";
      o.frequency.setValueAtTime(420, t);
      o.frequency.exponentialRampToValueAtTime(310, t + 0.045);
      gain.gain.setValueAtTime(
        0.018 *
          Math.max(0, Math.min(1, Number(this.prefs().soundVolume ?? 0.5))),
        t,
      );
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      o.connect(gain);
      gain.connect(this.context.destination);
      o.start(t);
      o.stop(t + 0.065);
      o.onended = () => {
        o.disconnect();
        gain.disconnect();
      };
    } catch {}
  }
}

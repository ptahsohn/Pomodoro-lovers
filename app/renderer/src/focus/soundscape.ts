import { useEffect, useRef } from "react";
import type { Soundscape } from "store/settings/types";

/**
 * Background sound made on the fly with Web Audio, so there are no audio
 * files: brown and pink noise, and rain (filtered noise with soft drops).
 */

function noiseBuffer(ctx: AudioContext, kind: "brown" | "pink") {
  const length = ctx.sampleRate * 4;
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let last = 0;
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      if (kind === "brown") {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.5;
      } else {
        // Paul Kellet's pink noise filter.
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] =
          (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
      }
    }
  }
  return buffer;
}

function rainDrops(ctx: AudioContext, length: number) {
  const buffer = ctx.createBuffer(
    2,
    ctx.sampleRate * length,
    ctx.sampleRate
  );
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let drop = 0; drop < length * 40; drop++) {
      const start = Math.floor(Math.random() * (data.length - 2000));
      const gain = 0.05 + Math.random() * 0.25;
      const decay = 200 + Math.random() * 600;
      for (let i = 0; i < 1500; i++) {
        data[start + i] +=
          (Math.random() * 2 - 1) * gain * Math.exp(-i / decay);
      }
    }
  }
  return buffer;
}

class Player {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sources: AudioScheduledSourceNode[] = [];
  private current: Soundscape = "off";

  play(kind: Soundscape, volume: number) {
    if (kind === "off") return this.stop();
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.ctx.destination);
    }
    const ctx = this.ctx;
    const master = this.master!;
    ctx.resume().catch(() => {});
    if (kind !== this.current) {
      this.clearSources();
      this.current = kind;
      const loop = (buffer: AudioBuffer, to: AudioNode) => {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        src.connect(to);
        src.start();
        this.sources.push(src);
      };
      if (kind === "rain") {
        const hiss = ctx.createBiquadFilter();
        hiss.type = "bandpass";
        hiss.frequency.value = 1800;
        hiss.Q.value = 0.4;
        const hissGain = ctx.createGain();
        hissGain.gain.value = 0.7;
        hiss.connect(hissGain).connect(master);
        loop(noiseBuffer(ctx, "pink"), hiss);
        const drops = ctx.createBiquadFilter();
        drops.type = "highpass";
        drops.frequency.value = 900;
        drops.connect(master);
        loop(rainDrops(ctx, 6), drops);
      } else {
        const soft = ctx.createBiquadFilter();
        soft.type = "lowpass";
        soft.frequency.value = kind === "brown" ? 900 : 5000;
        soft.connect(master);
        loop(noiseBuffer(ctx, kind), soft);
      }
    }
    this.fadeTo(Math.max(0, Math.min(1, volume)) * 0.6, 2);
  }

  stop() {
    if (!this.ctx || this.current === "off") return;
    this.fadeTo(0, 2);
    const kind = this.current;
    setTimeout(() => {
      if (this.current === kind && this.master?.gain.value === 0) {
        this.clearSources();
        this.current = "off";
      }
    }, 2200);
  }

  private fadeTo(value: number, seconds: number) {
    if (!this.ctx || !this.master) return;
    const g = this.master.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(value, now + seconds);
  }

  private clearSources() {
    this.sources.forEach((s) => {
      try {
        s.stop();
      } catch {}
    });
    this.sources = [];
  }
}

const player = new Player();

/** Plays the chosen soundscape while `active`, fading in and out. */
export function useSoundscape(
  kind: Soundscape,
  volume: number,
  active: boolean
) {
  const was = useRef(false);
  useEffect(() => {
    if (typeof AudioContext === "undefined") return;
    if (active && kind !== "off") {
      player.play(kind, volume);
      was.current = true;
    } else if (was.current) {
      player.stop();
      was.current = false;
    }
  }, [kind, volume, active]);
}

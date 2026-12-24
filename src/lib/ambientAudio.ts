import type { AmbientPresetId } from '../types/lockin';

/**
 * Pure Web Audio API offline ambient synthesizer.
 * Zero external audio files required: Soft Rain, Brown Noise, Quiet Hum.
 */
class OfflineAmbientEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private currentPreset: AmbientPresetId = 'off';
  private volume = 0.35;
  private muted = false;
  private stopTimerId: number | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private clearSources(): void {
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    }
    this.activeNodes = [];
  }

  private createNoiseBuffer(ctx: AudioContext, type: 'pink' | 'brown'): AudioBuffer {
    const length = ctx.sampleRate * 4;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = buffer.getChannelData(ch);
      if (type === 'brown') {
        let lastOut = 0;
        for (let i = 0; i < length; i += 1) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.02 * white) / 1.02;
          data[i] = lastOut * 3.2;
        }
      } else {
        // Pink-ish rain texture
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        let b3 = 0;
        let b4 = 0;
        let b5 = 0;
        let b6 = 0;
        for (let i = 0; i < length; i += 1) {
          const white = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + white * 0.0555179;
          b1 = 0.99332 * b1 + white * 0.0750759;
          b2 = 0.969 * b2 + white * 0.153852;
          b3 = 0.8665 * b3 + white * 0.3104856;
          b4 = 0.55 * b4 + white * 0.5329522;
          b5 = -0.7616 * b5 - white * 0.016898;
          data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
          b6 = white * 0.115926;
        }
      }
    }
    return buffer;
  }

  public setPreset(preset: AmbientPresetId): void {
    if (this.stopTimerId !== null) {
      window.clearTimeout(this.stopTimerId);
      this.stopTimerId = null;
    }
    this.currentPreset = preset;
    this.clearSources();

    if (preset === 'off') {
      this.rampVolume(0);
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    if (preset === 'rain') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'pink');
      src.loop = true;

      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1150;
      bandpass.Q.value = 0.55;

      const lowshelf = ctx.createBiquadFilter();
      lowshelf.type = 'lowshelf';
      lowshelf.frequency.value = 280;
      lowshelf.gain.value = 4;

      src.connect(bandpass);
      bandpass.connect(lowshelf);
      lowshelf.connect(this.masterGain);
      src.start();
      this.activeNodes.push(src, bandpass, lowshelf);
    } else if (preset === 'brown') {
      const src = ctx.createBufferSource();
      src.buffer = this.createNoiseBuffer(ctx, 'brown');
      src.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 340;

      src.connect(lp);
      lp.connect(this.masterGain);
      src.start();
      this.activeNodes.push(src, lp);
    } else if (preset === 'hum') {
      // Deep warm study room quiet hum (fundamental + subtle harmonic + gentle filtered air)
      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.value = 108;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 162;

      const oscGain1 = ctx.createGain();
      oscGain1.gain.value = 0.22;
      const oscGain2 = ctx.createGain();
      oscGain2.gain.value = 0.06;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 220;

      const air = ctx.createBufferSource();
      air.buffer = this.createNoiseBuffer(ctx, 'brown');
      air.loop = true;
      const airGain = ctx.createGain();
      airGain.gain.value = 0.14;

      osc1.connect(oscGain1);
      osc2.connect(oscGain2);
      oscGain1.connect(lp);
      oscGain2.connect(lp);
      air.connect(airGain);
      airGain.connect(lp);
      lp.connect(this.masterGain);

      osc1.start();
      osc2.start();
      air.start();
      this.activeNodes.push(osc1, osc2, oscGain1, oscGain2, air, airGain, lp);
    }

    this.rampVolume(this.muted ? 0 : this.volume);
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.currentPreset !== 'off' && !this.muted) {
      this.rampVolume(this.volume);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.currentPreset !== 'off') {
      this.rampVolume(muted ? 0 : this.volume);
    }
  }

  public stopAll(): void {
    this.currentPreset = 'off';
    this.rampVolume(0);
    if (this.stopTimerId !== null) {
      window.clearTimeout(this.stopTimerId);
    }
    this.stopTimerId = window.setTimeout(() => {
      this.stopTimerId = null;
      this.clearSources();
    }, 180);
  }

  private rampVolume(target: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target * 0.45, now, 0.08);
  }
}

export const ambientAudio = new OfflineAmbientEngine();

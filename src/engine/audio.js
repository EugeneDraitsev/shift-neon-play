// Procedural Web Audio API Engine:
// Adaptive Dual-Layer Soundtrack (Corporate Elevator Rhodes Bossa <-> Dark Dungeon Synth & Boss Ritual)
// + Procedural Convolution Reverb + Rich Tactile JUICE SFX

import { clamp, lerp } from './math.js';

function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.reverbNode = null;
    this.elevatorBus = null;
    this.dungeonBus = null;
    this.elevatorFilter = null;
    this.droneGain = null;
    this.droneOsc = null;
    this.noiseBuffer = null;

    this.muted = false;
    this.started = false;

    // Adaptive music parameters
    this.insight = 0;      // 0..1
    this.overtime = 0;     // 0..1
    this.bossIntensity = 0;// 0..1
    this.timeSlow = 0;     // 0..1

    // Sequencer state
    this._step = 0;
    this._nextNoteTime = 0;
    this._timerId = null;
  }

  init() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Master Limiter/Compressor for punchy AAA loudness without clipping
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 12;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.14;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.78;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    // Buses
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0.62;
    this.musicGain.connect(this.master);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = 0.85;
    this.sfxGain.connect(this.master);

    // Procedural Cathedral / Hall Convolution Reverb
    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = this._createReverbIR(ctx, 2.7, 2.8);
    const revWet = ctx.createGain();
    revWet.gain.value = 0.42;
    this.reverbNode.connect(revWet);
    revWet.connect(this.musicGain);

    // Elevator Muzak Bus (with lowpass filter that muffles as Insight grows)
    this.elevatorFilter = ctx.createBiquadFilter();
    this.elevatorFilter.type = 'lowpass';
    this.elevatorFilter.frequency.value = 4800;
    this.elevatorBus = ctx.createGain();
    this.elevatorBus.gain.value = 0.75;
    this.elevatorBus.connect(this.elevatorFilter);
    this.elevatorFilter.connect(this.musicGain);

    // Dungeon Synth Bus (splits dry + lush cathedral reverb)
    this.dungeonBus = ctx.createGain();
    this.dungeonBus.gain.value = 0.0;
    this.dungeonBus.connect(this.musicGain);
    this.dungeonBus.connect(this.reverbNode);

    // White/Pink Noise Buffer for drums, sparks, whispers & glass
    this.noiseBuffer = this._createNoiseBuffer(ctx, 2.0);

    // Continuous subtle room/abyss drone
    this._startDrone(ctx);

    this.started = true;
    this._nextNoteTime = ctx.currentTime + 0.08;
    this._timerId = setInterval(() => this._scheduler(), 35);
  }

  _createReverbIR(ctx, duration, decay) {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * duration);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        // Add early reflection spikes + smooth tail
        const early = i < rate * 0.09 && (i % 413 < 3) ? 0.5 : 0;
        data[i] = ((Math.random() * 2 - 1) * env * 0.65) + early * env;
      }
    }
    return buf;
  }

  _createNoiseBuffer(ctx, seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _startDrone(ctx) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 55; // A1 sub hum
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 55.45;

    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 140;
    flt.Q.value = 3.2;

    const gain = ctx.createGain();
    gain.gain.value = 0.02;

    osc.connect(flt);
    osc2.connect(flt);
    flt.connect(gain);
    gain.connect(this.musicGain);

    osc.start();
    osc2.start();
    this.droneOsc = osc;
    this.droneGain = gain;
    this.droneFilter = flt;
  }

  setMute(mute) {
    this.muted = mute;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(mute ? 0 : 0.78, this.ctx.currentTime, 0.04);
    }
  }

  setMusicState({ insight = 0, overtime = 0, bossIntensity = 0, timeSlow = 0 }) {
    this.insight = clamp(insight, 0, 1);
    this.overtime = clamp(overtime, 0, 1);
    this.bossIntensity = clamp(bossIntensity, 0, 1);
    this.timeSlow = clamp(timeSlow, 0, 1);

    if (!this.ctx || !this.started) return;
    const now = this.ctx.currentTime;

    // Crossfade Elevator Muzak <-> Dark Dungeon Synth based on Insight + Overtime + Boss!
    const darkMix = clamp(this.insight * 0.85 + this.overtime * 0.35 + this.bossIntensity * 1.0, 0, 1);
    const elevGain = clamp(1.0 - darkMix * 1.15, 0, 0.78) * (1 - this.bossIntensity);
    const dungGain = clamp(darkMix * 0.92, 0.0, 0.92);

    this.elevatorBus.gain.setTargetAtTime(elevGain, now, 0.25);
    this.dungeonBus.gain.setTargetAtTime(dungGain, now, 0.25);

    // Muffle elevator muzak as reality warps or time slows
    const elevCut = lerp(4600, 620, clamp(darkMix * 0.9 + this.timeSlow * 0.7, 0, 1));
    this.elevatorFilter.frequency.setTargetAtTime(elevCut, now, 0.2);

    // Abyssal drone swells with darkness
    this.droneGain.gain.setTargetAtTime(0.015 + darkMix * 0.11 + this.bossIntensity * 0.07, now, 0.3);
    this.droneFilter.frequency.setTargetAtTime(110 + darkMix * 180 + this.bossIntensity * 160, now, 0.3);
  }

  _scheduler() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const lookAhead = 0.14;
    // Tempo shifts gently: smooth 104 BPM in elevator, tense 118 BPM in boss fight, slowed in chronostasis
    const baseBpm = lerp(102, 122, this.bossIntensity);
    const bpm = baseBpm * lerp(1.0, 0.58, this.timeSlow);
    const stepDur = (60 / bpm) / 2; // 8th notes

    while (this._nextNoteTime < this.ctx.currentTime + lookAhead) {
      this._triggerStep(this._step, this._nextNoteTime, stepDur);
      this._nextNoteTime += stepDur;
      this._step = (this._step + 1) % 64;
    }
  }

  _triggerStep(step, t, stepDur) {
    const bar = Math.floor(step / 8); // 0..7 (8-bar phrase)
    const beat = step % 8;            // 0..7 (8th notes per bar)
    const darkMix = clamp(this.insight * 0.85 + this.overtime * 0.35 + this.bossIntensity, 0, 1);

    // =========================================================================
    // LAYER A: CORPORATE ELEVATOR MUZAK (FM Rhodes Bossa + Soft Bass + Brushes)
    // =========================================================================
    if (darkMix < 0.92 && this.bossIntensity < 0.5) {
      // Smooth lounge chord progression: Fmaj7 -> Em7 -> Dm9 -> Cmaj7 | Bbmaj7 -> Am7 -> G9 -> C6/9
      const elevChords = [
        [53, 60, 64, 69], [52, 59, 62, 67], [50, 57, 60, 64], [48, 55, 59, 64],
        [58, 62, 65, 69], [57, 60, 64, 67], [55, 59, 62, 69], [48, 55, 62, 64],
      ];
      const chord = elevChords[bar];
      // Tape warp detune increases with insight!
      const warpCents = Math.sin(step * 0.43) * this.insight * 42;

      // Syncopated Bossa comping pattern on 8th notes: 0, 3, 6
      if (beat === 0 || beat === 3 || beat === 6) {
        for (let i = 0; i < chord.length; i++) {
          this._playRhodes(midiToFreq(chord[i]) * Math.pow(2, warpCents / 1200), t, stepDur * 2.4, 0.095);
        }
      }
      // Gentle lounge melody notes
      const elevLead = [
        76, 0, 74, 72, 0, 69, 72, 0,
        71, 0, 69, 67, 0, 64, 0, 0,
        74, 0, 72, 69, 0, 67, 69, 0,
        72, 0, 0, 76, 74, 0, 72, 0,
        77, 0, 74, 72, 0, 69, 70, 0,
        72, 0, 69, 67, 0, 64, 0, 0,
        74, 0, 76, 79, 0, 76, 74, 0,
        72, 0, 69, 67, 0, 0, 0, 0,
      ];
      const leadNote = elevLead[step];
      if (leadNote > 0) {
        this._playRhodes(midiToFreq(leadNote) * Math.pow(2, warpCents / 1200), t, stepDur * 1.7, 0.11);
      }
      // Bossa walking bass on beats 0, 3, 4, 7
      if (beat === 0 || beat === 3 || beat === 4) {
        const root = chord[0] - 12 + (beat === 4 ? 7 : 0);
        this._playSoftBass(midiToFreq(root), t, stepDur * 1.9, 0.17, this.elevatorBus);
      }
      // Bossa brush shaker & rim click
      this._playBrush(t, beat % 2 === 0 ? 0.032 : 0.018, this.elevatorBus);
      if (beat === 0 || beat === 3 || beat === 6) {
        this._playRim(t, 0.045, this.elevatorBus);
      }
    }

    // =========================================================================
    // LAYER B: DARK DUNGEON SYNTH / ELDRITCH RITUAL (Cathedral Pad + Harpsichord Bells + Timpani)
    // =========================================================================
    if (darkMix > 0.08) {
      // Haunting D Phrygian / Harmonic Minor progression:
      // Dm -> Bbmaj7 -> Gm -> A7b9 | Dm -> Eb(Phrygian!) -> C#dim -> A
      const dungChords = [
        [50, 57, 62, 65], [46, 53, 58, 62], [43, 50, 55, 58], [45, 52, 57, 61],
        [50, 57, 62, 65], [51, 55, 58, 63], [49, 55, 58, 64], [45, 52, 57, 61],
      ];
      const dChord = dungChords[bar];

      // Lush Cathedral Synth Pad on start of each bar
      if (beat === 0) {
        for (let i = 0; i < dChord.length; i++) {
          this._playDungeonPad(midiToFreq(dChord[i]), t, stepDur * 8.2, 0.078);
        }
        // Deep pedal sub-bass
        this._playDungeonBass(midiToFreq(dChord[0] - 12), t, stepDur * 7.6, 0.22);
      }

      // Mystical Dungeon Synth Bell / Harpsichord Arpeggio (8th notes)
      const arpIdx = [0, 2, 1, 3, 2, 3, 1, 2][beat];
      if (beat % 2 === 0 || this.bossIntensity > 0.25 || this.overtime > 0.5) {
        const oct = (step % 16 === 6 || step % 16 === 14) ? 12 : 0;
        const n = dChord[arpIdx] + 12 + oct;
        this._playDungeonBell(midiToFreq(n), t, stepDur * 2.2, 0.075 + this.bossIntensity * 0.045);
      }

      // Haunting gothic melody motif on high insight / boss
      const gothicLead = [
        74, 0, 0, 75, 74, 0, 70, 0,
        69, 0, 0, 0, 70, 0, 69, 0,
        67, 0, 69, 70, 0, 74, 0, 0,
        73, 0, 0, 69, 0, 0, 0, 0,
        74, 0, 77, 0, 75, 0, 74, 0,
        75, 0, 79, 0, 74, 0, 0, 0,
        73, 0, 70, 0, 69, 0, 67, 0,
        69, 0, 0, 0, 0, 0, 0, 0,
      ];
      if (gothicLead[step] > 0 && (darkMix > 0.4 || this.bossIntensity > 0.1)) {
        this._playCathedralChoir(midiToFreq(gothicLead[step]), t, stepDur * 3.1, 0.068 + this.bossIntensity * 0.04);
      }

      // Ritual Timpani & War Drums during Overtime / True Shift / Boss Fight
      if (this.overtime > 0.5 || this.bossIntensity > 0.05) {
        const drumVol = 0.14 + this.bossIntensity * 0.24;
        if (beat === 0 || (this.bossIntensity > 0.35 && (beat === 3 || beat === 6))) {
          this._playTimpani(midiToFreq(dChord[0] - 12), t, drumVol);
        }
        if (this.bossIntensity > 0.2 && (beat === 2 || beat === 4 || beat === 7)) {
          this._playMetalHit(t, 0.05 + this.bossIntensity * 0.05);
        }
      }
    }
  }

  _playRhodes(freq, t, dur, vol) {
    const ctx = this.ctx;
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const g = ctx.createGain();

    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, t);
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 7.0, t);

    modGain.gain.setValueAtTime(freq * 0.55, t);
    modGain.gain.exponentialRampToValueAtTime(0.01, t + 0.12);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(g);
    g.connect(this.elevatorBus);

    carrier.start(t); mod.start(t);
    carrier.stop(t + dur + 0.05); mod.stop(t + dur + 0.05);
  }

  _playSoftBass(freq, t, dur, vol, bus) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(bus);
    osc.start(t);
    osc.stop(t + dur + 0.04);
  }

  _playBrush(t, vol, bus) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = ctx.createBiquadFilter();
    flt.type = 'highpass';
    flt.frequency.value = 5800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
    src.connect(flt); flt.connect(g); g.connect(bus);
    src.start(t, Math.random() * 1.2, 0.07);
  }

  _playRim(t, vol, bus) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(840, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.022);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    osc.connect(g); g.connect(bus);
    osc.start(t); osc.stop(t + 0.035);
  }

  _playDungeonPad(freq, t, dur, vol) {
    const ctx = this.ctx;
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc2.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq * 0.996, t);
    osc2.frequency.setValueAtTime(freq * 1.005, t);

    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(520, t);
    flt.frequency.linearRampToValueAtTime(1150, t + dur * 0.45);
    flt.frequency.linearRampToValueAtTime(380, t + dur);
    flt.Q.value = 1.8;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.42);
    g.gain.setValueAtTime(vol * 0.88, t + dur * 0.65);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc1.connect(flt); osc2.connect(flt);
    flt.connect(g); g.connect(this.dungeonBus);
    osc1.start(t); osc2.start(t);
    osc1.stop(t + dur + 0.08); osc2.stop(t + dur + 0.08);
  }

  _playDungeonBass(freq, t, dur, vol) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.setValueAtTime(240, t);
    flt.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(flt); flt.connect(g); g.connect(this.dungeonBus);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  _playDungeonBell(freq, t, dur, vol) {
    const ctx = this.ctx;
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const mGain = ctx.createGain();
    const g = ctx.createGain();

    car.type = 'triangle';
    car.frequency.setValueAtTime(freq, t);
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 2.756, t); // Metallic medieval bell ratio

    mGain.gain.setValueAtTime(freq * 1.4, t);
    mGain.gain.exponentialRampToValueAtTime(0.01, t + dur * 0.55);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    mod.connect(mGain); mGain.connect(car.frequency);
    car.connect(g); g.connect(this.dungeonBus);
    car.start(t); mod.start(t);
    car.stop(t + dur + 0.06); mod.stop(t + dur + 0.06);
  }

  _playCathedralChoir(freq, t, dur, vol) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);
    // Formant-like bandpass filter ("Ahh / Ooh" gothic synth choir)
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(820, t);
    f1.Q.value = 4.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    osc.connect(f1); f1.connect(g); g.connect(this.dungeonBus);
    osc.start(t); osc.stop(t + dur + 0.08);
  }

  _playTimpani(freq, t, vol) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(Math.max(48, freq * 1.45), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(36, freq * 0.85), t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    osc.connect(g); g.connect(this.dungeonBus);
    osc.start(t); osc.stop(t + 0.4);
  }

  _playMetalHit(t, vol) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3400;
    bp.Q.value = 5.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    src.connect(bp); bp.connect(g); g.connect(this.dungeonBus);
    src.start(t, Math.random(), 0.12);
  }

  // =========================================================================
  // TACTILE JUICE SFX LIBRARY
  // =========================================================================

  playClick(pitch = 1.0) {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(160 * pitch, t + 0.035);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    osc.connect(g); g.connect(this.sfxGain);
    osc.start(t); osc.stop(t + 0.05);
  }

  playStamp(perfect = true, combo = 1) {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // Heavy mechanical thump
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(170, t);
    thump.frequency.exponentialRampToValueAtTime(34, t + 0.14);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.45, t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    thump.connect(tg); tg.connect(this.sfxGain);
    thump.start(t); thump.stop(t + 0.2);

    // Metallic snap noise
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = perfect ? 2600 : 1200;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.24, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    src.connect(bp); bp.connect(ng); ng.connect(this.sfxGain);
    src.start(t, Math.random(), 0.07);

    // Pentatonic rising combo chime!
    const scale = [62, 65, 67, 69, 72, 74, 77, 79, 81, 84];
    const baseMidi = scale[Math.min(combo, scale.length - 1)];
    const chime = ctx.createOscillator();
    chime.type = perfect ? 'triangle' : 'sine';
    chime.frequency.setValueAtTime(midiToFreq(baseMidi), t + 0.015);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(perfect ? 0.22 : 0.11, t + 0.015);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + (perfect ? 0.42 : 0.2));
    chime.connect(cg); cg.connect(this.sfxGain);
    if (perfect) cg.connect(this.reverbNode);
    chime.start(t + 0.015); chime.stop(t + 0.45);

    if (perfect) {
      const fifth = ctx.createOscillator();
      fifth.type = 'sine';
      fifth.frequency.setValueAtTime(midiToFreq(baseMidi + 7), t + 0.055);
      const fg = ctx.createGain();
      fg.gain.setValueAtTime(0.14, t + 0.055);
      fg.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
      fifth.connect(fg); fg.connect(this.sfxGain); fg.connect(this.reverbNode);
      fifth.start(t + 0.055); fifth.stop(t + 0.5);
    }
  }

  playCoin(count = 3) {
    if (!this.started) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const n = Math.min(count, 6);
    for (let i = 0; i < n; i++) {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const f = 1480 + i * 190 + Math.random() * 80;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.setValueAtTime(f * 1.25, t + 0.03);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      osc.connect(g); g.connect(this.sfxGain);
      osc.start(t); osc.stop(t + 0.2);
    }
  }

  playError() {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const f of [145, 136]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.linearRampToValueAtTime(f * 0.72, t + 0.26);
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass'; flt.frequency.value = 780;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(flt); flt.connect(g); g.connect(this.sfxGain);
      osc.start(t); osc.stop(t + 0.3);
    }
  }

  playSpark() {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3200 + Math.random() * 2400, t);
    bp.Q.value = 3.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    src.connect(bp); bp.connect(g); g.connect(this.sfxGain);
    src.start(t, Math.random(), 0.06);
  }

  playAnomaly() {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // Tritone eerie swell + breathy noise
    for (const m of [50, 56, 63]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(m), t);
      osc.frequency.linearRampToValueAtTime(midiToFreq(m) * 0.96, t + 0.9);
      const flt = ctx.createBiquadFilter();
      flt.type = 'bandpass'; flt.frequency.value = 650; flt.Q.value = 3.0;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.14);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
      osc.connect(flt); flt.connect(g); g.connect(this.sfxGain); g.connect(this.reverbNode);
      osc.start(t); osc.stop(t + 1.0);
    }
  }

  playEyePop() {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(980, t + 0.06);
    osc.frequency.exponentialRampToValueAtTime(160, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    osc.connect(g); g.connect(this.sfxGain); g.connect(this.reverbNode);
    osc.start(t); osc.stop(t + 0.24);
  }

  playBellHorn(overtime = false) {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    // Industrial shift horn / eldritch bell
    const freqs = overtime ? [146.8, 207.6, 293.6] : [220, 330, 440];
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = overtime ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, t);
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass'; flt.frequency.value = overtime ? 900 : 1800;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.45);
      osc.connect(flt); flt.connect(g); g.connect(this.sfxGain); g.connect(this.reverbNode);
      osc.start(t); osc.stop(t + 1.5);
    }
  }

  playGlassShatter() {
    if (!this.started) return;
    const ctx = this.ctx, now = ctx.currentTime;
    // Massive bass rip
    const sub = ctx.createOscillator();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(26, now + 0.9);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.42, now);
    sg.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
    sub.connect(sg); sg.connect(this.sfxGain); sg.connect(this.reverbNode);
    sub.start(now); sub.stop(now + 1.05);

    // 16 cascading glass shards
    for (let i = 0; i < 16; i++) {
      const t = now + i * 0.028 + Math.random() * 0.03;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1800 + Math.random() * 4200, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14 + Math.random() * 0.14);
      osc.connect(g); g.connect(this.sfxGain); g.connect(this.reverbNode);
      osc.start(t); osc.stop(t + 0.3);
    }
  }

  playShot(charged = false) {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = charged ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(charged ? 640 : 480, t);
    osc.frequency.exponentialRampToValueAtTime(charged ? 62 : 95, t + (charged ? 0.28 : 0.14));
    const g = ctx.createGain();
    g.gain.setValueAtTime(charged ? 0.34 : 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (charged ? 0.32 : 0.16));
    osc.connect(g); g.connect(this.sfxGain);
    if (charged) g.connect(this.reverbNode);
    osc.start(t); osc.stop(t + 0.35);
  }

  playDash() {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, t);
    bp.frequency.exponentialRampToValueAtTime(280, t + 0.18);
    bp.Q.value = 1.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.26, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    src.connect(bp); bp.connect(g); g.connect(this.sfxGain);
    src.start(t, Math.random(), 0.22);
  }

  playBossRoar() {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const f of [68, 73.4, 103.8]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 1.15, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.65, t + 1.3);
      const flt = ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(680, t);
      flt.frequency.linearRampToValueAtTime(180, t + 1.3);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.24, t + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      osc.connect(flt); flt.connect(g); g.connect(this.sfxGain); g.connect(this.reverbNode);
      osc.start(t); osc.stop(t + 1.45);
    }
  }

  playBossHit(crit = false) {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(crit ? 880 : 320, t);
    osc.frequency.exponentialRampToValueAtTime(crit ? 220 : 90, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(crit ? 0.28 : 0.16, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(g); g.connect(this.sfxGain);
    if (crit) g.connect(this.reverbNode);
    osc.start(t); osc.stop(t + 0.22);
  }

  playChrono() {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(92, t + 0.65);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
    osc.connect(g); g.connect(this.sfxGain); g.connect(this.reverbNode);
    osc.start(t); osc.stop(t + 0.75);
  }
}

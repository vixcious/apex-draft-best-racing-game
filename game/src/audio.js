// APEX DRAFT — WebAudio synthesis: engine hum pitched by speed, skid noise,
// apex ding, boost whoosh, countdown beeps, finish fanfare. No audio files;
// everything is oscillators and filtered noise. Starts on first user gesture.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let skidGain = null;
  let muted = false;

  function ensure() {
    if (ctx) return true;
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(filter).connect(engineGain).connect(ctx.destination);
      engineOsc.start();

      const noiseLen = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
      const skid = ctx.createBufferSource();
      skid.buffer = buffer;
      skid.loop = true;
      const skidFilter = ctx.createBiquadFilter();
      skidFilter.type = 'bandpass';
      skidFilter.frequency.value = 1400;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skid.connect(skidFilter).connect(skidGain).connect(ctx.destination);
      skid.start();
      return true;
    } catch {
      return false;
    }
  }

  function tone(freq, dur, type = 'sine', vol = 0.16, slideTo = null, delay = 0) {
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  return {
    unlock() {
      if (ensure() && ctx.state === 'suspended') ctx.resume();
    },
    toggleMute() {
      muted = !muted;
      if (engineGain) engineGain.gain.value = 0;
      if (skidGain) skidGain.gain.value = 0;
      return muted;
    },
    isMuted: () => muted,
    // Continuous sounds from the player car's state, called every frame.
    update(car, racing) {
      if (!ctx || muted) return;
      const speedT = Math.min(1, Math.abs(car.speed) / car.type.topSpeed);
      engineOsc.frequency.setTargetAtTime(55 + speedT * 165 + (car.boosting ? 40 : 0), ctx.currentTime, 0.06);
      engineGain.gain.setTargetAtTime(racing ? 0.035 + speedT * 0.05 : 0, ctx.currentTime, 0.08);
      const skidding = car.drifting || car.surface === 'gravel';
      skidGain.gain.setTargetAtTime(skidding && racing ? 0.07 : 0, ctx.currentTime, 0.05);
    },
    play(event) {
      if (!ensure() || muted) return;
      if (event === 'beep') tone(440, 0.14, 'square', 0.1);
      else if (event === 'go') tone(880, 0.32, 'square', 0.12);
      else if (event === 'ding') { tone(1318, 0.12, 'sine', 0.14); tone(1760, 0.18, 'sine', 0.1, null, 0.05); }
      else if (event === 'scrape') tone(180, 0.1, 'sawtooth', 0.08, 90);
      else if (event === 'bump') tone(120, 0.12, 'sine', 0.16, 60);
      else if (event === 'fanfare') {
        [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.14, null, i * 0.11));
      }
    },
  };
}

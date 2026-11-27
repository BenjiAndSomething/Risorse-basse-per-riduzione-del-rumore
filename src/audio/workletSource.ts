export const VOXPURA_WORKLET_CODE = `
class VoxPuraProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.params = {
      highPassHz: 85,
      lowPassHz: 14000,
      notchMode: 'off',
      notchHz: 50,
      thresholdDb: -42,
      reductionDb: 28,
      releaseMs: 160,
      voicePreservation: 90,
      inputGainDb: 0,
      outputGainDb: 0,
      bypass: false,
    };

    this.meteringPaused = false;

    // Calibration state
    this.calibrating = false;
    this.calSumSq = 0;
    this.calCount = 0;
    this.calTargetSamples = Math.round(sampleRate * 1.4);

    // Biquad states (left/mono channel + optional stereo channel)
    this.hpf = this._createBiquadState();
    this.notch = this._createBiquadState();
    this.lpf = this._createBiquadState();
    this.deHissShelf = this._createBiquadState();

    // Cached coefficients
    this.hpfCoeffs = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
    this.notchCoeffs = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
    this.lpfCoeffs = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
    this.deHissCoeffs = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };

    // Expander envelope state
    this.envLinear = 0;
    this.holdCounter = 0;
    this.smoothedGain = 1.0;
    this.lastDeHissDb = 0;

    // Pre-computed constants updated on param change
    this.inputGainLin = 1.0;
    this.outputGainLin = 1.0;
    this.attackCoeff = 0;
    this.releaseCoeff = 0;
    this.gainAttackCoeff = 0;
    this.gainReleaseCoeff = 0;
    this.holdSamples = 0;

    // Metering accumulators (zero allocations in process)
    this.meterCounter = 0;
    this.meterInterval = Math.round(sampleRate * 0.045); // ~22 Hz
    this.rawSumSq = 0;
    this.rawPeak = 0;
    this.cleanSumSq = 0;
    this.cleanPeak = 0;
    this.lastGainReductionDb = 0;

    this._recomputeAll();

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'params' && msg.params) {
        this.params = { ...this.params, ...msg.params };
        this._recomputeAll();
      } else if (msg.type === 'metering-paused') {
        this.meteringPaused = Boolean(msg.paused);
      } else if (msg.type === 'calibrate') {
        this.calibrating = true;
        this.calSumSq = 0;
        this.calCount = 0;
        this.calTargetSamples = Math.round(sampleRate * 1.4);
      }
    };
  }

  _createBiquadState() {
    return { x1: 0, x2: 0, y1: 0, y2: 0 };
  }

  _dbToLin(db) {
    return db <= -96 ? 0 : Math.pow(10, db / 20);
  }

  _linToDb(lin) {
    return Math.max(-96, 20 * Math.log10(Math.max(lin, 1e-6)));
  }

  _computeHPF(freq) {
    const f = Math.min(sampleRate * 0.45, Math.max(10, freq));
    const w0 = (2 * Math.PI * f) / sampleRate;
    const cosW0 = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * 0.7071);
    const a0 = 1 + alpha;
    return {
      b0: (1 + cosW0) / 2 / a0,
      b1: -(1 + cosW0) / a0,
      b2: (1 + cosW0) / 2 / a0,
      a1: (-2 * cosW0) / a0,
      a2: (1 - alpha) / a0,
    };
  }

  _computeLPF(freq) {
    const f = Math.min(sampleRate * 0.47, Math.max(50, freq));
    const w0 = (2 * Math.PI * f) / sampleRate;
    const cosW0 = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * 0.7071);
    const a0 = 1 + alpha;
    return {
      b0: (1 - cosW0) / 2 / a0,
      b1: (1 - cosW0) / a0,
      b2: (1 - cosW0) / 2 / a0,
      a1: (-2 * cosW0) / a0,
      a2: (1 - alpha) / a0,
    };
  }

  _computeNotch(freq) {
    const f = Math.min(sampleRate * 0.45, Math.max(20, freq));
    const w0 = (2 * Math.PI * f) / sampleRate;
    const cosW0 = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * 8.0);
    const a0 = 1 + alpha;
    return {
      b0: 1 / a0,
      b1: (-2 * cosW0) / a0,
      b2: 1 / a0,
      a1: (-2 * cosW0) / a0,
      a2: (1 - alpha) / a0,
    };
  }

  _computeHighShelf(freq, gainDb) {
    const f = Math.min(sampleRate * 0.45, Math.max(1000, freq));
    const A = Math.pow(10, gainDb / 40);
    const w0 = (2 * Math.PI * f) / sampleRate;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const alpha = (sinW0 / 2) * Math.sqrt((A + 1 / A) * (1 / 0.7071 - 1) + 2);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;

    const b0 = A * (A + 1 + (A - 1) * cosW0 + twoSqrtAAlpha);
    const b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    const b2 = A * (A + 1 + (A - 1) * cosW0 - twoSqrtAAlpha);
    const a0 = A + 1 - (A - 1) * cosW0 + twoSqrtAAlpha;
    const a1 = 2 * (A - 1 - (A + 1) * cosW0);
    const a2 = A + 1 - (A - 1) * cosW0 - twoSqrtAAlpha;

    return {
      b0: b0 / a0,
      b1: b1 / a0,
      b2: b2 / a0,
      a1: a1 / a0,
      a2: a2 / a0,
    };
  }

  _recomputeAll() {
    this.hpfCoeffs = this._computeHPF(this.params.highPassHz);
    this.lpfCoeffs = this._computeLPF(this.params.lowPassHz);

    if (this.params.notchMode !== 'off') {
      const nf =
        this.params.notchMode === '50hz'
          ? 50
          : this.params.notchMode === '60hz'
            ? 60
            : this.params.notchHz;
      this.notchCoeffs = this._computeNotch(nf);
    }

    this.inputGainLin = this._dbToLin(this.params.inputGainDb);
    this.outputGainLin = this._dbToLin(this.params.outputGainDb);

    // Envelope detector time constants
    this.attackCoeff = Math.exp(-1 / (sampleRate * 0.0025)); // 2.5ms fast speech onset
    const relSec = Math.max(0.05, this.params.releaseMs / 1000);
    this.releaseCoeff = Math.exp(-1 / (sampleRate * relSec));

    // Smooth gain slewing prevents zipper noise
    this.gainAttackCoeff = Math.exp(-1 / (sampleRate * 0.002)); // 2ms open
    this.gainReleaseCoeff = Math.exp(-1 / (sampleRate * (relSec * 0.7)));

    // Hold time scales with voice preservation (50ms..140ms) so syllables never cut
    const holdSec = 0.04 + (this.params.voicePreservation / 100) * 0.1;
    this.holdSamples = Math.round(sampleRate * holdSec);
  }

  _runBiquad(x, c, s) {
    const y = c.b0 * x + c.b1 * s.x1 + c.b2 * s.x2 - c.a1 * s.y1 - c.a2 * s.y2;
    s.x2 = s.x1;
    s.x1 = x;
    s.y2 = s.y1;
    s.y1 = y;
    return y;
  }

  _computeReductionDb(levelDb) {
    const maxRed = this.params.reductionDb;
    if (maxRed <= 0) return 0;

    const vp = Math.min(100, Math.max(0, this.params.voicePreservation));
    const kneeDb = 6 + (vp / 100) * 10;
    const upperKnee = this.params.thresholdDb + kneeDb * 0.5;
    if (levelDb >= upperKnee) return 0;

    const below = upperKnee - levelDb;
    const ratioFactor = 1.6 + (1 - vp / 100) * 1.4;
    let atten = 0;
    if (below < kneeDb) {
      const t = below / kneeDb;
      atten = t * t * kneeDb * (ratioFactor - 1);
    } else {
      atten = kneeDb * (ratioFactor - 1) + (below - kneeDb) * ratioFactor;
    }
    return Math.min(maxRed, Math.max(0, atten));
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) {
      return true;
    }

    const inCh = input[0];
    const outCh0 = output[0];
    const n = inCh.length;
    const useNotch = this.params.notchMode !== 'off';
    const isBypass = this.params.bypass;
    const threshLin = this._dbToLin(this.params.thresholdDb);

    for (let i = 0; i < n; i++) {
      const rawSample = inCh[i] * this.inputGainLin;
      const absRaw = Math.abs(rawSample);
      this.rawSumSq += rawSample * rawSample;
      if (absRaw > this.rawPeak) this.rawPeak = absRaw;

      let processed = rawSample;

      if (!isBypass) {
        // 1. Subsonic high-pass
        processed = this._runBiquad(processed, this.hpfCoeffs, this.hpf);

        // 2. Optional mains hum notch
        if (useNotch) {
          processed = this._runBiquad(processed, this.notchCoeffs, this.notch);
        }

        // 3. Ultrasonic / hiss low-pass
        processed = this._runBiquad(processed, this.lpfCoeffs, this.lpf);

        // Calibration sampling on filtered signal
        if (this.calibrating) {
          this.calSumSq += processed * processed;
          this.calCount++;
          if (this.calCount >= this.calTargetSamples) {
            const rms = Math.sqrt(this.calSumSq / Math.max(1, this.calCount));
            this.port.postMessage({
              type: 'calibration-result',
              ambientRmsDb: this._linToDb(rms),
            });
            this.calibrating = false;
          }
        }

        // 4. Envelope follower with hold
        const absFilt = Math.abs(processed);
        if (absFilt > this.envLinear) {
          this.envLinear = this.attackCoeff * this.envLinear + (1 - this.attackCoeff) * absFilt;
        } else {
          this.envLinear = this.releaseCoeff * this.envLinear + (1 - this.releaseCoeff) * absFilt;
        }

        if (this.envLinear >= threshLin) {
          this.holdCounter = this.holdSamples;
        } else if (this.holdCounter > 0) {
          this.holdCounter--;
        }

        // During hold window, keep target reduction at 0 dB to preserve natural voice tails
        let targetRedDb = 0;
        if (this.holdCounter <= 0) {
          const envDb = this._linToDb(this.envLinear);
          targetRedDb = this._computeReductionDb(envDb);
        }

        const targetGain = this._dbToLin(-targetRedDb);
        if (targetGain > this.smoothedGain) {
          this.smoothedGain =
            this.gainAttackCoeff * this.smoothedGain + (1 - this.gainAttackCoeff) * targetGain;
        } else {
          this.smoothedGain =
            this.gainReleaseCoeff * this.smoothedGain + (1 - this.gainReleaseCoeff) * targetGain;
        }

        this.lastGainReductionDb = Math.max(0, -this._linToDb(this.smoothedGain));

        // 5. Subtle dynamic high-frequency de-hiss shelf only when noise reduction is active
        const desiredShelfDb = targetRedDb > 3 ? -Math.min(6, targetRedDb * 0.25) : 0;
        if (Math.abs(desiredShelfDb - this.lastDeHissDb) > 0.5) {
          this.lastDeHissDb = desiredShelfDb;
          this.deHissCoeffs = this._computeHighShelf(3800, desiredShelfDb);
        }
        if (this.lastDeHissDb < -0.2) {
          processed = this._runBiquad(processed, this.deHissCoeffs, this.deHissShelf);
        }

        processed *= this.smoothedGain;
      } else {
        this.lastGainReductionDb = 0;
      }

      // 6. Output gain + transparent soft limiter above -0.9 dBFS
      processed *= this.outputGainLin;
      if (processed > 0.9) {
        processed = 0.9 + 0.1 * Math.tanh((processed - 0.9) / 0.1);
      } else if (processed < -0.9) {
        processed = -0.9 - 0.1 * Math.tanh((-processed - 0.9) / 0.1);
      }

      const absClean = Math.abs(processed);
      this.cleanSumSq += processed * processed;
      if (absClean > this.cleanPeak) this.cleanPeak = absClean;

      outCh0[i] = processed;
      for (let ch = 1; ch < output.length; ch++) {
        output[ch][i] = processed;
      }
    }

    this.meterCounter += n;
    if (this.meterCounter >= this.meterInterval) {
      if (!this.meteringPaused) {
        const count = Math.max(1, this.meterCounter);
        const rawRms = Math.sqrt(this.rawSumSq / count);
        const cleanRms = Math.sqrt(this.cleanSumSq / count);
        this.port.postMessage({
          type: 'meters',
          rawRmsDb: this._linToDb(rawRms),
          rawPeakDb: this._linToDb(this.rawPeak),
          cleanRmsDb: this._linToDb(cleanRms),
          cleanPeakDb: this._linToDb(this.cleanPeak),
          gainReductionDb: this.lastGainReductionDb,
        });
      }
      this.meterCounter = 0;
      this.rawSumSq = 0;
      this.rawPeak = 0;
      this.cleanSumSq = 0;
      this.cleanPeak = 0;
    }

    return true;
  }
}

registerProcessor('voxpura-processor', VoxPuraProcessor);
`;

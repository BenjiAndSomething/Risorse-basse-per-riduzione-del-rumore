export type NotchMode = 'off' | '50hz' | '60hz' | 'custom';

export interface DspParams {
  highPassHz: number;
  lowPassHz: number;
  notchMode: NotchMode;
  notchHz: number;
  thresholdDb: number;
  reductionDb: number;
  releaseMs: number;
  voicePreservation: number;
  inputGainDb: number;
  outputGainDb: number;
  bypass: boolean;
}

export interface DspPreset {
  id: string;
  label: string;
  description: string;
  params: Partial<DspParams>;
}

export interface DevicePreferences {
  defaultInputId: string;
  defaultOutputId: string;
  monitorVolume: number;
  monitorMuted: boolean;
  ecoMode: boolean;
  keepAwake: boolean;
}

export const DEFAULT_DSP_PARAMS: Readonly<DspParams> = {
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

export const DEFAULT_DEVICE_PREFERENCES: Readonly<DevicePreferences> = {
  defaultInputId: 'default',
  defaultOutputId: 'default',
  monitorVolume: 0.7,
  monitorMuted: true,
  ecoMode: false,
  keepAwake: true,
};

export const DSP_PRESETS: DspPreset[] = [
  {
    id: 'natural-voice',
    label: 'Voce Naturale',
    description: 'Bilanciamento trasparente per parlato naturale e chiamate.',
    params: {
      highPassHz: 85,
      lowPassHz: 14000,
      notchMode: 'off',
      thresholdDb: -42,
      reductionDb: 28,
      releaseMs: 160,
      voicePreservation: 90,
    },
  },
  {
    id: 'noisy-office',
    label: 'Ambiente Rumoroso',
    description: 'Taglio sub-bassi più deciso e riduzione profonda per ventole o traffico.',
    params: {
      highPassHz: 130,
      lowPassHz: 10500,
      notchMode: '50hz',
      notchHz: 50,
      thresholdDb: -35,
      reductionDb: 38,
      releaseMs: 140,
      voicePreservation: 80,
    },
  },
  {
    id: 'podcast-warm',
    label: 'Studio Podcast',
    description: 'Preserva tutte le armoniche calde riducendo solo il fruscio di fondo.',
    params: {
      highPassHz: 65,
      lowPassHz: 16500,
      notchMode: 'off',
      thresholdDb: -48,
      reductionDb: 22,
      releaseMs: 210,
      voicePreservation: 96,
    },
  },
  {
    id: 'electrical-hum',
    label: 'Anti-Ronzio Elettrico',
    description: 'Isola ronzii di rete a 50 Hz e fruscii acuti senza comprimere la voce.',
    params: {
      highPassHz: 95,
      lowPassHz: 12000,
      notchMode: '50hz',
      notchHz: 50,
      thresholdDb: -44,
      reductionDb: 26,
      releaseMs: 170,
      voicePreservation: 92,
    },
  },
];

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clampDspParams(input: Partial<DspParams>): DspParams {
  const merged: DspParams = { ...DEFAULT_DSP_PARAMS, ...input };
  const notchMode: NotchMode =
    merged.notchMode === '50hz' ||
    merged.notchMode === '60hz' ||
    merged.notchMode === 'custom'
      ? merged.notchMode
      : 'off';

  const resolvedNotchHz =
    notchMode === '50hz'
      ? 50
      : notchMode === '60hz'
        ? 60
        : clamp(Math.round(merged.notchHz), 40, 400);

  return {
    highPassHz: clamp(Math.round(merged.highPassHz), 20, 350),
    lowPassHz: clamp(Math.round(merged.lowPassHz), 4000, 20000),
    notchMode,
    notchHz: resolvedNotchHz,
    thresholdDb: clamp(Math.round(merged.thresholdDb * 10) / 10, -65, -15),
    reductionDb: clamp(Math.round(merged.reductionDb), 0, 48),
    releaseMs: clamp(Math.round(merged.releaseMs), 50, 400),
    voicePreservation: clamp(Math.round(merged.voicePreservation), 0, 100),
    inputGainDb: clamp(Math.round(merged.inputGainDb * 10) / 10, -12, 18),
    outputGainDb: clamp(Math.round(merged.outputGainDb * 10) / 10, -12, 12),
    bypass: Boolean(merged.bypass),
  };
}

export function isDspModified(params: DspParams): boolean {
  return (
    params.highPassHz !== DEFAULT_DSP_PARAMS.highPassHz ||
    params.lowPassHz !== DEFAULT_DSP_PARAMS.lowPassHz ||
    params.notchMode !== DEFAULT_DSP_PARAMS.notchMode ||
    (params.notchMode === 'custom' && params.notchHz !== DEFAULT_DSP_PARAMS.notchHz) ||
    params.thresholdDb !== DEFAULT_DSP_PARAMS.thresholdDb ||
    params.reductionDb !== DEFAULT_DSP_PARAMS.reductionDb ||
    params.releaseMs !== DEFAULT_DSP_PARAMS.releaseMs ||
    params.voicePreservation !== DEFAULT_DSP_PARAMS.voicePreservation ||
    params.inputGainDb !== DEFAULT_DSP_PARAMS.inputGainDb ||
    params.outputGainDb !== DEFAULT_DSP_PARAMS.outputGainDb ||
    params.bypass !== DEFAULT_DSP_PARAMS.bypass
  );
}

export function linearToDb(linear: number): number {
  const safe = Math.max(linear, 1e-6);
  return Math.max(-96, 20 * Math.log10(safe));
}

export function dbToLinear(db: number): number {
  if (db <= -96) return 0;
  return Math.pow(10, db / 20);
}

/**
 * Computes the attenuation (in dB, >= 0) applied by a soft-knee downward expander.
 * Signals above (thresholdDb + knee/2) pass at 0 dB reduction so natural voice is unaltered.
 */
export function computeExpanderGainReductionDb(
  levelDb: number,
  thresholdDb: number,
  maxReductionDb: number,
  voicePreservation: number = 90
): number {
  if (maxReductionDb <= 0) return 0;
  // Higher voicePreservation -> wider soft knee (6..16 dB) for smooth, natural transitions
  const kneeDb = 6 + (clamp(voicePreservation, 0, 100) / 100) * 10;
  const upperKnee = thresholdDb + kneeDb * 0.5;
  if (levelDb >= upperKnee) return 0;

  const below = upperKnee - levelDb;
  // Ratio ramps smoothly based on knee & below distance, capped at maxReductionDb
  const ratioFactor = 1.6 + (1 - clamp(voicePreservation, 0, 100) / 100) * 1.4;
  let attenuation = 0;

  if (below < kneeDb) {
    // Quadratic soft knee transition
    const t = below / kneeDb;
    attenuation = t * t * kneeDb * (ratioFactor - 1);
  } else {
    attenuation =
      kneeDb * (ratioFactor - 1) + (below - kneeDb) * ratioFactor;
  }

  return clamp(attenuation, 0, maxReductionDb);
}

export interface BiquadCoefficients {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

export function computeHighPassBiquad(
  freqHz: number,
  sampleRate: number,
  q: number = 0.7071
): BiquadCoefficients {
  const clampedFreq = clamp(freqHz, 10, sampleRate * 0.45);
  const w0 = (2 * Math.PI * clampedFreq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cosW0) / 2 / a0,
    b1: -(1 + cosW0) / a0,
    b2: (1 + cosW0) / 2 / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

export function computeLowPassBiquad(
  freqHz: number,
  sampleRate: number,
  q: number = 0.7071
): BiquadCoefficients {
  const clampedFreq = clamp(freqHz, 50, sampleRate * 0.47);
  const w0 = (2 * Math.PI * clampedFreq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 - cosW0) / 2 / a0,
    b1: (1 - cosW0) / a0,
    b2: (1 - cosW0) / 2 / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

export function computeNotchBiquad(
  freqHz: number,
  sampleRate: number,
  q: number = 8.0
): BiquadCoefficients {
  const clampedFreq = clamp(freqHz, 20, sampleRate * 0.45);
  const w0 = (2 * Math.PI * clampedFreq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: 1 / a0,
    b1: (-2 * cosW0) / a0,
    b2: 1 / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

export function evaluateBiquadMagnitudeDb(
  coeffs: BiquadCoefficients,
  freqHz: number,
  sampleRate: number
): number {
  const w = (2 * Math.PI * freqHz) / sampleRate;
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cos2W = Math.cos(2 * w);
  const sin2W = Math.sin(2 * w);

  const numRe = coeffs.b0 + coeffs.b1 * cosW + coeffs.b2 * cos2W;
  const numIm = -(coeffs.b1 * sinW + coeffs.b2 * sin2W);
  const denRe = 1 + coeffs.a1 * cosW + coeffs.a2 * cos2W;
  const denIm = -(coeffs.a1 * sinW + coeffs.a2 * sin2W);

  const numMagSq = numRe * numRe + numIm * numIm;
  const denMagSq = Math.max(1e-12, denRe * denRe + denIm * denIm);
  const mag = Math.sqrt(numMagSq / denMagSq);
  return linearToDb(mag);
}

export function evaluateFilterChainDb(
  freqHz: number,
  params: DspParams,
  sampleRate: number = 48000
): number {
  if (params.bypass) return 0;
  const hpf = computeHighPassBiquad(params.highPassHz, sampleRate);
  const lpf = computeLowPassBiquad(params.lowPassHz, sampleRate);

  let totalDb =
    evaluateBiquadMagnitudeDb(hpf, freqHz, sampleRate) +
    evaluateBiquadMagnitudeDb(lpf, freqHz, sampleRate);

  if (params.notchMode !== 'off') {
    const notchFreq =
      params.notchMode === '50hz'
        ? 50
        : params.notchMode === '60hz'
          ? 60
          : params.notchHz;
    const notch = computeNotchBiquad(notchFreq, sampleRate, 8.0);
    totalDb += evaluateBiquadMagnitudeDb(notch, freqHz, sampleRate);
  }

  return totalDb;
}

export function suggestCalibrationParams(
  ambientRmsDb: number,
  current: DspParams
): DspParams {
  // Set threshold cleanly above measured ambient floor (+7.5 dB headroom)
  // so quiet speech enters effortlessly while steady room noise is suppressed.
  const targetThreshold = clamp(Math.round((ambientRmsDb + 7.5) * 2) / 2, -62, -20);
  const suggestedDepth =
    ambientRmsDb > -40 ? 34 : ambientRmsDb > -52 ? 28 : 22;

  return clampDspParams({
    ...current,
    thresholdDb: targetThreshold,
    reductionDb: suggestedDepth,
    bypass: false,
  });
}

export function serializeStoredConfig(
  params: DspParams,
  devices: DevicePreferences
): string {
  return JSON.stringify({ params, devices });
}

export function parseStoredConfig(raw: string | null): {
  params: DspParams;
  devices: DevicePreferences;
} {
  if (!raw) {
    return {
      params: { ...DEFAULT_DSP_PARAMS },
      devices: { ...DEFAULT_DEVICE_PREFERENCES },
    };
  }
  try {
    const parsed = JSON.parse(raw) as {
      params?: Partial<DspParams>;
      devices?: Partial<DevicePreferences>;
    };
    const params = clampDspParams(parsed.params ?? {});
    const rawDev = parsed.devices ?? {};
    const devices: DevicePreferences = {
      defaultInputId:
        typeof rawDev.defaultInputId === 'string' && rawDev.defaultInputId.length > 0
          ? rawDev.defaultInputId
          : DEFAULT_DEVICE_PREFERENCES.defaultInputId,
      defaultOutputId:
        typeof rawDev.defaultOutputId === 'string' && rawDev.defaultOutputId.length > 0
          ? rawDev.defaultOutputId
          : DEFAULT_DEVICE_PREFERENCES.defaultOutputId,
      monitorVolume:
        typeof rawDev.monitorVolume === 'number'
          ? clamp(rawDev.monitorVolume, 0, 1)
          : DEFAULT_DEVICE_PREFERENCES.monitorVolume,
      monitorMuted:
        typeof rawDev.monitorMuted === 'boolean'
          ? rawDev.monitorMuted
          : DEFAULT_DEVICE_PREFERENCES.monitorMuted,
      ecoMode:
        typeof rawDev.ecoMode === 'boolean'
          ? rawDev.ecoMode
          : DEFAULT_DEVICE_PREFERENCES.ecoMode,
      keepAwake:
        typeof rawDev.keepAwake === 'boolean'
          ? rawDev.keepAwake
          : DEFAULT_DEVICE_PREFERENCES.keepAwake,
    };
    return { params, devices };
  } catch {
    return {
      params: { ...DEFAULT_DSP_PARAMS },
      devices: { ...DEFAULT_DEVICE_PREFERENCES },
    };
  }
}

export function formatFrequency(hz: number): string {
  if (hz >= 1000) {
    const khz = hz / 1000;
    return `${Number.isInteger(khz) ? khz.toFixed(0) : khz.toFixed(1)} kHz`;
  }
  return `${Math.round(hz)} Hz`;
}

export function formatDb(db: number, showSign: boolean = false): string {
  if (db <= -90) return '-∞ dB';
  const rounded = db.toFixed(1);
  if (showSign && db > 0) return `+${rounded} dB`;
  return `${rounded} dB`;
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

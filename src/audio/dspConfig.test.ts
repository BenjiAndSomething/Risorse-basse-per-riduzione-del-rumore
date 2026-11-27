import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DSP_PARAMS,
  clampDspParams,
  computeExpanderGainReductionDb,
  dbToLinear,
  evaluateFilterChainDb,
  formatDuration,
  formatFrequency,
  isDspModified,
  linearToDb,
  parseStoredConfig,
  serializeStoredConfig,
  suggestCalibrationParams,
} from './dspConfig';

test('clampDspParams enforces safe bounds and notch frequency rules', () => {
  const clamped = clampDspParams({
    highPassHz: 5,
    lowPassHz: 99000,
    notchMode: '60hz',
    notchHz: 120,
    thresholdDb: -100,
    reductionDb: 100,
    releaseMs: 10,
    voicePreservation: 200,
  });

  assert.equal(clamped.highPassHz, 20);
  assert.equal(clamped.lowPassHz, 20000);
  assert.equal(clamped.notchMode, '60hz');
  assert.equal(clamped.notchHz, 60);
  assert.equal(clamped.thresholdDb, -65);
  assert.equal(clamped.reductionDb, 48);
  assert.equal(clamped.releaseMs, 50);
  assert.equal(clamped.voicePreservation, 100);
});

test('linearToDb and dbToLinear round-trip accurately', () => {
  assert.ok(Math.abs(linearToDb(1) - 0) < 1e-5);
  assert.ok(Math.abs(linearToDb(0.5) - -6.0206) < 1e-2);
  assert.ok(Math.abs(dbToLinear(-20) - 0.1) < 1e-5);
  assert.equal(dbToLinear(-96), 0);
});

test('expander leaves natural voice unaltered above threshold and reduces noise below', () => {
  const voiceAttenuation = computeExpanderGainReductionDb(-22, -42, 30, 90);
  assert.equal(voiceAttenuation, 0);

  const moderateNoiseAttenuation = computeExpanderGainReductionDb(-50, -42, 30, 90);
  assert.ok(moderateNoiseAttenuation > 5 && moderateNoiseAttenuation < 30);

  const deepNoiseAttenuation = computeExpanderGainReductionDb(-80, -42, 30, 90);
  assert.equal(deepNoiseAttenuation, 30);
});

test('biquad filter chain attenuates sub-bass and mains hum while preserving vocal range', () => {
  const params = clampDspParams({
    highPassHz: 100,
    lowPassHz: 12000,
    notchMode: '50hz',
  });

  const subBass = evaluateFilterChainDb(30, params, 48000);
  const hum50Hz = evaluateFilterChainDb(50, params, 48000);
  const speech1kHz = evaluateFilterChainDb(1000, params, 48000);
  const ultrasonic = evaluateFilterChainDb(19000, params, 48000);

  assert.ok(subBass < -18, `Expected strong HPF attenuation at 30Hz, got ${subBass}`);
  assert.ok(hum50Hz < -25, `Expected deep notch+HPF at 50Hz, got ${hum50Hz}`);
  assert.ok(Math.abs(speech1kHz) < 0.3, `Expected flat passband at 1kHz, got ${speech1kHz}`);
  assert.ok(ultrasonic < -8, `Expected LPF attenuation at 19kHz, got ${ultrasonic}`);

  const bypassed = evaluateFilterChainDb(30, { ...params, bypass: true }, 48000);
  assert.equal(bypassed, 0);
});

test('isDspModified detects changes and quick reset restores defaults', () => {
  assert.equal(isDspModified({ ...DEFAULT_DSP_PARAMS }), false);
  const modified = clampDspParams({ highPassHz: 160, notchMode: '50hz' });
  assert.equal(isDspModified(modified), true);

  const reset = clampDspParams(DEFAULT_DSP_PARAMS);
  assert.equal(isDspModified(reset), false);
});

test('suggestCalibrationParams places threshold cleanly above ambient noise floor', () => {
  const calibrated = suggestCalibrationParams(-50, { ...DEFAULT_DSP_PARAMS, bypass: true });
  assert.equal(calibrated.thresholdDb, -42.5);
  assert.equal(calibrated.bypass, false);
});

test('serializeStoredConfig and parseStoredConfig handle round-trip and malformed input', () => {
  const serialized = serializeStoredConfig(
    clampDspParams({ highPassHz: 120, reductionDb: 34 }),
    {
      defaultInputId: 'mic-1',
      defaultOutputId: 'spk-2',
      monitorVolume: 0.55,
      monitorMuted: false,
      ecoMode: true,
      keepAwake: false,
    }
  );
  const restored = parseStoredConfig(serialized);
  assert.equal(restored.params.highPassHz, 120);
  assert.equal(restored.params.reductionDb, 34);
  assert.equal(restored.devices.defaultInputId, 'mic-1');
  assert.equal(restored.devices.defaultOutputId, 'spk-2');
  assert.equal(restored.devices.ecoMode, true);

  const fallback = parseStoredConfig('{bad-json');
  assert.deepEqual(fallback.params, DEFAULT_DSP_PARAMS);
});

test('formatting helpers return clean unit strings', () => {
  assert.equal(formatFrequency(85), '85 Hz');
  assert.equal(formatFrequency(14000), '14 kHz');
  assert.equal(formatFrequency(10500), '10.5 kHz');
  assert.equal(formatDuration(65), '01:05');
});

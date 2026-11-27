import { DspParams, linearToDb } from './dspConfig';
import { VOXPURA_WORKLET_CODE } from './workletSource';

export interface AudioDeviceInfo {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'audiooutput';
}

export interface MeterSnapshot {
  rawRmsDb: number;
  rawPeakDb: number;
  cleanRmsDb: number;
  cleanPeakDb: number;
  gainReductionDb: number;
}

export interface EngineDiagnostics {
  sampleRate: number;
  baseLatencyMs: number;
  contextState: AudioContextState | 'uninitialized';
  sinkIdSupported: boolean;
  wakeLockActive: boolean;
}

export interface RecordedClip {
  id: string;
  url: string;
  blob: Blob;
  durationSec: number;
  createdAt: number;
  mimeType: string;
}

type MeterListener = (meters: MeterSnapshot) => void;
type CalibrationListener = (ambientRmsDb: number) => void;
type ErrorListener = (message: string) => void;

export class VoxPuraAudioEngine {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private sourceNode: AudioNode | null = null;
  private micStream: MediaStream | null = null;
  private demoStopper: (() => void) | null = null;
  private analyserNode: AnalyserNode | null = null;
  private monitorGain: GainNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private outputDest: MediaStreamAudioDestinationNode | null = null;
  private outputAudioEl: HTMLAudioElement | null = null;
  private workletUrl: string | null = null;

  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recordStartedAt = 0;

  private wakeLock: WakeLockSentinel | null = null;
  private currentSinkId = 'default';
  private activeSourceMode: 'none' | 'mic' | 'demo' = 'none';
  private spectrumBins = new Float32Array(128);

  private meterListener: MeterListener | null = null;
  private calibrationListener: CalibrationListener | null = null;
  private errorListener: ErrorListener | null = null;

  private keepAliveTimer: number | null = null;
  private testToneTimer: number | null = null;

  public onMeters(cb: MeterListener) {
    this.meterListener = cb;
  }

  public onCalibration(cb: CalibrationListener) {
    this.calibrationListener = cb;
  }

  public onError(cb: ErrorListener) {
    this.errorListener = cb;
  }

  public getSourceMode(): 'none' | 'mic' | 'demo' {
    return this.activeSourceMode;
  }

  public isSinkIdSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const el = document.createElement('audio') as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    return typeof el.setSinkId === 'function';
  }

  public getDiagnostics(): EngineDiagnostics {
    return {
      sampleRate: this.ctx?.sampleRate ?? 48000,
      baseLatencyMs: this.ctx ? Math.round((this.ctx.baseLatency ?? 0.01) * 10000) / 10 : 0,
      contextState: this.ctx?.state ?? 'uninitialized',
      sinkIdSupported: this.isSinkIdSupported(),
      wakeLockActive: this.wakeLock !== null && !this.wakeLock.released,
    };
  }

  public async enumerateDevices(): Promise<{
    inputs: AudioDeviceInfo[];
    outputs: AudioDeviceInfo[];
  }> {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return { inputs: [], outputs: [] };
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs: AudioDeviceInfo[] = [];
    const outputs: AudioDeviceInfo[] = [];

    let micIndex = 1;
    let spkIndex = 1;

    for (const d of devices) {
      if (d.kind === 'audioinput') {
        inputs.push({
          deviceId: d.deviceId,
          kind: 'audioinput',
          label: d.label || `Microfono ${micIndex++}`,
        });
      } else if (d.kind === 'audiooutput') {
        outputs.push({
          deviceId: d.deviceId,
          kind: 'audiooutput',
          label: d.label || `Uscita Audio ${spkIndex++}`,
        });
      }
    }
    return { inputs, outputs };
  }

  private async ensureContext(params: DspParams, monitorVol: number, monitorMuted: boolean) {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx({
        latencyHint: 'interactive',
      });

      const blob = new Blob([VOXPURA_WORKLET_CODE], { type: 'application/javascript' });
      this.workletUrl = URL.createObjectURL(blob);
      await this.ctx.audioWorklet.addModule(this.workletUrl);

      this.workletNode = new AudioWorkletNode(this.ctx, 'voxpura-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });

      this.workletNode.port.onmessage = (e) => {
        const msg = e.data;
        if (!msg) return;
        if (msg.type === 'meters' && this.meterListener) {
          this.meterListener({
            rawRmsDb: msg.rawRmsDb,
            rawPeakDb: msg.rawPeakDb,
            cleanRmsDb: msg.cleanRmsDb,
            cleanPeakDb: msg.cleanPeakDb,
            gainReductionDb: msg.gainReductionDb,
          });
        } else if (msg.type === 'calibration-result' && this.calibrationListener) {
          this.calibrationListener(msg.ambientRmsDb);
        }
      };

      this.analyserNode = this.ctx.createAnalyser();
      this.analyserNode.fftSize = 256;
      this.analyserNode.smoothingTimeConstant = 0.72;

      this.monitorGain = this.ctx.createGain();
      this.monitorGain.gain.value = monitorMuted ? 0 : monitorVol;

      this.recordDest = this.ctx.createMediaStreamDestination();
      this.outputDest = this.ctx.createMediaStreamDestination();

      // Wire processing graph: worklet -> analyser & recordDest & monitorGain -> outputDest
      this.workletNode.connect(this.analyserNode);
      this.workletNode.connect(this.recordDest);
      this.workletNode.connect(this.monitorGain);
      this.monitorGain.connect(this.outputDest);

      // Dedicated HTMLAudioElement allows clean setSinkId switching to user-chosen output
      this.outputAudioEl = document.createElement('audio');
      this.outputAudioEl.autoplay = true;
      this.outputAudioEl.srcObject = this.outputDest.stream;
      await this.applySinkId(this.currentSinkId);
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.updateParams(params);
    this.setMonitor(monitorVol, monitorMuted);
  }

  public async startMicrophone(
    inputDeviceId: string,
    params: DspParams,
    monitorVol: number,
    monitorMuted: boolean,
    echoCancellation: boolean = false
  ): Promise<void> {
    await this.stopSource();
    await this.ensureContext(params, monitorVol, monitorMuted);
    if (!this.ctx || !this.workletNode) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Acquisizione microfono non supportata in questo browser.');
    }

    const constraints: MediaStreamConstraints = {
      audio: {
        deviceId:
          inputDeviceId && inputDeviceId !== 'default'
            ? { exact: inputDeviceId }
            : undefined,
        echoCancellation,
        // Disable aggressive browser voice mangling so VoxPura preserves natural timbre
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
      video: false,
    };

    this.micStream = await navigator.mediaDevices.getUserMedia(constraints);
    this.sourceNode = this.ctx.createMediaStreamSource(this.micStream);
    this.sourceNode.connect(this.workletNode);
    this.activeSourceMode = 'mic';

    if (this.outputAudioEl) {
      await this.outputAudioEl.play().catch(() => {});
    }
    this.startBackgroundGuard();
  }

  /**
   * Generates a realistic synthetic voice-like cadence mixed with room noise + 50Hz hum
   * so users can preview filters or test without physical microphone hardware.
   */
  public async startDemoSignal(
    params: DspParams,
    monitorVol: number,
    monitorMuted: boolean
  ): Promise<void> {
    await this.stopSource();
    await this.ensureContext(params, monitorVol, monitorMuted);
    if (!this.ctx || !this.workletNode) return;

    const ctx = this.ctx;
    const mixGain = ctx.createGain();
    mixGain.gain.value = 1.0;

    // 1. Broadband pink-like fan/room noise
    const noiseLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < noiseLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.08) * 0.16;
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;
    const noiseLevel = ctx.createGain();
    noiseLevel.gain.value = 0.12;
    noiseSrc.connect(noiseLevel).connect(mixGain);

    // 2. Subtle 50 Hz mains hum
    const humOsc = ctx.createOscillator();
    humOsc.type = 'sine';
    humOsc.frequency.value = 50;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.025;
    humOsc.connect(humGain).connect(mixGain);

    // 3. Synthetic vocal formant pulse every ~2.2 seconds
    const voiceOsc = ctx.createOscillator();
    voiceOsc.type = 'sawtooth';
    voiceOsc.frequency.value = 145;
    const formantFilter = ctx.createBiquadFilter();
    formantFilter.type = 'bandpass';
    formantFilter.frequency.value = 680;
    formantFilter.Q.value = 2.2;
    const voiceGate = ctx.createGain();
    voiceGate.gain.value = 0.0;
    voiceOsc.connect(formantFilter).connect(voiceGate).connect(mixGain);

    noiseSrc.start();
    humOsc.start();
    voiceOsc.start();

    let step = 0;
    const schedulePhrase = () => {
      const now = ctx.currentTime;
      const speaking = step % 2 === 0;
      if (speaking) {
        voiceOsc.frequency.setValueAtTime(138, now);
        voiceOsc.frequency.linearRampToValueAtTime(162, now + 0.35);
        voiceOsc.frequency.linearRampToValueAtTime(132, now + 0.85);
        voiceGate.gain.setTargetAtTime(0.32, now, 0.025);
        voiceGate.gain.setTargetAtTime(0.0, now + 0.95, 0.04);
      } else {
        voiceGate.gain.setTargetAtTime(0.0, now, 0.03);
      }
      step++;
    };
    schedulePhrase();
    const phraseTimer = window.setInterval(schedulePhrase, 1400);

    mixGain.connect(this.workletNode);
    this.sourceNode = mixGain;
    this.activeSourceMode = 'demo';

    this.demoStopper = () => {
      window.clearInterval(phraseTimer);
      try {
        noiseSrc.stop();
        humOsc.stop();
        voiceOsc.stop();
      } catch {
        // ignore already stopped
      }
    };

    if (this.outputAudioEl) {
      await this.outputAudioEl.play().catch(() => {});
    }
    this.startBackgroundGuard();
  }

  public async stopSource(): Promise<void> {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
    if (this.demoStopper) {
      this.demoStopper();
      this.demoStopper = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // ignore
      }
      this.sourceNode = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    this.activeSourceMode = 'none';
    this.stopBackgroundGuard();
  }

  public updateParams(params: DspParams): void {
    this.workletNode?.port.postMessage({ type: 'params', params });
  }

  public setMeteringPaused(paused: boolean): void {
    this.workletNode?.port.postMessage({ type: 'metering-paused', paused });
  }

  public triggerNoiseCalibration(): void {
    this.workletNode?.port.postMessage({ type: 'calibrate' });
  }

  public setMonitor(volume: number, muted: boolean): void {
    if (!this.monitorGain || !this.ctx) return;
    const target = muted ? 0 : Math.min(1, Math.max(0, volume));
    this.monitorGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
  }

  public async setOutputDevice(deviceId: string): Promise<boolean> {
    this.currentSinkId = deviceId || 'default';
    return this.applySinkId(this.currentSinkId);
  }

  private async applySinkId(deviceId: string): Promise<boolean> {
    if (!this.outputAudioEl) return true;
    const el = this.outputAudioEl as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    if (typeof el.setSinkId !== 'function') {
      return false;
    }
    try {
      await el.setSinkId(deviceId === 'default' ? '' : deviceId);
      return true;
    } catch (err) {
      this.errorListener?.(
        `Impossibile instradare l'output selezionato: ${(err as Error).message}`
      );
      return false;
    }
  }

  /**
   * Plays a clean calibration chime directly to the selected candidate output device
   * so the user can test speakers/headphones BEFORE setting it as default.
   */
  public async testOutputDevice(
    candidateDeviceId: string,
    volume: number,
    onTestLevel?: (db: number) => void
  ): Promise<void> {
    if (this.testToneTimer) {
      window.clearInterval(this.testToneTimer);
      this.testToneTimer = null;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const testCtx = new AudioCtx();
    const dest = testCtx.createMediaStreamDestination();
    const gain = testCtx.createGain();
    gain.gain.value = Math.max(0.1, Math.min(1, volume));
    gain.connect(dest);

    const testEl = document.createElement('audio') as HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    };
    testEl.srcObject = dest.stream;
    if (typeof testEl.setSinkId === 'function' && candidateDeviceId) {
      await testEl
        .setSinkId(candidateDeviceId === 'default' ? '' : candidateDeviceId)
        .catch(() => {});
    }

    const osc1 = testCtx.createOscillator();
    const osc2 = testCtx.createOscillator();
    const env = testCtx.createGain();
    osc1.type = 'sine';
    osc2.type = 'triangle';

    const now = testCtx.currentTime;
    // Two-note studio reference chime (440 Hz -> 659.25 Hz)
    osc1.frequency.setValueAtTime(440, now);
    osc1.frequency.setValueAtTime(659.25, now + 0.28);
    osc2.frequency.setValueAtTime(880, now);
    osc2.frequency.setValueAtTime(1318.5, now + 0.28);

    env.gain.setValueAtTime(0.001, now);
    env.gain.exponentialRampToValueAtTime(0.28, now + 0.04);
    env.gain.exponentialRampToValueAtTime(0.18, now + 0.26);
    env.gain.exponentialRampToValueAtTime(0.26, now + 0.32);
    env.gain.exponentialRampToValueAtTime(0.0008, now + 0.95);

    const osc2Sub = testCtx.createGain();
    osc2Sub.gain.value = 0.22;
    osc1.connect(env);
    osc2.connect(osc2Sub).connect(env);
    env.connect(gain);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.0);
    osc2.stop(now + 1.0);

    await testEl.play().catch(() => {});

    const started = performance.now();
    this.testToneTimer = window.setInterval(() => {
      const elapsed = (performance.now() - started) / 1000;
      if (elapsed >= 1.05) {
        if (this.testToneTimer) window.clearInterval(this.testToneTimer);
        this.testToneTimer = null;
        onTestLevel?.(-96);
        testEl.pause();
        testEl.srcObject = null;
        testCtx.close().catch(() => {});
        return;
      }
      const simulatedDb = linearToDb(0.26 * Math.max(0.05, 1 - elapsed * 0.75) * Math.max(0.2, volume));
      onTestLevel?.(simulatedDb);
    }, 45);
  }

  public getSpectrumDb(): Float32Array | null {
    if (!this.analyserNode || this.activeSourceMode === 'none') return null;
    this.analyserNode.getFloatFrequencyData(this.spectrumBins);
    return this.spectrumBins;
  }

  public startRecording(): boolean {
    if (!this.recordDest || this.activeSourceMode === 'none') return false;
    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') return false;

    const preferredTypes = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/mp4',
    ];
    const mimeType =
      preferredTypes.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) ??
      '';

    this.recordedChunks = [];
    this.recordStartedAt = performance.now();
    this.mediaRecorder = new MediaRecorder(
      this.recordDest.stream,
      mimeType ? { mimeType, audioBitsPerSecond: 128000 } : undefined
    );

    this.mediaRecorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.recordedChunks.push(ev.data);
      }
    };
    this.mediaRecorder.start(250);
    return true;
  }

  public stopRecording(): Promise<RecordedClip | null> {
    return new Promise((resolve) => {
      if (!this.mediaRecorder || this.mediaRecorder.state === 'inactive') {
        resolve(null);
        return;
      }
      const recorder = this.mediaRecorder;
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(this.recordedChunks, { type: mimeType });
        const url = URL.createObjectURL(blob);
        const durationSec = Math.max(
          0.1,
          (performance.now() - this.recordStartedAt) / 1000
        );
        resolve({
          id: `rec-${Date.now()}`,
          url,
          blob,
          durationSec,
          createdAt: Date.now(),
          mimeType,
        });
      };
      recorder.stop();
    });
  }

  public async setWakeLockEnabled(enabled: boolean): Promise<boolean> {
    if (!enabled) {
      if (this.wakeLock) {
        await this.wakeLock.release().catch(() => {});
        this.wakeLock = null;
      }
      return false;
    }
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> };
      };
      if (nav.wakeLock && this.activeSourceMode !== 'none') {
        this.wakeLock = await nav.wakeLock.request('screen');
        return true;
      }
    } catch {
      // Ignore if tab is hidden or unsupported
    }
    return false;
  }

  private startBackgroundGuard() {
    if (this.keepAliveTimer) return;
    // Periodically verify AudioContext isn't auto-suspended when running in background
    this.keepAliveTimer = window.setInterval(() => {
      if (this.ctx && this.ctx.state === 'suspended' && this.activeSourceMode !== 'none') {
        this.ctx.resume().catch(() => {});
      }
    }, 3000);
  }

  private stopBackgroundGuard() {
    if (this.keepAliveTimer) {
      window.clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
    if (this.wakeLock) {
      this.wakeLock.release().catch(() => {});
      this.wakeLock = null;
    }
  }

  public dispose() {
    this.stopSource().catch(() => {});
    if (this.workletUrl) {
      URL.revokeObjectURL(this.workletUrl);
      this.workletUrl = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

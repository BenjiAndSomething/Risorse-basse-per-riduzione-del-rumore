/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioDeviceInfo,
  EngineDiagnostics,
  MeterSnapshot,
  RecordedClip,
  VoxPuraAudioEngine,
} from './audio/audioEngine';
import {
  DEFAULT_DEVICE_PREFERENCES,
  DEFAULT_DSP_PARAMS,
  DevicePreferences,
  DspParams,
  clampDspParams,
  isDspModified,
  parseStoredConfig,
  serializeStoredConfig,
  suggestCalibrationParams,
} from './audio/dspConfig';
import { TopBar } from './components/TopBar';
import { SignalMetersPanel } from './components/SignalMetersPanel';
import { FrequencyControlPanel } from './components/FrequencyControlPanel';
import { DeviceRoutingPanel } from './components/DeviceRoutingPanel';
import { RecorderBackgroundPanel } from './components/RecorderBackgroundPanel';

const STORAGE_KEY = 'voxpura-studio-config-v1';

const INITIAL_METERS: MeterSnapshot = {
  rawRmsDb: -96,
  rawPeakDb: -96,
  cleanRmsDb: -96,
  cleanPeakDb: -96,
  gainReductionDb: 0,
};

export default function App() {
  const engineRef = useRef<VoxPuraAudioEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new VoxPuraAudioEngine();
  }

  const initialStored = useMemo(
    () =>
      parseStoredConfig(
        typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null
      ),
    []
  );

  const [params, setParams] = useState<DspParams>(initialStored.params);
  const [savedPrefs, setSavedPrefs] = useState<DevicePreferences>(initialStored.devices);

  const [selectedInputId, setSelectedInputId] = useState<string>(
    initialStored.devices.defaultInputId
  );
  const [selectedOutputId, setSelectedOutputId] = useState<string>(
    initialStored.devices.defaultOutputId
  );
  const [echoCancellation, setEchoCancellation] = useState<boolean>(false);

  const [inputs, setInputs] = useState<AudioDeviceInfo[]>([]);
  const [outputs, setOutputs] = useState<AudioDeviceInfo[]>([]);

  const [sourceMode, setSourceMode] = useState<'none' | 'mic' | 'demo'>('none');
  const [meters, setMeters] = useState<MeterSnapshot>(INITIAL_METERS);
  const [testOutputDb, setTestOutputDb] = useState<number>(-96);
  const [isTestingOutput, setIsTestingOutput] = useState<boolean>(false);
  const [isCalibrating, setIsCalibrating] = useState<boolean>(false);
  const [defaultSavedNotice, setDefaultSavedNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [clips, setClips] = useState<RecordedClip[]>([]);

  const [diagnostics, setDiagnostics] = useState<EngineDiagnostics>(() =>
    engineRef.current!.getDiagnostics()
  );

  const isActive = sourceMode !== 'none';
  const modified = useMemo(() => isDspModified(params), [params]);

  // Persist params + saved device defaults
  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        serializeStoredConfig(params, savedPrefs)
      );
    } catch {
      // ignore storage quota failures
    }
  }, [params, savedPrefs]);

  // Enumerate hardware audio devices
  const refreshDevices = useCallback(async () => {
    try {
      const list = await engineRef.current!.enumerateDevices();
      setInputs(list.inputs);
      setOutputs(list.outputs);
    } catch {
      // ignore device enumeration issues in restricted contexts
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    const md = navigator.mediaDevices;
    if (md?.addEventListener) {
      md.addEventListener('devicechange', refreshDevices);
      return () => md.removeEventListener('devicechange', refreshDevices);
    }
  }, [refreshDevices]);

  // Wire engine listeners
  useEffect(() => {
    const engine = engineRef.current!;
    engine.onMeters((snapshot) => {
      setMeters(snapshot);
    });
    engine.onCalibration((ambientRmsDb) => {
      setParams((prev) => {
        const next = suggestCalibrationParams(ambientRmsDb, prev);
        engine.updateParams(next);
        return next;
      });
      setIsCalibrating(false);
    });
    engine.onError((msg) => {
      setErrorMsg(msg);
    });

    return () => {
      engine.dispose();
    };
  }, []);

  // Automatically pause UI metering IPC when tab goes to background or Eco Mode is on
  useEffect(() => {
    const engine = engineRef.current!;
    const syncBackgroundState = () => {
      const hidden = document.hidden;
      engine.setMeteringPaused(hidden || savedPrefs.ecoMode);
    };
    syncBackgroundState();
    document.addEventListener('visibilitychange', syncBackgroundState);
    return () => document.removeEventListener('visibilitychange', syncBackgroundState);
  }, [savedPrefs.ecoMode]);

  // Sync Wake Lock when active
  useEffect(() => {
    if (isActive) {
      engineRef.current!.setWakeLockEnabled(savedPrefs.keepAwake).then(() => {
        setDiagnostics(engineRef.current!.getDiagnostics());
      });
    }
  }, [isActive, savedPrefs.keepAwake]);

  // Recording elapsed timer
  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const updateDspParams = useCallback((patch: Partial<DspParams>) => {
    setParams((prev) => {
      const next = clampDspParams({ ...prev, ...patch });
      engineRef.current!.updateParams(next);
      return next;
    });
  }, []);

  const handleQuickReset = useCallback(() => {
    const reset = { ...DEFAULT_DSP_PARAMS };
    setParams(reset);
    engineRef.current!.updateParams(reset);
    setErrorMsg(null);
  }, []);

  const handleTogglePrimaryMic = useCallback(async () => {
    const engine = engineRef.current!;
    setErrorMsg(null);

    if (sourceMode !== 'none') {
      if (isRecording) {
        const clip = await engine.stopRecording();
        setIsRecording(false);
        setRecordingSeconds(0);
        if (clip) setClips((prev) => [clip, ...prev]);
      }
      await engine.stopSource();
      setSourceMode('none');
      setMeters(INITIAL_METERS);
      setDiagnostics(engine.getDiagnostics());
      return;
    }

    try {
      await engine.startMicrophone(
        selectedInputId,
        params,
        savedPrefs.monitorVolume,
        savedPrefs.monitorMuted,
        echoCancellation
      );
      await engine.setOutputDevice(selectedOutputId);
      setSourceMode('mic');
      setDiagnostics(engine.getDiagnostics());
      await refreshDevices();
    } catch (err) {
      setErrorMsg(
        `Accesso al microfono non riuscito: ${(err as Error).message}. Puoi usare «Avvia Test Voce + Rumore» per provare i filtri.`
      );
      setSourceMode('none');
    }
  }, [
    sourceMode,
    isRecording,
    selectedInputId,
    selectedOutputId,
    params,
    savedPrefs.monitorVolume,
    savedPrefs.monitorMuted,
    echoCancellation,
    refreshDevices,
  ]);

  const handleToggleDemoSignal = useCallback(async () => {
    const engine = engineRef.current!;
    setErrorMsg(null);

    if (sourceMode === 'demo') {
      if (isRecording) {
        const clip = await engine.stopRecording();
        setIsRecording(false);
        setRecordingSeconds(0);
        if (clip) setClips((prev) => [clip, ...prev]);
      }
      await engine.stopSource();
      setSourceMode('none');
      setMeters(INITIAL_METERS);
      setDiagnostics(engine.getDiagnostics());
      return;
    }

    await engine.startDemoSignal(
      params,
      savedPrefs.monitorVolume,
      savedPrefs.monitorMuted
    );
    await engine.setOutputDevice(selectedOutputId);
    setSourceMode('demo');
    setDiagnostics(engine.getDiagnostics());
  }, [
    sourceMode,
    isRecording,
    params,
    savedPrefs.monitorVolume,
    savedPrefs.monitorMuted,
    selectedOutputId,
  ]);

  const handleSelectInput = useCallback(
    async (deviceId: string) => {
      setSelectedInputId(deviceId);
      if (sourceMode === 'mic') {
        try {
          await engineRef.current!.startMicrophone(
            deviceId,
            params,
            savedPrefs.monitorVolume,
            savedPrefs.monitorMuted,
            echoCancellation
          );
          setDiagnostics(engineRef.current!.getDiagnostics());
        } catch (err) {
          setErrorMsg(`Errore cambio microfono: ${(err as Error).message}`);
        }
      }
    },
    [
      sourceMode,
      params,
      savedPrefs.monitorVolume,
      savedPrefs.monitorMuted,
      echoCancellation,
    ]
  );

  const handleSelectOutput = useCallback(async (deviceId: string) => {
    setSelectedOutputId(deviceId);
    setDefaultSavedNotice(null);
    await engineRef.current!.setOutputDevice(deviceId);
  }, []);

  const handleTestOutput = useCallback(async () => {
    setErrorMsg(null);
    setIsTestingOutput(true);
    try {
      await engineRef.current!.testOutputDevice(
        selectedOutputId,
        savedPrefs.monitorVolume,
        (db) => {
          setTestOutputDb(db);
          if (db <= -90) {
            setIsTestingOutput(false);
          }
        }
      );
    } catch (err) {
      setIsTestingOutput(false);
      setErrorMsg(`Impossibile riprodurre il test output: ${(err as Error).message}`);
    }
  }, [selectedOutputId, savedPrefs.monitorVolume]);

  const handleSetAsDefault = useCallback(() => {
    setSavedPrefs((prev) => ({
      ...prev,
      defaultInputId: selectedInputId,
      defaultOutputId: selectedOutputId,
    }));
    setDefaultSavedNotice('Predefinito salvato');
    window.setTimeout(() => setDefaultSavedNotice(null), 3000);
  }, [selectedInputId, selectedOutputId]);

  const handleChangeMonitorVolume = useCallback((vol: number) => {
    setSavedPrefs((prev) => {
      const next = { ...prev, monitorVolume: vol };
      engineRef.current!.setMonitor(vol, next.monitorMuted);
      return next;
    });
  }, []);

  const handleToggleMonitorMute = useCallback(() => {
    setSavedPrefs((prev) => {
      const nextMuted = !prev.monitorMuted;
      engineRef.current!.setMonitor(prev.monitorVolume, nextMuted);
      return { ...prev, monitorMuted: nextMuted };
    });
  }, []);

  const handleToggleEchoCancellation = useCallback(async () => {
    const nextEco = !echoCancellation;
    setEchoCancellation(nextEco);
    if (sourceMode === 'mic') {
      await engineRef.current!
        .startMicrophone(
          selectedInputId,
          params,
          savedPrefs.monitorVolume,
          savedPrefs.monitorMuted,
          nextEco
        )
        .catch(() => {});
    }
  }, [
    echoCancellation,
    sourceMode,
    selectedInputId,
    params,
    savedPrefs.monitorVolume,
    savedPrefs.monitorMuted,
  ]);

  const handleCalibrateNoise = useCallback(() => {
    if (!isActive) return;
    setIsCalibrating(true);
    engineRef.current!.triggerNoiseCalibration();
  }, [isActive]);

  const handleStartRecording = useCallback(() => {
    const ok = engineRef.current!.startRecording();
    if (ok) {
      setRecordingSeconds(0);
      setIsRecording(true);
    }
  }, []);

  const handleStopRecording = useCallback(async () => {
    const clip = await engineRef.current!.stopRecording();
    setIsRecording(false);
    setRecordingSeconds(0);
    if (clip) {
      setClips((prev) => [clip, ...prev]);
    }
  }, []);

  const handleDeleteClip = useCallback((id: string) => {
    setClips((prev) => {
      const found = prev.find((c) => c.id === id);
      if (found) URL.revokeObjectURL(found.url);
      return prev.filter((c) => c.id !== id);
    });
  }, []);

  const handleToggleEcoMode = useCallback(() => {
    setSavedPrefs((prev) => ({ ...prev, ecoMode: !prev.ecoMode }));
  }, []);

  const handleToggleKeepAwake = useCallback(() => {
    setSavedPrefs((prev) => ({ ...prev, keepAwake: !prev.keepAwake }));
  }, []);

  const getSpectrumDb = useCallback(() => {
    return engineRef.current!.getSpectrumDb();
  }, []);

  return (
    <div id="top" className="min-h-screen bg-[#0B0E14] text-slate-100">
      <TopBar
        isActive={isActive}
        sourceMode={sourceMode}
        onTogglePrimaryMic={handleTogglePrimaryMic}
      />

      <main className="mx-auto max-w-[1360px] px-6 py-8 space-y-6">
        {/* Focused Intro Header + Live State Strip */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl text-balance">
              Console di Pulizia Vocale in Tempo Reale
            </h1>
            <p className="mt-1.5 text-sm text-slate-400 max-w-2xl">
              Riduce il rumore ambientale sul thread AudioWorklet preservando timbro e dinamica naturale della tua voce, con consumo minimo in background.
            </p>
          </div>

          <div
            data-testid="engine-status-summary"
            className="text-xs font-mono tabular-nums text-slate-400 flex flex-wrap items-center gap-2.5"
          >
            <span
              className={
                isActive
                  ? 'font-semibold text-emerald-400'
                  : 'font-semibold text-slate-300'
              }
            >
              {sourceMode === 'mic'
                ? '● Microfono Attivo'
                : sourceMode === 'demo'
                  ? '● Segnale Test Attivo'
                  : '○ In Attesa'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{params.bypass ? 'Bypass Originale' : 'Filtro DSP Attivo'}</span>
            <span aria-hidden="true">·</span>
            <span>{savedPrefs.ecoMode ? 'Modalità Eco' : ' Grafico Attivo'}</span>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 flex items-center justify-between gap-4"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-semibold text-rose-300 hover:text-white underline cursor-pointer shrink-0"
            >
              Chiudi
            </button>
          </div>
        )}

        <SignalMetersPanel
          meters={meters}
          testOutputDb={testOutputDb}
          isActive={isActive}
          bypass={params.bypass}
          onToggleBypass={() => updateDspParams({ bypass: !params.bypass })}
          inputGainDb={params.inputGainDb}
          outputGainDb={params.outputGainDb}
          onChangeInputGain={(val) => updateDspParams({ inputGainDb: val })}
          onChangeOutputGain={(val) => updateDspParams({ outputGainDb: val })}
          onToggleDemoSignal={handleToggleDemoSignal}
        />

        <FrequencyControlPanel
          params={params}
          isModified={modified}
          isActive={isActive}
          isCalibrating={isCalibrating}
          ecoMode={savedPrefs.ecoMode}
          sampleRate={diagnostics.sampleRate}
          getSpectrumDb={getSpectrumDb}
          onChangeParams={updateDspParams}
          onApplyPreset={(presetParams) =>
            updateDspParams({ ...presetParams, bypass: false })
          }
          onCalibrateNoise={handleCalibrateNoise}
          onQuickReset={handleQuickReset}
        />

        <DeviceRoutingPanel
          inputs={inputs}
          outputs={outputs}
          selectedInputId={selectedInputId}
          selectedOutputId={selectedOutputId}
          savedDefaultInputId={savedPrefs.defaultInputId}
          savedDefaultOutputId={savedPrefs.defaultOutputId}
          monitorVolume={savedPrefs.monitorVolume}
          monitorMuted={savedPrefs.monitorMuted}
          echoCancellation={echoCancellation}
          sinkIdSupported={diagnostics.sinkIdSupported}
          isTestingOutput={isTestingOutput}
          sourceMode={sourceMode}
          defaultSavedNotice={defaultSavedNotice}
          onSelectInput={handleSelectInput}
          onSelectOutput={handleSelectOutput}
          onRefreshDevices={refreshDevices}
          onChangeMonitorVolume={handleChangeMonitorVolume}
          onToggleMonitorMute={handleToggleMonitorMute}
          onToggleEchoCancellation={handleToggleEchoCancellation}
          onTestOutput={handleTestOutput}
          onSetAsDefault={handleSetAsDefault}
          onToggleDemoSignal={handleToggleDemoSignal}
        />

        <RecorderBackgroundPanel
          isActive={isActive}
          isRecording={isRecording}
          recordingSeconds={recordingSeconds}
          clips={clips}
          selectedOutputId={selectedOutputId}
          ecoMode={savedPrefs.ecoMode}
          keepAwake={savedPrefs.keepAwake}
          diagnostics={diagnostics}
          onStartRecording={handleStartRecording}
          onStopRecording={handleStopRecording}
          onDeleteClip={handleDeleteClip}
          onToggleEcoMode={handleToggleEcoMode}
          onToggleKeepAwake={handleToggleKeepAwake}
        />
      </main>
    </div>
  );
}

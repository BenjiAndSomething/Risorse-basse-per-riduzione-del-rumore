import React from 'react';
import {
  Check,
  Headphones,
  Mic,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { AudioDeviceInfo } from '../audio/audioEngine';

interface DeviceRoutingPanelProps {
  inputs: AudioDeviceInfo[];
  outputs: AudioDeviceInfo[];
  selectedInputId: string;
  selectedOutputId: string;
  savedDefaultInputId: string;
  savedDefaultOutputId: string;
  monitorVolume: number;
  monitorMuted: boolean;
  echoCancellation: boolean;
  sinkIdSupported: boolean;
  isTestingOutput: boolean;
  sourceMode: 'none' | 'mic' | 'demo';
  defaultSavedNotice: string | null;
  onSelectInput: (deviceId: string) => void;
  onSelectOutput: (deviceId: string) => void;
  onRefreshDevices: () => void;
  onChangeMonitorVolume: (vol: number) => void;
  onToggleMonitorMute: () => void;
  onToggleEchoCancellation: () => void;
  onTestOutput: () => void;
  onSetAsDefault: () => void;
  onToggleDemoSignal: () => void;
}

export const DeviceRoutingPanel: React.FC<DeviceRoutingPanelProps> = ({
  inputs,
  outputs,
  selectedInputId,
  selectedOutputId,
  savedDefaultInputId,
  savedDefaultOutputId,
  monitorVolume,
  monitorMuted,
  echoCancellation,
  sinkIdSupported,
  isTestingOutput,
  sourceMode,
  defaultSavedNotice,
  onSelectInput,
  onSelectOutput,
  onRefreshDevices,
  onChangeMonitorVolume,
  onToggleMonitorMute,
  onToggleEchoCancellation,
  onTestOutput,
  onSetAsDefault,
  onToggleDemoSignal,
}) => {
  const isCurrentDefault =
    selectedInputId === savedDefaultInputId &&
    selectedOutputId === savedDefaultOutputId;

  return (
    <section
      id="dispositivi"
      aria-labelledby="dispositivi-heading"
      className="rounded-xl border border-slate-800 bg-[#131822] p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-800">
        <div>
          <h2
            id="dispositivi-heading"
            className="text-base font-semibold text-slate-100"
          >
            Selezione Input, Test Output e Predefiniti
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Scegli il microfono in ingresso e verifica le cuffie o altoparlanti prima di impostarli come predefiniti
          </p>
        </div>

        <button
          type="button"
          onClick={onRefreshDevices}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Aggiorna Dispositivi</span>
        </button>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-8 lg:grid-cols-2">
        {/* Input Device Column */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <label
              htmlFor="input-device-select"
              className="inline-flex items-center gap-2 text-sm font-semibold text-slate-100"
            >
              <Mic className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>Dispositivo di Ingresso (Microfono)</span>
            </label>
            {selectedInputId === savedDefaultInputId && (
              <span className="text-xs text-cyan-400 font-medium">
                Predefinito salvato
              </span>
            )}
          </div>

          <select
            id="input-device-select"
            value={selectedInputId}
            onChange={(e) => onSelectInput(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-[#0B0E14] px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
          >
            <option value="default">Microfono predefinito di sistema</option>
            {inputs.map((dev) => (
              <option key={dev.deviceId} value={dev.deviceId}>
                {dev.label}
              </option>
            ))}
          </select>

          <div className="flex items-start gap-2.5 pt-1">
            <input
              id="echo-cancel-checkbox"
              type="checkbox"
              checked={echoCancellation}
              onChange={onToggleEchoCancellation}
              className="mt-0.5 h-4 w-4 rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
            />
            <label htmlFor="echo-cancel-checkbox" className="text-xs text-slate-300 leading-relaxed">
              Cancellazione eco hardware del browser (lascia disattivato se usi le cuffie per mantenere il timbro vocale puro al 100%).
            </label>
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-400">
              Vuoi provare i filtri subito senza parlare nel microfono?
            </span>
            <button
              type="button"
              onClick={onToggleDemoSignal}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
                sourceMode === 'demo'
                  ? 'border-amber-500 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                  : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/60 hover:text-cyan-300'
              }`}
            >
              <Waves className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {sourceMode === 'demo'
                  ? 'Ferma Test Voce + Rumore'
                  : 'Avvia Test Voce + Rumore'}
              </span>
            </button>
          </div>
        </div>

        {/* Output Device Column */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <label
              htmlFor="output-device-select"
              className="inline-flex items-center gap-2 text-sm font-semibold text-slate-100"
            >
              <Headphones className="h-4 w-4 text-cyan-400" aria-hidden="true" />
              <span>Dispositivo di Uscita (Output)</span>
            </label>
            {selectedOutputId === savedDefaultOutputId && (
              <span className="text-xs text-cyan-400 font-medium">
                Predefinito salvato
              </span>
            )}
          </div>

          <select
            id="output-device-select"
            value={selectedOutputId}
            onChange={(e) => onSelectOutput(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-[#0B0E14] px-3 py-2.5 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
          >
            <option value="default">Uscita audio predefinita di sistema</option>
            {outputs.map((dev) => (
              <option key={dev.deviceId} value={dev.deviceId}>
                {dev.label}
              </option>
            ))}
          </select>

          {!sinkIdSupported && (
            <p className="text-xs text-amber-400">
              Questo browser gestisce la selezione dell&apos;uscita dalle impostazioni audio del sistema operativo.
            </p>
          )}

          {/* Monitor Volume & Mute */}
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={onToggleMonitorMute}
              aria-pressed={!monitorMuted}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                monitorMuted
                  ? 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  : 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
              }`}
            >
              {monitorMuted ? (
                <>
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ascolto Live: Spento</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ascolto Live: Attivo</span>
                </>
              )}
            </button>

            <div className="flex-1 min-w-[160px]">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
                <label htmlFor="monitor-vol-slider">Volume Ascolto / Test</label>
                <span className="font-mono tabular-nums text-slate-200">
                  {Math.round(monitorVolume * 100)}%
                </span>
              </div>
              <input
                id="monitor-vol-slider"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={monitorVolume}
                onChange={(e) => onChangeMonitorVolume(Number(e.target.value))}
                className="studio-slider w-full"
              />
            </div>
          </div>

          {/* Test Output before setting default */}
          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onTestOutput}
                disabled={isTestingOutput}
                data-testid="test-output-btn"
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:border-cyan-500/60 hover:text-cyan-300 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
              >
                <Play className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                <span>{isTestingOutput ? 'Test in corso…' : 'Testa Output'}</span>
              </button>

              <button
                type="button"
                onClick={onSetAsDefault}
                data-testid="set-default-btn"
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
                  isCurrentDefault
                    ? 'border border-cyan-500/40 bg-cyan-500/10 text-cyan-300'
                    : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                }`}
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isCurrentDefault
                    ? 'Predefiniti Attivi'
                    : 'Imposta come Predefinito'}
                </span>
              </button>
            </div>

            {defaultSavedNotice && (
              <span
                role="status"
                className="text-xs font-medium text-emerald-400"
              >
                {defaultSavedNotice}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

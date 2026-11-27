import React, { useEffect, useRef } from 'react';
import { Circle, Download, Leaf, Lock, Square, Trash2 } from 'lucide-react';
import { EngineDiagnostics, RecordedClip } from '../audio/audioEngine';
import { formatDuration } from '../audio/dspConfig';

interface RecorderBackgroundPanelProps {
  isActive: boolean;
  isRecording: boolean;
  recordingSeconds: number;
  clips: RecordedClip[];
  selectedOutputId: string;
  ecoMode: boolean;
  keepAwake: boolean;
  diagnostics: EngineDiagnostics;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onDeleteClip: (id: string) => void;
  onToggleEcoMode: () => void;
  onToggleKeepAwake: () => void;
}

const ClipPlayer: React.FC<{ clip: RecordedClip; outputId: string }> = ({
  clip,
  outputId,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const el = audioRef.current as (HTMLAudioElement & {
      setSinkId?: (id: string) => Promise<void>;
    }) | null;
    if (el && typeof el.setSinkId === 'function') {
      el.setSinkId(outputId === 'default' ? '' : outputId).catch(() => {});
    }
  }, [outputId]);

  return (
    <audio
      ref={audioRef}
      controls
      src={clip.url}
      className="h-9 w-full sm:w-64 min-w-0"
      aria-label={`Riproduci registrazione di ${formatDuration(clip.durationSec)}`}
    />
  );
};

export const RecorderBackgroundPanel: React.FC<RecorderBackgroundPanelProps> = ({
  isActive,
  isRecording,
  recordingSeconds,
  clips,
  selectedOutputId,
  ecoMode,
  keepAwake,
  diagnostics,
  onStartRecording,
  onStopRecording,
  onDeleteClip,
  onToggleEcoMode,
  onToggleKeepAwake,
}) => {
  return (
    <section
      id="registrazione"
      aria-labelledby="registrazione-heading"
      className="grid grid-cols-1 gap-6 lg:grid-cols-2"
    >
      {/* Real-time Recording */}
      <div className="rounded-xl border border-slate-800 bg-[#131822] p-6 flex flex-col justify-between">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-800">
            <div>
              <h2
                id="registrazione-heading"
                className="text-base font-semibold text-slate-100"
              >
                Registrazione Voce Pulita
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Registra in tempo reale il flusso già filtrato e pronto per l&apos;ascolto o il download
              </p>
            </div>

            <div className="flex items-center gap-3">
              {isRecording && (
                <span
                  data-testid="recording-timer"
                  className="font-mono text-sm font-semibold tabular-nums text-rose-400"
                >
                  {formatDuration(recordingSeconds)}
                </span>
              )}

              {isRecording ? (
                <button
                  type="button"
                  onClick={onStopRecording}
                  className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Ferma Registrazione</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStartRecording}
                  disabled={!isActive}
                  data-testid="start-recording-btn"
                  className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Circle className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Registra Ora</span>
                </button>
              )}
            </div>
          </div>

          <div className="mt-4">
            {clips.length === 0 ? (
              <p className="text-xs text-slate-400 py-4">
                {isActive
                  ? 'Premi «Registra Ora» per acquisire una traccia vocale pulita e ascoltarla sull’output selezionato.'
                  : 'Attiva il microfono (o il segnale test) per iniziare una registrazione pulita.'}
              </p>
            ) : (
              <ul className="divide-y divide-slate-800" data-testid="recorded-clips-list">
                {clips.map((clip, idx) => (
                  <li
                    key={clip.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-200">
                        Traccia #{clips.length - idx}
                      </p>
                      <p className="font-mono text-[11px] tabular-nums text-slate-400">
                        Durata: {formatDuration(clip.durationSec)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <ClipPlayer clip={clip} outputId={selectedOutputId} />
                      <a
                        href={clip.url}
                        download={`voxpura-voce-pulita-${clips.length - idx}.webm`}
                        aria-label={`Scarica traccia ${clips.length - idx}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Scarica</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => onDeleteClip(clip.id)}
                        aria-label={`Elimina traccia ${clips.length - idx}`}
                        className="inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-400 hover:border-rose-500/50 hover:text-rose-400 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Continuous Background & Low-Resource Mode */}
      <div className="rounded-xl border border-slate-800 bg-[#131822] p-6 flex flex-col justify-between">
        <div>
          <div className="pb-4 border-b border-slate-800">
            <h2 className="text-base font-semibold text-slate-100">
              Esecuzione in Background e Risparmio Risorse
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Elaborazione su thread AudioWorklet dedicato: continua anche ridotta a icona con carico CPU minimo
            </p>
          </div>

          <div className="mt-4 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-200">
                  <Leaf className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span>Modalità Eco (Zero Grafica)</span>
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Sospende lo spettro in tempo reale lasciando attivo solo il filtraggio audio. Si attiva automaticamente quando cambi scheda.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={ecoMode}
                aria-label="Attiva modalità eco basso consumo"
                onClick={onToggleEcoMode}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                  ecoMode
                    ? 'border-emerald-500 bg-emerald-500'
                    : 'border-slate-700 bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                    ecoMode ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-start justify-between gap-4 pt-3 border-t border-slate-800/80">
              <div>
                <p className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-200">
                  <Lock className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                  <span>Continuità Background (Wake Lock)</span>
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Impedisce la sospensione automatica dell&apos;audio durante sessioni prolungate.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={keepAwake}
                aria-label="Mantieni attivo in background"
                onClick={onToggleKeepAwake}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors ${
                  keepAwake
                    ? 'border-cyan-500 bg-cyan-500'
                    : 'border-slate-700 bg-slate-800'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                    keepAwake ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Real Audio Diagnostics */}
        <div className="mt-5 pt-4 border-t border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-400">
          <span>
            Frequenza: <strong className="text-slate-200">{diagnostics.sampleRate} Hz</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Latenza base:{' '}
            <strong className="text-slate-200">
              {diagnostics.baseLatencyMs > 0 ? `${diagnostics.baseLatencyMs} ms` : 'Standby'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Thread Audio:{' '}
            <strong
              className={
                diagnostics.contextState === 'running'
                  ? 'text-emerald-400'
                  : 'text-slate-300'
              }
            >
              {diagnostics.contextState === 'running' ? 'In esecuzione' : 'Pronto'}
            </strong>
          </span>
          {typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Runtime: <strong className="text-cyan-400">Desktop Tauri (Tray attiva)</strong>
              </span>
            </>
          )}
        </div>
      </div>
    </section>
  );
};

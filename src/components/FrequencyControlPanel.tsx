import React, { useEffect, useRef } from 'react';
import { RotateCcw, Wand2 } from 'lucide-react';
import {
  DSP_PRESETS,
  DspParams,
  NotchMode,
  evaluateFilterChainDb,
  formatFrequency,
} from '../audio/dspConfig';

interface FrequencyControlPanelProps {
  params: DspParams;
  isModified: boolean;
  isActive: boolean;
  isCalibrating: boolean;
  ecoMode: boolean;
  sampleRate: number;
  getSpectrumDb: () => Float32Array | null;
  onChangeParams: (patch: Partial<DspParams>) => void;
  onApplyPreset: (presetParams: Partial<DspParams>) => void;
  onCalibrateNoise: () => void;
  onQuickReset: () => void;
}

const LOG_MIN = Math.log10(20);
const LOG_MAX = Math.log10(20000);

function freqToX(freq: number, width: number): number {
  const t = (Math.log10(Math.max(20, Math.min(20000, freq))) - LOG_MIN) / (LOG_MAX - LOG_MIN);
  return t * width;
}

export const FrequencyControlPanel: React.FC<FrequencyControlPanelProps> = ({
  params,
  isModified,
  isActive,
  isCalibrating,
  ecoMode,
  sampleRate,
  getSpectrumDb,
  onChangeParams,
  onApplyPreset,
  onCalibrateNoise,
  onQuickReset,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastDraw = 0;

    const drawFrame = (timestamp: number) => {
      const hidden = document.hidden;
      const frameBudgetMs = ecoMode ? 250 : 33; // 4fps in eco mode, 30fps normal; 0fps when hidden

      if (!hidden && timestamp - lastDraw >= frameBudgetMs) {
        lastDraw = timestamp;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (w > 0 && h > 0) {
          if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          // Background
          ctx.fillStyle = '#0B0E14';
          ctx.fillRect(0, 0, w, h);

          // Grid frequencies (thin out labels on narrow viewports to prevent overlap)
          const gridFreqs =
            w < 480
              ? [50, 100, 500, 1000, 5000, 10000]
              : [30, 50, 100, 250, 500, 1000, 2500, 5000, 10000, 16000];
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
          ctx.lineWidth = 1;
          ctx.font = '10px "JetBrains Mono", monospace';
          ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';

          for (const gf of gridFreqs) {
            const x = Math.round(freqToX(gf, w)) + 0.5;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h - 18);
            ctx.stroke();

            const label = gf >= 1000 ? `${gf / 1000}k` : `${gf}`;
            ctx.fillText(label, Math.min(w - 24, x + 3), h - 5);
          }

          // 0 dB and -12 dB horizontal reference lines
          const dbToY = (db: number) => {
            const clamped = Math.max(-30, Math.min(6, db));
            return ((6 - clamped) / 36) * (h - 22);
          };

          for (const refDb of [0, -12, -24]) {
            const y = Math.round(dbToY(refDb)) + 0.5;
            ctx.strokeStyle =
              refDb === 0 ? 'rgba(148, 163, 184, 0.25)' : 'rgba(148, 163, 184, 0.1)';
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
            ctx.fillText(`${refDb} dB`, 6, y - 3);
          }

          // Live FFT spectrum (skipped in Eco Mode to save CPU)
          if (isActive && !ecoMode) {
            const bins = getSpectrumDb();
            if (bins) {
              const nyquist = sampleRate / 2;
              ctx.beginPath();
              ctx.moveTo(0, h - 18);
              for (let i = 1; i < bins.length; i++) {
                const binFreq = (i / bins.length) * nyquist;
                if (binFreq < 20 || binFreq > 20000) continue;
                const x = freqToX(binFreq, w);
                const dbNorm = Math.max(0, Math.min(1, (bins[i] + 100) / 80));
                const y = (h - 18) * (1 - dbNorm);
                ctx.lineTo(x, y);
              }
              ctx.lineTo(w, h - 18);
              ctx.closePath();
              ctx.fillStyle = 'rgba(6, 182, 212, 0.14)';
              ctx.fill();
            }
          }

          // Exact biquad filter response curve
          ctx.beginPath();
          const steps = 140;
          for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            const freq = Math.pow(10, LOG_MIN + t * (LOG_MAX - LOG_MIN));
            const magDb = evaluateFilterChainDb(freq, params, sampleRate);
            const x = t * w;
            const y = dbToY(magDb);
            if (s === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = params.bypass ? '#F59E0B' : '#06B6D4';
          ctx.lineWidth = 2;
          ctx.stroke();

          // Cutoff vertical markers
          const drawMarker = (hz: number, color: string) => {
            const x = freqToX(hz, w);
            ctx.strokeStyle = color;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h - 18);
            ctx.stroke();
            ctx.setLineDash([]);
          };

          if (!params.bypass) {
            drawMarker(params.highPassHz, 'rgba(245, 158, 11, 0.65)');
            drawMarker(params.lowPassHz, 'rgba(6, 182, 212, 0.65)');
            if (params.notchMode !== 'off') {
              const nf =
                params.notchMode === '50hz'
                  ? 50
                  : params.notchMode === '60hz'
                    ? 60
                    : params.notchHz;
              drawMarker(nf, 'rgba(244, 63, 94, 0.75)');
            }
          }
        }
      }

      if (isActive && !ecoMode) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    // Always draw at least once immediately when params change
    drawFrame(performance.now() + 1000);

    if (isActive && !ecoMode) {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [params, isActive, ecoMode, sampleRate, getSpectrumDb]);

  const notchOptions: { value: NotchMode; label: string }[] = [
    { value: 'off', label: 'Spento' },
    { value: '50hz', label: '50 Hz (EU)' },
    { value: '60hz', label: '60 Hz (US)' },
    { value: 'custom', label: 'Personalizzata' },
  ];

  return (
    <section
      id="frequenze"
      aria-labelledby="frequenze-heading"
      className="rounded-xl border border-slate-800 bg-[#131822] p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-800">
        <div>
          <h2
            id="frequenze-heading"
            className="text-base font-semibold text-slate-100"
          >
            Controllo Frequenze e Riduzione Rumore
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Modella la banda vocale e regola la soglia di soppressione senza comprimere il timbro naturale
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onCalibrateNoise}
            disabled={!isActive || isCalibrating}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-500/60 hover:text-cyan-300 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
          >
            <Wand2 className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
            <span>
              {isCalibrating ? 'Analisi rumore in corso…' : 'Calibra Rumore (1.5s)'}
            </span>
          </button>

          <button
            type="button"
            onClick={onQuickReset}
            data-testid="quick-reset-btn"
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
              isModified
                ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Ripristina Parametri</span>
          </button>
        </div>
      </div>

      {/* Presets bar */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-slate-400 mr-2">Profili rapidi:</span>
        {DSP_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => onApplyPreset(preset.params)}
            title={preset.description}
            className="rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-cyan-500/50 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Frequency response & live spectrum canvas */}
      <div className="mt-5 overflow-hidden rounded-lg border border-slate-800 bg-[#0B0E14]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-800/80 text-[11px] text-slate-400">
          <span className="whitespace-nowrap">Curva di Risposta Filtri (20 Hz – 20 kHz)</span>
          <span className="font-mono tabular-nums whitespace-nowrap">
            Banda attiva: {formatFrequency(params.highPassHz)} – {formatFrequency(params.lowPassHz)}
            {ecoMode ? ' · Grafico Eco' : ''}
          </span>
        </div>
        <canvas
          ref={canvasRef}
          data-testid="frequency-canvas"
          aria-label="Grafico della risposta in frequenza dei filtri"
          className="block h-44 w-full"
        />
      </div>

      {/* Parameter sliders in clean 2-column grid */}
      <div className="mt-6 grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
        {/* High-Pass Filter */}
        <div>
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <label htmlFor="hpf-slider" className="text-sm font-medium text-slate-200">
              Filtro Passa-Alto (Taglio Bassi / Urto)
            </label>
            <span
              data-testid="hpf-value"
              className="font-mono text-sm font-semibold tabular-nums text-cyan-400 whitespace-nowrap shrink-0"
            >
              {formatFrequency(params.highPassHz)}
            </span>
          </div>
          <input
            id="hpf-slider"
            type="range"
            min={20}
            max={350}
            step={5}
            value={params.highPassHz}
            onChange={(e) => onChangeParams({ highPassHz: Number(e.target.value) })}
            className="studio-slider w-full"
          />
          <p className="mt-1 text-xs text-slate-400">
            Rimuove vibrazioni della scrivania, condizionatori e rimbombo sotto la voce.
          </p>
        </div>

        {/* Low-Pass Filter */}
        <div>
          <div className="flex items-center justify-between gap-3 mb-1.5">
            <label htmlFor="lpf-slider" className="text-sm font-medium text-slate-200">
              Filtro Passa-Basso (Taglio Fruscio Acuto)
            </label>
            <span
              data-testid="lpf-value"
              className="font-mono text-sm font-semibold tabular-nums text-cyan-400 whitespace-nowrap shrink-0"
            >
              {formatFrequency(params.lowPassHz)}
            </span>
          </div>
          <input
            id="lpf-slider"
            type="range"
            min={4000}
            max={20000}
            step={250}
            value={params.lowPassHz}
            onChange={(e) => onChangeParams({ lowPassHz: Number(e.target.value) })}
            className="studio-slider w-full"
          />
          <p className="mt-1 text-xs text-slate-400">
            Attenua sibili elettronici e fruscio di ventole ad alta frequenza.
          </p>
        </div>

        {/* Noise Threshold */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="threshold-slider" className="text-sm font-medium text-slate-200">
              Soglia Intervento Rumore
            </label>
            <span
              data-testid="threshold-value"
              className="font-mono text-sm font-semibold tabular-nums text-cyan-400"
            >
              {params.thresholdDb.toFixed(1)} dB
            </span>
          </div>
          <input
            id="threshold-slider"
            type="range"
            min={-65}
            max={-15}
            step={0.5}
            value={params.thresholdDb}
            onChange={(e) => onChangeParams({ thresholdDb: Number(e.target.value) })}
            className="studio-slider w-full"
          />
          <p className="mt-1 text-xs text-slate-400">
            Alza se il rumore di fondo supera la soglia; abbassa se tagli sillabe deboli.
          </p>
        </div>

        {/* Suppression Depth */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="reduction-slider" className="text-sm font-medium text-slate-200">
              Intensità Soppressione Rumore
            </label>
            <span
              data-testid="reduction-value"
              className="font-mono text-sm font-semibold tabular-nums text-cyan-400"
            >
              -{params.reductionDb} dB
            </span>
          </div>
          <input
            id="reduction-slider"
            type="range"
            min={0}
            max={48}
            step={1}
            value={params.reductionDb}
            onChange={(e) => onChangeParams({ reductionDb: Number(e.target.value) })}
            className="studio-slider w-full"
          />
          <p className="mt-1 text-xs text-slate-400">
            Livello massimo di attenuazione nelle pause tra le parole.
          </p>
        </div>

        {/* Voice Preservation / Smoothness */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="preservation-slider" className="text-sm font-medium text-slate-200">
              Naturalezza e Mantenimento Voce
            </label>
            <span
              data-testid="preservation-value"
              className="font-mono text-sm font-semibold tabular-nums text-cyan-400"
            >
              {params.voicePreservation}%
            </span>
          </div>
          <input
            id="preservation-slider"
            type="range"
            min={0}
            max={100}
            step={2}
            value={params.voicePreservation}
            onChange={(e) =>
              onChangeParams({ voicePreservation: Number(e.target.value) })
            }
            className="studio-slider w-full"
          />
          <p className="mt-1 text-xs text-slate-400">
            Mantiene aperta la coda delle parole con curva morbida senza effetto robotico.
          </p>
        </div>

        {/* Release Time */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="release-slider" className="text-sm font-medium text-slate-200">
              Tempo di Rilascio
            </label>
            <span
              data-testid="release-value"
              className="font-mono text-sm font-semibold tabular-nums text-cyan-400"
            >
              {params.releaseMs} ms
            </span>
          </div>
          <input
            id="release-slider"
            type="range"
            min={50}
            max={400}
            step={10}
            value={params.releaseMs}
            onChange={(e) => onChangeParams({ releaseMs: Number(e.target.value) })}
            className="studio-slider w-full"
          />
          <p className="mt-1 text-xs text-slate-400">
            Velocità con cui la riduzione si riattiva dopo che smetti di parlare.
          </p>
        </div>
      </div>

      {/* Notch / Anti-Hum Selector */}
      <div className="mt-6 pt-5 border-t border-slate-800 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <span className="block text-sm font-medium text-slate-200">
            Filtro Anti-Ronzio Selettivo (Notch)
          </span>
          <span className="text-xs text-slate-400">
            Elimina ronzii elettrici fissi (50 Hz / 60 Hz) o risonanze specifiche
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Selezione filtro anti-ronzio"
            className="inline-flex flex-wrap rounded-lg bg-slate-900 p-1 border border-slate-800 gap-1"
          >
            {notchOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() =>
                  onChangeParams({
                    notchMode: opt.value,
                    notchHz:
                      opt.value === '50hz'
                        ? 50
                        : opt.value === '60hz'
                          ? 60
                          : params.notchHz,
                  })
                }
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  params.notchMode === opt.value
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {params.notchMode === 'custom' && (
            <div className="flex items-center gap-3 min-w-[200px]">
              <input
                aria-label="Frequenza filtro notch personalizzata"
                type="range"
                min={40}
                max={400}
                step={1}
                value={params.notchHz}
                onChange={(e) => onChangeParams({ notchHz: Number(e.target.value) })}
                className="studio-slider w-32"
              />
              <span className="font-mono text-xs tabular-nums text-cyan-400 w-14">
                {params.notchHz} Hz
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

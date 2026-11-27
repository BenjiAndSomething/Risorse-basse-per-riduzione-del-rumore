import React from 'react';
import { Volume2, ShieldCheck, ShieldOff } from 'lucide-react';
import { formatDb } from '../audio/dspConfig';
import { MeterSnapshot } from '../audio/audioEngine';

interface SignalMetersPanelProps {
  meters: MeterSnapshot;
  testOutputDb: number;
  isActive: boolean;
  bypass: boolean;
  onToggleBypass: () => void;
  inputGainDb: number;
  outputGainDb: number;
  onChangeInputGain: (val: number) => void;
  onChangeOutputGain: (val: number) => void;
  onToggleDemoSignal?: () => void;
}

function dbToPercent(db: number): number {
  const minDb = -60;
  const maxDb = 0;
  if (db <= minDb) return 0;
  if (db >= maxDb) return 100;
  return ((db - minDb) / (maxDb - minDb)) * 100;
}

export const SignalMetersPanel: React.FC<SignalMetersPanelProps> = ({
  meters,
  testOutputDb,
  isActive,
  bypass,
  onToggleBypass,
  inputGainDb,
  outputGainDb,
  onChangeInputGain,
  onChangeOutputGain,
  onToggleDemoSignal,
}) => {
  const inputLevelDb = isActive ? meters.rawRmsDb : -96;
  const inputPeakDb = isActive ? meters.rawPeakDb : -96;
  const effectiveOutputDb =
    testOutputDb > -90 ? testOutputDb : isActive ? meters.cleanRmsDb : -96;
  const effectiveOutputPeakDb =
    testOutputDb > -90 ? testOutputDb : isActive ? meters.cleanPeakDb : -96;

  const inputPct = dbToPercent(inputLevelDb);
  const inputPeakPct = dbToPercent(inputPeakDb);
  const outputPct = dbToPercent(effectiveOutputDb);
  const outputPeakPct = dbToPercent(effectiveOutputPeakDb);
  const reductionPct = Math.min(100, (meters.gainReductionDb / 48) * 100);
  const isClipping = isActive && (inputPeakDb > -1.0 || effectiveOutputPeakDb > -1.0);

  return (
    <section
      id="monitor"
      aria-labelledby="monitor-heading"
      className="rounded-xl border border-slate-800 bg-[#131822] p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-800">
        <div>
          <h2
            id="monitor-heading"
            className="text-base font-semibold text-slate-100"
          >
            Monitoraggio Segnale in Tempo Reale
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Confronto diretto tra segnale in ingresso non filtrato e uscita vocale pulita
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {isClipping && (
            <span className="text-xs font-mono font-medium text-rose-400">
              Picco elevato (&gt; -1 dB)
            </span>
          )}
          {!isActive && onToggleDemoSignal && (
            <button
              type="button"
              onClick={onToggleDemoSignal}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-500/60 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
            >
              <span>Prova con Segnale Test</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleBypass}
            aria-pressed={bypass}
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
              bypass
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-cyan-500/60 hover:text-cyan-300'
            }`}
          >
            {bypass ? (
              <>
                <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Bypass Attivo (Originale Raw)</span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                <span>Pulizia Voce Attiva</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Input Meter */}
        <div className="space-y-3">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-medium text-slate-200">
              Ingresso Microfono
            </span>
            <span
              data-testid="input-db-readout"
              className="font-mono text-lg font-semibold tabular-nums text-amber-400"
            >
              {formatDb(inputLevelDb)}
            </span>
          </div>

          <div
            role="meter"
            aria-label="Volume segnale in ingresso"
            aria-valuemin={-60}
            aria-valuemax={0}
            aria-valuenow={Math.round(Math.max(-60, inputLevelDb))}
            className="relative h-4 w-full overflow-hidden rounded bg-slate-900 border border-slate-800"
          >
            <div
              className="h-full bg-gradient-to-r from-amber-600 via-amber-400 to-rose-500 transition-[width] duration-75"
              style={{ width: `${inputPct}%` }}
            />
            {inputPeakPct > 1 && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-slate-100"
                style={{ left: `${Math.min(99, inputPeakPct)}%` }}
              />
            )}
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
            <span>-60 dB</span>
            <span>Picco: {formatDb(inputPeakDb)}</span>
            <span>0 dB</span>
          </div>

          <div className="pt-1">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
              <label htmlFor="input-gain-slider">Guadagno Ingresso</label>
              <span className="font-mono tabular-nums text-slate-200">
                {formatDb(inputGainDb, true)}
              </span>
            </div>
            <input
              id="input-gain-slider"
              type="range"
              min={-12}
              max={18}
              step={0.5}
              value={inputGainDb}
              onChange={(e) => onChangeInputGain(Number(e.target.value))}
              className="studio-slider w-full"
            />
          </div>
        </div>

        {/* Noise Reduction Delta Meter */}
        <div className="space-y-3">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-medium text-slate-200">
              Riduzione Rumore Applicata
            </span>
            <span
              data-testid="reduction-db-readout"
              className="font-mono text-lg font-semibold tabular-nums text-slate-100"
            >
              {isActive && !bypass
                ? `-${meters.gainReductionDb.toFixed(1)} dB`
                : '0.0 dB'}
            </span>
          </div>

          <div
            role="meter"
            aria-label="Attenuazione rumore in tempo reale"
            aria-valuemin={0}
            aria-valuemax={48}
            aria-valuenow={Math.round(isActive && !bypass ? meters.gainReductionDb : 0)}
            className="relative h-4 w-full overflow-hidden rounded bg-slate-900 border border-slate-800"
          >
            <div
              className="h-full bg-slate-400 transition-[width] duration-75"
              style={{
                width: `${isActive && !bypass ? reductionPct : 0}%`,
              }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
            <span>0 dB (Voce attiva)</span>
            <span>-24 dB</span>
            <span>-48 dB</span>
          </div>

          <p className="pt-1 text-xs leading-relaxed text-slate-400">
            {bypass
              ? 'Modalità Bypass: stai ascoltando il microfono senza filtri o riduzione.'
              : 'Quando parli oltre la soglia, l’attenuazione torna istantaneamente a 0 dB per non alterare la voce.'}
          </p>
        </div>

        {/* Output Meter */}
        <div className="space-y-3">
          <div className="flex items-baseline justify-between">
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-200">
              <Volume2 className="h-4 w-4 text-cyan-400" aria-hidden="true" />
              <span>Uscita Segnale Pulito</span>
            </span>
            <span
              data-testid="output-db-readout"
              className="font-mono text-lg font-semibold tabular-nums text-cyan-400"
            >
              {formatDb(effectiveOutputDb)}
            </span>
          </div>

          <div
            role="meter"
            aria-label="Volume segnale in uscita"
            aria-valuemin={-60}
            aria-valuemax={0}
            aria-valuenow={Math.round(Math.max(-60, effectiveOutputDb))}
            className="relative h-4 w-full overflow-hidden rounded bg-slate-900 border border-slate-800"
          >
            <div
              className="h-full bg-gradient-to-r from-cyan-600 via-cyan-400 to-emerald-400 transition-[width] duration-75"
              style={{ width: `${outputPct}%` }}
            />
            {outputPeakPct > 1 && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-slate-100"
                style={{ left: `${Math.min(99, outputPeakPct)}%` }}
              />
            )}
          </div>

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
            <span>-60 dB</span>
            <span>Picco: {formatDb(effectiveOutputPeakDb)}</span>
            <span>0 dB</span>
          </div>

          <div className="pt-1">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
              <label htmlFor="output-gain-slider">Livello Uscita Pulita</label>
              <span className="font-mono tabular-nums text-slate-200">
                {formatDb(outputGainDb, true)}
              </span>
            </div>
            <input
              id="output-gain-slider"
              type="range"
              min={-12}
              max={12}
              step={0.5}
              value={outputGainDb}
              onChange={(e) => onChangeOutputGain(Number(e.target.value))}
              className="studio-slider w-full"
            />
          </div>
        </div>
      </div>
    </section>
  );
};

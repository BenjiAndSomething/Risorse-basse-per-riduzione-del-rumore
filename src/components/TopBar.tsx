import React from 'react';
import { Mic, MicOff } from 'lucide-react';

interface TopBarProps {
  isActive: boolean;
  sourceMode: 'none' | 'mic' | 'demo';
  onTogglePrimaryMic: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  isActive,
  sourceMode,
  onTogglePrimaryMic,
}) => {
  return (
    <header className="border-b border-slate-800 bg-[#0B0E14]">
      <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-8 px-6 py-4">
        <a
          href="#top"
          className="text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-400"
        >
          VoxPura
        </a>

        <nav
          aria-label="Sezioni principali"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400"
        >
          <a
            href="#monitor"
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Monitor
          </a>
          <a
            href="#frequenze"
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Frequenze
          </a>
          <a
            href="#dispositivi"
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Dispositivi
          </a>
          <a
            href="#registrazione"
            className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            Registrazione
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onTogglePrimaryMic}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${
              isActive
                ? 'bg-rose-600 text-white hover:bg-rose-500'
                : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
            }`}
          >
            {isActive ? (
              <>
                <MicOff className="h-4 w-4" aria-hidden="true" />
                <span>
                  {sourceMode === 'demo' ? 'Ferma Test Segnale' : 'Disattiva Microfono'}
                </span>
              </>
            ) : (
              <>
                <Mic className="h-4 w-4" aria-hidden="true" />
                <span>Attiva Microfono</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
};

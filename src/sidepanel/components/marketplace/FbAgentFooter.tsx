import {
  ChevronDown,
  ChevronRight,
  Eraser,
  RotateCcw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  FbAgentLogEntry,
  FbAgentSettings,
} from '../../../shared/fb-marketplace';

export interface FbAgentFooterProps {
  settings: FbAgentSettings;
  logs: FbAgentLogEntry[];
  onUpdateSettings: (patch: Partial<FbAgentSettings>) => Promise<void>;
  onResetSettings: () => Promise<void>;
  onClearLogs: () => void;
}

const LOG_LEVEL_STYLES: Record<FbAgentLogEntry['level'], string> = {
  info: 'text-slate-700 dark:text-zinc-300',
  success: 'text-emerald-700 dark:text-emerald-400',
  warn: 'text-amber-700 dark:text-amber-300',
  error: 'text-rose-700 dark:text-rose-400',
};

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function parseIntInRange(
  raw: string,
  min: number,
  max: number,
): number | null {
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) return null;
  return Math.min(max, Math.max(min, parsed));
}

export function FbAgentFooter({
  settings,
  logs,
  onUpdateSettings,
  onResetSettings,
  onClearLogs,
}: FbAgentFooterProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs.length]);

  const handlePatch = async (patch: Partial<FbAgentSettings>) => {
    setNotice(null);
    await onUpdateSettings(patch);
  };

  const handleReset = async () => {
    await onResetSettings();
    setNotice('Pengaturan dikembalikan ke default.');
  };

  return (
    <div className="divide-y divide-slate-200 dark:divide-zinc-800">
      {/* Collapsible Pengaturan Keamanan & Jeda */}
      <section className="bg-white dark:bg-zinc-900/60">
        <button
          type="button"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800/50"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {settingsOpen ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-zinc-400" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-zinc-400" aria-hidden="true" />
            )}
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            <span className="truncate">Pengaturan Keamanan &amp; Jeda</span>
          </span>
          <span className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            {settings.dryRun ? 'Dry-Run' : 'Auto-Publish'} · {settings.betweenListingsDelaySec}d
          </span>
        </button>

        {settingsOpen && (
          <div className="space-y-3 border-t border-slate-200 px-3 py-2.5 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-zinc-700 dark:bg-zinc-800/60">
              <label
                htmlFor="fb-setting-dry-run"
                className="min-w-0 text-xs font-medium text-slate-800 dark:text-zinc-200"
              >
                Dry-Run (Review sebelum Publish/Update)
              </label>
              <button
                id="fb-setting-dry-run"
                type="button"
                role="switch"
                aria-checked={settings.dryRun}
                onClick={() => void handlePatch({ dryRun: !settings.dryRun })}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  settings.dryRun
                    ? 'bg-indigo-600'
                    : 'bg-slate-300 dark:bg-zinc-700'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                    settings.dryRun ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="min-w-0 space-y-1">
                <label
                  htmlFor="fb-setting-min-delay"
                  className="block truncate text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                >
                  Jeda Aksi Min (ms)
                </label>
                <input
                  id="fb-setting-min-delay"
                  type="number"
                  min={100}
                  max={30000}
                  step={100}
                  value={settings.minActionDelayMs}
                  onChange={(e) => {
                    const nextMin = parseIntInRange(e.target.value, 100, 30000);
                    if (nextMin !== null) {
                      void handlePatch({
                        minActionDelayMs: nextMin,
                        maxActionDelayMs: Math.max(nextMin, settings.maxActionDelayMs),
                      });
                    }
                  }}
                  className="h-7 w-full rounded border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div className="min-w-0 space-y-1">
                <label
                  htmlFor="fb-setting-max-delay"
                  className="block truncate text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                >
                  Jeda Aksi Max (ms)
                </label>
                <input
                  id="fb-setting-max-delay"
                  type="number"
                  min={100}
                  max={60000}
                  step={100}
                  value={settings.maxActionDelayMs}
                  onChange={(e) => {
                    const nextMax = parseIntInRange(e.target.value, 100, 60000);
                    if (nextMax !== null) {
                      void handlePatch({
                        maxActionDelayMs: Math.max(settings.minActionDelayMs, nextMax),
                      });
                    }
                  }}
                  className="h-7 w-full rounded border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div className="min-w-0 space-y-1">
                <label
                  htmlFor="fb-setting-between-sec"
                  className="block truncate text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                >
                  Jeda Antar Listing (detik)
                </label>
                <input
                  id="fb-setting-between-sec"
                  type="number"
                  min={0}
                  max={600}
                  value={settings.betweenListingsDelaySec}
                  onChange={(e) => {
                    const val = parseIntInRange(e.target.value, 0, 600);
                    if (val !== null) {
                      void handlePatch({ betweenListingsDelaySec: val });
                    }
                  }}
                  className="h-7 w-full rounded border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>

              <div className="min-w-0 space-y-1">
                <label
                  htmlFor="fb-setting-max-actions"
                  className="block truncate text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                >
                  Batas Maks Aksi per Sesi
                </label>
                <input
                  id="fb-setting-max-actions"
                  type="number"
                  min={1}
                  max={200}
                  value={settings.maxActionsPerRun}
                  onChange={(e) => {
                    const val = parseIntInRange(e.target.value, 1, 200);
                    if (val !== null) {
                      void handlePatch({ maxActionsPerRun: val });
                    }
                  }}
                  className="h-7 w-full rounded border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="min-w-[140px] flex-1 space-y-1">
                <label
                  htmlFor="fb-setting-lang"
                  className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                >
                  Bahasa UI FB
                </label>
                <select
                  id="fb-setting-lang"
                  value={settings.languageHint}
                  onChange={(e) =>
                    void handlePatch({
                      languageHint: e.target.value as FbAgentSettings['languageHint'],
                    })
                  }
                  className="h-7 w-full rounded border border-slate-200 bg-slate-50 px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                >
                  <option value="auto">Auto</option>
                  <option value="id">Indonesia</option>
                  <option value="en">English</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => void handleReset()}
                className="inline-flex h-7 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset Default</span>
              </button>
            </div>

            {notice && (
              <p
                role="status"
                className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400"
              >
                {notice}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Log Agen */}
      <section className="flex flex-col bg-white dark:bg-zinc-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-3 py-1.5 dark:border-zinc-800">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300">
            <Terminal className="h-3.5 w-3.5 text-slate-500 dark:text-zinc-400" aria-hidden="true" />
            <span>Log Agen</span>
            <span className="font-mono text-[10.5px] text-slate-500 dark:text-zinc-400">
              ({logs.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onClearLogs}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100 disabled:opacity-45 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <Eraser className="h-3 w-3" aria-hidden="true" />
            <span>Bersihkan</span>
          </button>
        </div>

        <div
          ref={logContainerRef}
          className="sp-scroll max-h-36 min-h-[72px] overflow-y-auto px-3 py-1.5 font-mono text-[11px]"
        >
          {logs.length === 0 ? (
            <p className="py-3 text-center font-sans text-[11px] text-slate-500 dark:text-zinc-400">
              Belum ada aktivitas agen. Jalankan posting atau pembaruan untuk melihat log.
            </p>
          ) : (
            <ul className="space-y-1">
              {logs.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-start gap-1.5 leading-snug break-words"
                >
                  <span className="shrink-0 text-[10px] text-slate-500 dark:text-zinc-500">
                    {formatTime(entry.timestamp)}
                  </span>
                  <span className="shrink-0 rounded bg-slate-100 px-1 text-[9.5px] uppercase text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                    {entry.module}
                  </span>
                  <span className={`min-w-0 flex-1 ${LOG_LEVEL_STYLES[entry.level]}`}>
                    {entry.message}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}

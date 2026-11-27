import { BookOpen, HelpCircle, Keyboard, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import type { PlaybackSettings, ReplaySpeed } from '../../shared/types';
import { openTutorialPage } from '../utils/open-tutorial';

export interface SettingsTabProps {
  settings: PlaybackSettings;
  onUpdateSettings: (patch: Partial<PlaybackSettings>) => Promise<void>;
  onResetSettings: () => Promise<void>;
}

const SPEEDS: ReplaySpeed[] = ['FAST', 'MEDIUM', 'SLOW'];
const THEMES: Array<{ value: PlaybackSettings['theme']; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function SettingsTab({
  settings,
  onUpdateSettings,
  onResetSettings,
}: SettingsTabProps) {
  const [notice, setNotice] = useState<string | null>(null);

  const handlePatch = async (patch: Partial<PlaybackSettings>) => {
    setNotice(null);
    await onUpdateSettings(patch);
  };

  const handleReset = async () => {
    await onResetSettings();
    setNotice('Settings restored to defaults.');
  };

  return (
    <div className="sp-scroll h-full overflow-y-auto divide-y divide-slate-200 dark:divide-zinc-800">
      <section className="space-y-3.5 bg-white p-3 dark:bg-zinc-900/60">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            Playback &amp; Recorder Defaults
          </h2>
          <button
            type="button"
            onClick={() => void handleReset()}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Reset to Defaults</span>
          </button>
        </div>

        {notice && (
          <p role="status" className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            {notice}
          </p>
        )}

        {/* Replay Speed */}
        <div className="space-y-1">
          <label
            htmlFor="setting-replay-speed"
            className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
          >
            Replay Speed
          </label>
          <select
            id="setting-replay-speed"
            value={settings.replaySpeed}
            onChange={(e) =>
              void handlePatch({ replaySpeed: e.target.value as ReplaySpeed })
            }
            className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
          >
            {SPEEDS.map((speed) => (
              <option key={speed} value={speed}>
                {speed}
              </option>
            ))}
          </select>
        </div>

        {/* Timeouts */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label
              htmlFor="setting-timeout-step"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
            >
              Default !TIMEOUT_STEP (s)
            </label>
            <input
              id="setting-timeout-step"
              type="number"
              min={1}
              max={120}
              value={settings.timeoutStepSec}
              onChange={(e) => {
                const val = Number.parseInt(e.target.value, 10);
                if (!Number.isNaN(val) && val >= 1) {
                  void handlePatch({ timeoutStepSec: Math.min(120, val) });
                }
              }}
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="setting-timeout-page"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
            >
              Default !TIMEOUT_PAGE (s)
            </label>
            <input
              id="setting-timeout-page"
              type="number"
              min={1}
              max={300}
              value={settings.timeoutPageSec}
              onChange={(e) => {
                const val = Number.parseInt(e.target.value, 10);
                if (!Number.isNaN(val) && val >= 1) {
                  void handlePatch({ timeoutPageSec: Math.min(300, val) });
                }
              }}
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>
        </div>

        {/* Boolean Toggles */}
        <div className="divide-y divide-slate-200 rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
          <div className="flex items-center justify-between gap-3 px-2.5 py-2">
            <label
              htmlFor="setting-error-ignore"
              className="text-xs font-medium text-slate-800 dark:text-zinc-200"
            >
              Default !ERRORIGNORE
            </label>
            <button
              id="setting-error-ignore"
              type="button"
              role="switch"
              aria-checked={settings.errorIgnore}
              onClick={() => void handlePatch({ errorIgnore: !settings.errorIgnore })}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                settings.errorIgnore
                  ? 'bg-indigo-600'
                  : 'bg-slate-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                  settings.errorIgnore ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 px-2.5 py-2">
            <label
              htmlFor="setting-highlight-element"
              className="text-xs font-medium text-slate-800 dark:text-zinc-200"
            >
              Highlight Element
            </label>
            <button
              id="setting-highlight-element"
              type="button"
              role="switch"
              aria-checked={settings.highlightElement}
              onClick={() =>
                void handlePatch({ highlightElement: !settings.highlightElement })
              }
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                settings.highlightElement
                  ? 'bg-indigo-600'
                  : 'bg-slate-300 dark:bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                  settings.highlightElement ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Recording Mode & Theme */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label
              htmlFor="setting-recording-mode"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
            >
              Default Recording Mode
            </label>
            <select
              id="setting-recording-mode"
              value={settings.recordingMode}
              onChange={(e) =>
                void handlePatch({
                  recordingMode: e.target.value as 'TAG' | 'EVENT',
                })
              }
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              <option value="TAG">TAG</option>
              <option value="EVENT">EVENT</option>
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="setting-theme"
              className="block text-xs font-medium text-slate-700 dark:text-zinc-300"
            >
              Theme
            </label>
            <select
              id="setting-theme"
              value={settings.theme}
              onChange={(e) =>
                void handlePatch({
                  theme: e.target.value as PlaybackSettings['theme'],
                })
              }
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              {THEMES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* macOS Quick Help */}
      <section className="space-y-2 bg-slate-50/70 p-3 dark:bg-zinc-950">
        <div className="flex items-center gap-1.5">
          <HelpCircle className="h-3.5 w-3.5 text-slate-600 dark:text-zinc-400" aria-hidden="true" />
          <h2 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            macOS Chrome Quick Help
          </h2>
        </div>

        <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-zinc-300">
          <li>
            <strong className="font-semibold">Load or Reload:</strong> Open{' '}
            <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] dark:bg-zinc-800">
              chrome://extensions
            </code>
            , enable Developer mode, click <strong>Load unpacked</strong>, and select the{' '}
            <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] dark:bg-zinc-800">
              dist/
            </code>{' '}
            folder.
          </li>
          <li className="flex items-center gap-1.5">
            <Keyboard className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-zinc-400" aria-hidden="true" />
            <span>
              <strong>macOS Shortcut:</strong>{' '}
              <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10.5px] dark:border-zinc-700 dark:bg-zinc-800">
                ⌘⇧M
              </kbd>{' '}
              toggles the iMacRos side panel.
            </span>
          </li>
          <li>
            <strong className="font-semibold">MV3 Notes:</strong> Sync Local Folder grants
            folder access per session via Chrome File System Access. Recording and DOM
            playback cannot run on restricted{' '}
            <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] dark:bg-zinc-800">
              chrome://
            </code>{' '}
            or Chrome Web Store pages.
          </li>
        </ul>

        <button
          type="button"
          onClick={() => void openTutorialPage()}
          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-3 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-950"
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Buka Tutorial &amp; Panduan Lengkap (HTML)</span>
        </button>
      </section>
    </div>
  );
}

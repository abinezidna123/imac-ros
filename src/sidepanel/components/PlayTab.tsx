import { Pause, Play, RotateCw, Square } from 'lucide-react';
import { useMemo } from 'react';
import type { ImportedMacroFile } from '../../shared/fs-sync';
import type {
  LogEntry,
  MacroFolder,
  MacroItem,
  PlaybackProgress,
} from '../../shared/types';
import { ExecutionConsole } from './ExecutionConsole';
import { MacroExplorer } from './MacroExplorer';

export interface PlayTabProps {
  folders: MacroFolder[];
  macros: MacroItem[];
  selectedMacroId: string | null;
  progress: PlaybackProgress;
  logs: LogEntry[];
  maxLoops: number;
  onMaxLoopsChange: (value: number) => void;
  onSelectMacro: (id: string) => void;
  onEditMacro: (id: string) => void;
  onCreateMacro: (name: string, folderId: string) => Promise<void>;
  onCreateFolder: (name: string) => Promise<void>;
  onRenameMacro: (id: string, name: string) => Promise<void>;
  onDeleteMacro: (id: string) => Promise<void>;
  onRenameFolder: (id: string, name: string) => Promise<void>;
  onDeleteFolder: (id: string) => Promise<void>;
  onImportFiles: (files: ImportedMacroFile[]) => Promise<number>;
  onPlay: () => void;
  onPlayLoop: () => void;
  onPauseResume: () => void;
  onStop: () => void;
  onClearLogs: () => void;
}

export function PlayTab({
  folders,
  macros,
  selectedMacroId,
  progress,
  logs,
  maxLoops,
  onMaxLoopsChange,
  onSelectMacro,
  onEditMacro,
  onCreateMacro,
  onCreateFolder,
  onRenameMacro,
  onDeleteMacro,
  onRenameFolder,
  onDeleteFolder,
  onImportFiles,
  onPlay,
  onPlayLoop,
  onPauseResume,
  onStop,
  onClearLogs,
}: PlayTabProps) {
  const selectedMacro = useMemo(
    () => macros.find((m) => m.id === selectedMacroId) ?? null,
    [macros, selectedMacroId],
  );

  const isRunning = progress.status === 'running';
  const isPaused = progress.status === 'paused';
  const isActive = isRunning || isPaused;

  const progressPercent = useMemo(() => {
    if (progress.totalLines <= 0) return 0;
    const totalSteps = Math.max(1, progress.maxLoops * progress.totalLines);
    const doneSteps =
      Math.max(0, progress.currentLoop - 1) * progress.totalLines +
      progress.currentLine;
    return Math.min(100, Math.round((doneSteps / totalSteps) * 100));
  }, [progress]);

  return (
    <div className="flex h-full min-h-0 flex-col divide-y divide-slate-200 dark:divide-zinc-800">
      <MacroExplorer
        folders={folders}
        macros={macros}
        selectedMacro={selectedMacro}
        onSelectMacro={onSelectMacro}
        onEditMacro={onEditMacro}
        onCreateMacro={onCreateMacro}
        onCreateFolder={onCreateFolder}
        onRenameMacro={onRenameMacro}
        onDeleteMacro={onDeleteMacro}
        onRenameFolder={onRenameFolder}
        onDeleteFolder={onDeleteFolder}
        onImportFiles={onImportFiles}
      />

      {/* Playback Control Deck */}
      <section className="shrink-0 space-y-2 bg-slate-50/80 p-2.5 dark:bg-zinc-950/60">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="truncate font-medium text-slate-800 dark:text-zinc-200">
            {selectedMacro ? selectedMacro.name : 'No macro selected'}
          </span>
          {progress.totalLines > 0 && (
            <span className="shrink-0 font-mono text-[11px] text-slate-600 dark:text-zinc-400">
              L{progress.currentLine}/{progress.totalLines}
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={onPlay}
            disabled={!selectedMacro || isActive}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-emerald-700 px-2 text-xs font-medium text-white hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Play</span>
          </button>

          <button
            type="button"
            onClick={onPauseResume}
            disabled={!isActive}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
          >
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            onClick={onStop}
            disabled={!isActive}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-rose-700 px-2 text-xs font-medium text-white hover:bg-rose-800 active:bg-rose-900 disabled:opacity-45"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Stop</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onPlayLoop}
            disabled={!selectedMacro || isActive}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-md border border-emerald-700/30 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-45 dark:border-emerald-700/50 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-950"
          >
            <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Play (Loop)</span>
          </button>

          <div className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-900">
            <span className="text-slate-600 dark:text-zinc-400">
              Current:{' '}
              <strong className="font-mono text-slate-900 dark:text-zinc-100">
                {progress.currentLoop}
              </strong>
            </span>
            <span className="text-slate-300 dark:text-zinc-700">|</span>
            <label htmlFor="play-max-loops" className="text-slate-600 dark:text-zinc-400">
              Max
            </label>
            <input
              id="play-max-loops"
              type="number"
              min={1}
              max={9999}
              value={maxLoops}
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                if (!Number.isNaN(parsed)) {
                  onMaxLoopsChange(Math.min(9999, Math.max(1, parsed)));
                }
              }}
              aria-label="Max loops"
              className="h-6 w-14 rounded border border-slate-200 bg-slate-50 px-1.5 text-center font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>
        </div>

        <div className="space-y-1">
          <div
            role="progressbar"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Macro playback progress"
            className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800"
          >
            <div
              className={`h-full transition-[width] duration-150 ${
                progress.status === 'error'
                  ? 'bg-rose-600'
                  : progress.status === 'paused'
                    ? 'bg-amber-500'
                    : 'bg-emerald-600'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          {progress.activeCommand && isActive && (
            <p className="truncate font-mono text-[10.5px] text-slate-600 dark:text-zinc-400">
              {progress.activeCommand}
            </p>
          )}
          {progress.status === 'error' && progress.errorMessage && (
            <p role="alert" className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
              {progress.errorMessage}
            </p>
          )}
        </div>
      </section>

      <ExecutionConsole logs={logs} onClearLogs={onClearLogs} />
    </div>
  );
}

import { BookOpen, Monitor, Moon, Play, Square, Sun } from 'lucide-react';
import type { PlaybackProgress, PlaybackSettings } from '../../shared/types';
import { openTutorialPage } from '../utils/open-tutorial';

export interface HeaderProps {
  progress: PlaybackProgress;
  isRecording: boolean;
  theme: PlaybackSettings['theme'];
  onStopPlayback: () => void;
  onStopRecording: () => void;
  onCycleTheme: () => void;
  onOpenTutorial?: () => void;
}

interface StatusBadgeMeta {
  label: string;
  classes: string;
  dotClass: string | null;
}

function getStatusMeta(
  progress: PlaybackProgress,
  isRecording: boolean,
): StatusBadgeMeta {
  if (isRecording) {
    return {
      label: 'Recording',
      classes:
        'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/70 dark:text-rose-200',
      dotClass: 'bg-rose-600 dark:bg-rose-400',
    };
  }

  if (progress.status === 'running') {
    const loopLabel = `L${Math.max(1, progress.currentLoop)}/${Math.max(1, progress.maxLoops)}`;
    const lineLabel = progress.currentLine > 0 ? ` · L${progress.currentLine}` : '';
    return {
      label: `Running ${loopLabel}${lineLabel}`,
      classes:
        'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/70 dark:text-emerald-200',
      dotClass: 'bg-emerald-600 dark:bg-emerald-400',
    };
  }

  if (progress.status === 'paused') {
    return {
      label: 'Paused',
      classes:
        'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/70 dark:text-amber-200',
      dotClass: 'bg-amber-600 dark:bg-amber-400',
    };
  }

  if (progress.status === 'error') {
    return {
      label: 'Error',
      classes:
        'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/70 dark:text-rose-200',
      dotClass: 'bg-rose-600 dark:bg-rose-400',
    };
  }

  return {
    label: 'Idle',
    classes:
      'border-slate-200 bg-slate-100 text-slate-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200',
    dotClass: null,
  };
}

function getThemeLabel(theme: PlaybackSettings['theme']): string {
  if (theme === 'light') return 'Theme: Light (click to switch to Dark)';
  if (theme === 'dark') return 'Theme: Dark (click to switch to System)';
  return 'Theme: System (click to switch to Light)';
}

export function Header({
  progress,
  isRecording,
  theme,
  onStopPlayback,
  onStopRecording,
  onCycleTheme,
  onOpenTutorial,
}: HeaderProps) {
  const statusMeta = getStatusMeta(progress, isRecording);
  const isPlaybackActive =
    progress.status === 'running' || progress.status === 'paused';
  const showQuickStop = isRecording || isPlaybackActive;

  const ThemeIcon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-1.5 border-b border-slate-200 bg-white px-2.5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex shrink-0 items-center gap-1.5">
        <span
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-indigo-600 text-white shadow-xs"
          aria-hidden="true"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
        </span>
        <h1 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
          iMacRos
        </h1>
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
        <span
          role="status"
          aria-live="polite"
          className={`inline-flex min-w-0 max-w-[125px] items-center gap-1.5 truncate rounded-full border px-2 py-0.5 text-[11px] font-medium ${statusMeta.classes}`}
          title={statusMeta.label}
        >
          {statusMeta.dotClass && (
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusMeta.dotClass}`}
              aria-hidden="true"
            />
          )}
          <span className="truncate">{statusMeta.label}</span>
        </span>

        {showQuickStop && (
          <button
            type="button"
            onClick={isRecording ? onStopRecording : onStopPlayback}
            aria-label={isRecording ? 'Stop recording' : 'Stop playback'}
            title={isRecording ? 'Stop recording' : 'Stop playback'}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-rose-700 px-2 text-[11px] font-medium text-white transition-colors hover:bg-rose-800 active:bg-rose-900"
          >
            <Square className="h-3 w-3 fill-current" aria-hidden="true" />
            <span>Stop</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => (onOpenTutorial ? onOpenTutorial() : void openTutorialPage())}
          aria-label="Buka Tutorial & Panduan"
          title="Tutorial & Panduan (HTML)"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
        >
          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onCycleTheme}
          aria-label={getThemeLabel(theme)}
          title={getThemeLabel(theme)}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-700 transition-colors hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
        >
          <ThemeIcon className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}

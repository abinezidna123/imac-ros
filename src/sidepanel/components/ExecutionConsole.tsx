import { Eraser, Terminal } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { LogEntry, LogLevel } from '../../shared/types';

export interface ExecutionConsoleProps {
  logs: LogEntry[];
  onClearLogs: () => void;
}

const LOG_LEVEL_STYLES: Record<LogLevel, string> = {
  info: 'text-slate-700 dark:text-zinc-300',
  success: 'text-emerald-700 dark:text-emerald-400',
  warn: 'text-amber-700 dark:text-amber-300',
  error: 'text-rose-700 dark:text-rose-400',
  extract: 'text-indigo-700 dark:text-indigo-300',
};

function formatTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function ExecutionConsole({ logs, onClearLogs }: ExecutionConsoleProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs.length]);

  return (
    <section className="flex h-40 shrink-0 flex-col bg-white dark:bg-zinc-950">
      <div className="flex items-center justify-between border-b border-slate-200 px-2.5 py-1.5 dark:border-zinc-800">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-zinc-300">
          <Terminal className="h-3.5 w-3.5 text-slate-500 dark:text-zinc-400" aria-hidden="true" />
          <span>Console</span>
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
          <span>Clear Logs</span>
        </button>
      </div>

      <div
        ref={scrollContainerRef}
        className="sp-scroll flex-1 overflow-y-auto px-2.5 py-1.5 font-mono text-[11px]"
      >
        {logs.length === 0 ? (
          <p className="py-4 text-center font-sans text-xs text-slate-600 dark:text-zinc-400">
            No execution logs yet. Select a macro and click Play to run it.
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
                {entry.lineNumber !== undefined && (
                  <span className="shrink-0 rounded bg-slate-100 px-1 text-[10px] text-slate-600 dark:bg-zinc-800 dark:text-zinc-400">
                    L{entry.lineNumber}
                  </span>
                )}
                <span className={`min-w-0 flex-1 ${LOG_LEVEL_STYLES[entry.level]}`}>
                  {entry.message}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

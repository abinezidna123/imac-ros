import { Circle, Eraser, Play, Save, Square, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MacroFolder, MacroItem } from '../../shared/types';
import { sendRuntimeMessage } from '../chrome-adapter';
import { ensureIimExtension, tokenizeIimLine } from '../utils/iim-highlight';

export interface RecordTabProps {
  recordingMode: 'TAG' | 'EVENT';
  isRecording: boolean;
  recordedLines: string[];
  folders: MacroFolder[];
  onChangeMode: (mode: 'TAG' | 'EVENT') => void;
  onRecordingStateChange: (recording: boolean) => void;
  onRemoveLine: (index: number) => void;
  onClearLines: () => void;
  onSaveMacro: (name: string, folderId: string, content: string) => Promise<MacroItem>;
  onJumpToEdit: (macroId: string) => void;
  onJumpToPlay: (macroId: string) => void;
}

const TOKEN_CLASSES: Record<string, string> = {
  comment: 'text-slate-500 italic dark:text-zinc-400',
  command: 'font-semibold text-indigo-700 dark:text-indigo-400',
  'param-key': 'text-emerald-700 dark:text-emerald-400',
  'param-val': 'text-slate-800 dark:text-zinc-200',
  variable: 'font-medium text-amber-700 dark:text-amber-300',
  plain: 'text-slate-800 dark:text-zinc-200',
};

export function RecordTab({
  recordingMode,
  isRecording,
  recordedLines,
  folders,
  onChangeMode,
  onRecordingStateChange,
  onRemoveLine,
  onClearLines,
  onSaveMacro,
  onJumpToEdit,
  onJumpToPlay,
}: RecordTabProps) {
  const [macroName, setMacroName] = useState('RecordedMacro.iim');
  const [targetFolderId, setTargetFolderId] = useState(
    folders[1]?.id ?? folders[0]?.id ?? '',
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savedMacro, setSavedMacro] = useState<MacroItem | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!targetFolderId && folders.length > 0) {
      setTargetFolderId(folders[1]?.id ?? folders[0].id);
    }
  }, [folders, targetFolderId]);

  const handleToggleRecording = async () => {
    setErrorMessage(null);
    setSavedMacro(null);
    setIsBusy(true);
    try {
      if (isRecording) {
        const res = await sendRuntimeMessage({ type: 'STOP_RECORDING' });
        onRecordingStateChange(false);
        if (!res.ok) {
          setErrorMessage(res.error || 'Could not stop recorder in active tab.');
        }
      } else {
        const res = await sendRuntimeMessage({
          type: 'START_RECORDING',
          mode: recordingMode,
        });
        if (!res.ok) {
          setErrorMessage(
            res.error || 'Could not start recording. Open a standard web page tab first.',
          );
          return;
        }
        onRecordingStateChange(true);
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handleSave = async () => {
    setErrorMessage(null);
    const normalizedName = ensureIimExtension(macroName);
    if (!normalizedName) {
      setErrorMessage('Enter a macro filename before saving.');
      return;
    }
    const folderId = targetFolderId || folders[0]?.id;
    if (!folderId) {
      setErrorMessage('No folder available to save this macro.');
      return;
    }
    const content = [
      'VERSION BUILD=1011 RECORDER=CR',
      ...recordedLines,
    ].join('\n');

    setIsBusy(true);
    try {
      const created = await onSaveMacro(normalizedName, folderId, content);
      setSavedMacro(created);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col divide-y divide-slate-200 dark:divide-zinc-800">
      {/* Mode & Record Controls */}
      <section className="space-y-3 bg-white p-3 dark:bg-zinc-900/60">
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-slate-600 dark:text-zinc-400">
            Recording Mode
          </span>
          <div
            role="radiogroup"
            aria-label="Recording mode"
            className="grid grid-cols-2 gap-1 rounded-md border border-slate-200 bg-slate-100 p-0.5 dark:border-zinc-700 dark:bg-zinc-800"
          >
            <button
              type="button"
              role="radio"
              aria-checked={recordingMode === 'TAG'}
              disabled={isRecording}
              onClick={() => onChangeMode('TAG')}
              className={`rounded px-2 py-1.5 text-xs font-medium transition-colors ${
                recordingMode === 'TAG'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              TAG (Standard)
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={recordingMode === 'EVENT'}
              disabled={isRecording}
              onClick={() => onChangeMode('EVENT')}
              className={`rounded px-2 py-1.5 text-xs font-medium transition-colors ${
                recordingMode === 'EVENT'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              }`}
            >
              EVENT (CSS/XPath)
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleToggleRecording()}
          disabled={isBusy}
          className={`inline-flex h-9 w-full items-center justify-center gap-2 rounded-md px-3 text-xs font-semibold text-white transition-colors disabled:opacity-50 ${
            isRecording
              ? 'bg-rose-700 hover:bg-rose-800 active:bg-rose-900'
              : 'bg-rose-600 hover:bg-rose-700 active:bg-rose-800'
          }`}
        >
          {isRecording ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Stop Recording</span>
            </>
          ) : (
            <>
              <Circle className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>Start Recording</span>
            </>
          )}
        </button>

        {errorMessage && (
          <p role="alert" className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
            {errorMessage}
          </p>
        )}
      </section>

      {/* Live Recorded Preview */}
      <section className="flex min-h-0 flex-1 flex-col bg-slate-50/70 dark:bg-zinc-950">
        <div className="flex items-center justify-between border-b border-slate-200 px-3 py-1.5 dark:border-zinc-800">
          <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">
            Captured Steps ({recordedLines.length})
          </span>
          <button
            type="button"
            onClick={onClearLines}
            disabled={recordedLines.length === 0}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-slate-600 hover:bg-slate-200/70 disabled:opacity-45 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <Eraser className="h-3 w-3" aria-hidden="true" />
            <span>Clear Recording</span>
          </button>
        </div>

        <div className="sp-scroll flex-1 overflow-auto p-2 font-mono text-[11.5px]">
          {recordedLines.length === 0 ? (
            <div className="py-8 text-center font-sans text-xs text-slate-600 dark:text-zinc-400">
              {isRecording
                ? 'Listening for clicks, inputs, and navigations in the active tab...'
                : 'Press Start Recording and interact with a web page to capture .iim commands.'}
            </div>
          ) : (
            <ol className="space-y-1">
              {recordedLines.map((line, index) => (
                <li
                  key={`${index}-${line.slice(0, 20)}`}
                  className="group flex items-start gap-2 rounded px-1.5 py-1 hover:bg-white dark:hover:bg-zinc-900"
                >
                  <span className="w-6 shrink-0 select-none text-right text-[10.5px] text-slate-500 dark:text-zinc-500">
                    {index + 1}
                  </span>
                  <code className="min-w-0 flex-1 whitespace-pre-wrap break-all leading-relaxed">
                    {tokenizeIimLine(line).map((tok, tIdx) => (
                      <span key={tIdx} className={TOKEN_CLASSES[tok.kind]}>
                        {tok.text}
                      </span>
                    ))}
                  </code>
                  <button
                    type="button"
                    onClick={() => onRemoveLine(index)}
                    aria-label={`Remove recorded line ${index + 1}`}
                    className="shrink-0 rounded p-0.5 text-slate-500 opacity-70 hover:bg-rose-100 hover:text-rose-700 group-hover:opacity-100 dark:text-zinc-400 dark:hover:bg-rose-950 dark:hover:text-rose-300"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      {/* Save Recorded Macro */}
      <section className="shrink-0 space-y-2 bg-white p-3 dark:bg-zinc-900">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <label
              htmlFor="record-folder-select"
              className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-zinc-400"
            >
              Folder
            </label>
            <select
              id="record-folder-select"
              value={targetFolderId}
              onChange={(e) => setTargetFolderId(e.target.value)}
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="record-macro-name"
              className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-zinc-400"
            >
              Macro Name
            </label>
            <input
              id="record-macro-name"
              type="text"
              value={macroName}
              onChange={(e) => setMacroName(e.target.value)}
              placeholder="RecordedMacro.iim"
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={recordedLines.length === 0 || isBusy}
          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-45"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Recorded Macro</span>
        </button>

        {savedMacro && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
            <span className="truncate font-medium">Saved {savedMacro.name}</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onJumpToEdit(savedMacro.id)}
                className="rounded border border-emerald-700/30 bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-zinc-900 dark:text-emerald-200"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => onJumpToPlay(savedMacro.id)}
                className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-emerald-800"
              >
                <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                <span>Play</span>
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

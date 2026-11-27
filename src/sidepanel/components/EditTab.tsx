import { AlertCircle, CheckCircle2, Download, FilePlus, Play, Save, X } from 'lucide-react';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { parseIim } from '../../engine';
import { exportMacroToFile } from '../../shared/fs-sync';
import type { MacroFolder, MacroItem } from '../../shared/types';
import { ensureIimExtension, tokenizeIimLine } from '../utils/iim-highlight';

export interface EditTabProps {
  macro: MacroItem | null;
  folders: MacroFolder[];
  draftContent: string;
  isDirty: boolean;
  activeLine: number;
  isRunningCurrent: boolean;
  onChangeContent: (content: string) => void;
  onSave: () => Promise<void>;
  onSaveAs: (name: string, folderId: string) => Promise<void>;
  onRun: () => void;
  onCreateNew: () => void;
}

const SNIPPETS: Array<{ label: string; code: string }> = [
  { label: 'URL GOTO', code: 'URL GOTO=https://example.com' },
  {
    label: 'TAG',
    code: 'TAG POS=1 TYPE=INPUT:TEXT ATTR=NAME:q CONTENT=hello',
  },
  { label: 'WAIT', code: 'WAIT SECONDS=1' },
  {
    label: 'SET !DATASOURCE',
    code: 'SET !DATASOURCE contacts.csv\nSET !DATASOURCE_LINE {{!LOOP}}',
  },
  { label: 'EXTRACT', code: 'TAG POS=1 TYPE=H1 ATTR=* EXTRACT=TXT' },
  { label: 'SAVEAS', code: 'SAVEAS TYPE=EXTRACT FOLDER=* FILE=extract.csv' },
];

const HIGHLIGHT_CLASSES: Record<string, string> = {
  comment: 'text-slate-500 italic dark:text-zinc-400',
  command: 'font-semibold text-indigo-700 dark:text-indigo-400',
  'param-key': 'text-emerald-700 dark:text-emerald-400',
  'param-val': 'text-slate-900 dark:text-zinc-100',
  variable: 'font-medium text-amber-700 dark:text-amber-300',
  plain: 'text-slate-900 dark:text-zinc-100',
};

export function EditTab({
  macro,
  folders,
  draftContent,
  isDirty,
  activeLine,
  isRunningCurrent,
  onChangeContent,
  onSave,
  onSaveAs,
  onRun,
  onCreateNew,
}: EditTabProps) {
  const [showSaveAs, setShowSaveAs] = useState(false);
  const [saveAsName, setSaveAsName] = useState('');
  const [saveAsFolderId, setSaveAsFolderId] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const parseResult = useMemo(() => parseIim(draftContent), [draftContent]);
  const errorLineSet = useMemo(
    () => new Set(parseResult.errors.map((e) => e.lineNumber)),
    [parseResult.errors],
  );
  const lines = useMemo(() => draftContent.split(/\r?\n/), [draftContent]);

  useEffect(() => {
    if (macro) {
      setSaveAsName(macro.name);
      setSaveAsFolderId(macro.folderId);
    } else if (folders[0]) {
      setSaveAsFolderId(folders[0].id);
    }
    setStatusMessage(null);
    setErrorMessage(null);
    if (textareaRef.current) {
      textareaRef.current.scrollTop = 0;
      textareaRef.current.scrollLeft = 0;
    }
    if (preRef.current) {
      preRef.current.scrollTop = 0;
      preRef.current.scrollLeft = 0;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = 0;
    }
  }, [macro?.id, folders]);

  const syncScroll = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (preRef.current) {
      preRef.current.scrollTop = textarea.scrollTop;
      preRef.current.scrollLeft = textarea.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = textarea.scrollTop;
    }
  };

  const handleSave = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onSave();
      setStatusMessage('Saved.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleConfirmSaveAs = async () => {
    const normalized = ensureIimExtension(saveAsName);
    if (!normalized) {
      setErrorMessage('Enter a filename for Save As.');
      return;
    }
    const targetFolder = saveAsFolderId || folders[0]?.id;
    if (!targetFolder) {
      setErrorMessage('Select a target folder.');
      return;
    }
    setErrorMessage(null);
    try {
      await onSaveAs(normalized, targetFolder);
      setShowSaveAs(false);
      setStatusMessage(`Saved as ${normalized}.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleExport = async () => {
    if (!macro) return;
    setErrorMessage(null);
    try {
      const res = await exportMacroToFile({ name: macro.name, content: draftContent });
      setStatusMessage(`Exported ${res.filename}.`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const insertSnippet = (snippet: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      const next = draftContent ? `${draftContent}\n${snippet}` : snippet;
      onChangeContent(next);
      return;
    }

    const start = textarea.selectionStart ?? draftContent.length;
    const end = textarea.selectionEnd ?? draftContent.length;
    const before = draftContent.slice(0, start);
    const after = draftContent.slice(end);
    const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
    const needsTrailingNewline = after.length > 0 && !after.startsWith('\n');
    const insertion = `${needsLeadingNewline ? '\n' : ''}${snippet}${needsTrailingNewline ? '\n' : ''}`;
    const nextContent = `${before}${insertion}${after}`;
    onChangeContent(nextContent);

    requestAnimationFrame(() => {
      textarea.focus();
      const cursor = before.length + insertion.length;
      textarea.setSelectionRange(cursor, cursor);
    });
  };

  const handleEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void handleSave();
    }
  };

  const focusDiagnosticLine = (lineNumber: number) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    let offset = 0;
    for (let i = 0; i < lineNumber - 1 && i < lines.length; i++) {
      offset += lines[i].length + 1;
    }
    const lineLen = lines[lineNumber - 1]?.length ?? 0;
    textarea.focus();
    textarea.setSelectionRange(offset, offset + lineLen);
  };

  if (!macro) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-xs text-slate-600 dark:text-zinc-400">
          Select a macro from the Play tab or create a new one to edit its `.iim` script.
        </p>
        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700"
        >
          <FilePlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Create New Macro</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col divide-y divide-slate-200 dark:divide-zinc-800">
      {/* Header Bar */}
      <section className="space-y-2 bg-white p-2.5 dark:bg-zinc-900">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-mono text-xs font-semibold text-slate-900 dark:text-zinc-100">
              {macro.name}
            </span>
            {isDirty && (
              <span className="shrink-0 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                Unsaved
              </span>
            )}
          </div>
          {statusMessage && (
            <span className="shrink-0 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
              {statusMessage}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => void handleSave()}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-600 px-2.5 text-[11px] font-medium text-white hover:bg-indigo-700"
          >
            <Save className="h-3 w-3" aria-hidden="true" />
            <span>Save</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSaveAs((prev) => !prev)}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            <span>Save As</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            <Download className="h-3 w-3" aria-hidden="true" />
            <span>Export .iim</span>
          </button>
          <button
            type="button"
            onClick={onRun}
            className="ml-auto inline-flex h-7 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-[11px] font-medium text-white hover:bg-emerald-800"
          >
            <Play className="h-3 w-3 fill-current" aria-hidden="true" />
            <span>Run</span>
          </button>
        </div>

        {showSaveAs && (
          <div className="space-y-1.5 rounded-md border border-indigo-200 bg-indigo-50/70 p-2 dark:border-indigo-900 dark:bg-indigo-950/30">
            <div className="flex items-center justify-between">
              <label
                htmlFor="edit-save-as-name"
                className="text-[11px] font-medium text-slate-800 dark:text-zinc-200"
              >
                Save Copy As
              </label>
              <button
                type="button"
                onClick={() => setShowSaveAs(false)}
                aria-label="Close Save As form"
                className="rounded p-0.5 text-slate-600 hover:bg-slate-200 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                id="edit-save-as-name"
                type="text"
                value={saveAsName}
                onChange={(e) => setSaveAsName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleConfirmSaveAs();
                  if (e.key === 'Escape') setShowSaveAs(false);
                }}
                className="h-7 min-w-[120px] flex-1 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
              <select
                value={saveAsFolderId}
                onChange={(e) => setSaveAsFolderId(e.target.value)}
                aria-label="Save As folder"
                className="h-7 rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {folders.map((folder) => (
                  <option key={folder.id} value={folder.id}>
                    {folder.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleConfirmSaveAs()}
                className="h-7 rounded bg-indigo-600 px-2.5 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Save Copy
              </button>
            </div>
          </div>
        )}

        {errorMessage && (
          <p role="alert" className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
            {errorMessage}
          </p>
        )}

        {/* Quick Insert Snippets */}
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          {SNIPPETS.map((snippet) => (
            <button
              key={snippet.label}
              type="button"
              onClick={() => insertSnippet(snippet.code)}
              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10.5px] text-slate-700 hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-200"
            >
              + {snippet.label}
            </button>
          ))}
        </div>
      </section>

      {/* Code Editor with Line Gutter and Highlighted Backdrop */}
      <section className="relative flex min-h-0 flex-1 overflow-hidden bg-white dark:bg-zinc-950">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-9 shrink-0 select-none overflow-hidden border-r border-slate-200 bg-slate-50 py-2 text-right font-mono text-xs leading-5 text-slate-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-500"
        >
          {lines.map((_, index) => {
            const lineNum = index + 1;
            const hasError = errorLineSet.has(lineNum);
            const isExec = isRunningCurrent && activeLine === lineNum;
            return (
              <div
                key={lineNum}
                className={`pr-2 ${
                  hasError
                    ? 'bg-rose-100 font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    : isExec
                      ? 'bg-indigo-100 font-semibold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                      : ''
                }`}
              >
                {lineNum}
              </div>
            );
          })}
        </div>

        <div className="relative min-w-0 flex-1 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre p-2 font-mono text-xs leading-5"
          >
            {lines.map((line, index) => (
              <div key={index} className="min-h-5">
                {tokenizeIimLine(line).map((token, tIdx) => (
                  <span key={tIdx} className={HIGHLIGHT_CLASSES[token.kind]}>
                    {token.text}
                  </span>
                ))}
              </div>
            ))}
          </pre>

          <textarea
            ref={textareaRef}
            value={draftContent}
            onChange={(e) => onChangeContent(e.target.value)}
            onScroll={syncScroll}
            onKeyDown={handleEditorKeyDown}
            aria-label="Macro code editor"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            wrap="off"
            className="sp-scroll relative z-10 h-full w-full resize-none overflow-auto bg-transparent p-2 font-mono text-xs leading-5 text-transparent caret-slate-900 selection:bg-indigo-500/20 dark:caret-zinc-100"
          />
        </div>
      </section>

      {/* Real-time Diagnostics */}
      <section className="max-h-28 shrink-0 overflow-y-auto bg-slate-50 p-2 dark:bg-zinc-900/70">
        {parseResult.errors.length === 0 ? (
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Syntax OK ({parseResult.commands.length} command
              {parseResult.commands.length === 1 ? '' : 's'})
            </span>
          </div>
        ) : (
          <ul className="space-y-1">
            {parseResult.errors.map((err, idx) => (
              <li key={`${err.lineNumber}-${idx}`}>
                <button
                  type="button"
                  onClick={() => focusDiagnosticLine(err.lineNumber)}
                  className="flex w-full items-start gap-1.5 rounded px-1 py-0.5 text-left text-[11px] text-rose-700 hover:bg-rose-100/70 dark:text-rose-300 dark:hover:bg-rose-950/50"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    <strong className="font-mono">Line {err.lineNumber}:</strong> {err.message}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

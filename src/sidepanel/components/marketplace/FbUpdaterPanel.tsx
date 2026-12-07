import {
  Eraser,
  FileCode2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, useRef, useState } from 'react';
import { parseUpdateTasksCsv } from '../../../modules/fb-marketplace';
import type {
  FbAgentProgress,
  FbDetectedListing,
  FbListingUpdateTask,
  FbUpdateActionType,
} from '../../../shared/fb-marketplace';
import type { FbUpdateTaskCreateInput } from '../../../shared/fb-storage';
import {
  UPDATE_ACTION_OPTIONS,
  UPDATE_ACTION_SHORT_LABELS,
  UPDATE_STATUS_META,
} from './types';

export interface FbUpdaterPanelProps {
  tasks: FbListingUpdateTask[];
  detectedListings: FbDetectedListing[];
  progress: FbAgentProgress;
  isAgentActive: boolean;
  isScanning: boolean;
  onScanSelling: (filterQuery?: string) => Promise<void>;
  onRunRenewDialogLoop: (options: {
    loopCount: number;
    clicksPerLoop: number;
    delaySec: number;
    dryRun: boolean;
  }) => Promise<void>;
  onExportRenewLoopIim: (
    loopCount: number,
    delaySec: number,
    clicksPerLoop: number,
  ) => Promise<void>;
  onRunBulkAction: (
    mode: 'RENEW' | 'DELETE_AND_RELIST',
    filterQuery?: string,
  ) => Promise<void>;
  onCreateTask: (input: FbUpdateTaskCreateInput) => Promise<void>;
  onResetTask: (id: string) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onClearCompletedTasks: () => Promise<void>;
  onBulkImportTasks: (
    items: FbUpdateTaskCreateInput[],
    parseErrors: string[],
  ) => Promise<void>;
  onStartTasks: () => void;
  onPauseResume: () => void;
  onStop: () => void;
}

export function FbUpdaterPanel({
  tasks,
  detectedListings,
  progress,
  isAgentActive,
  isScanning,
  onScanSelling,
  onRunRenewDialogLoop,
  onExportRenewLoopIim,
  onRunBulkAction,
  onCreateTask,
  onResetTask,
  onDeleteTask,
  onClearCompletedTasks,
  onBulkImportTasks,
  onStartTasks,
  onPauseResume,
  onStop,
}: FbUpdaterPanelProps) {
  const [renewLoopCount, setRenewLoopCount] = useState(5);
  const [renewClicksPerLoop, setRenewClicksPerLoop] = useState(20);
  const [renewDelaySec, setRenewDelaySec] = useState(3);
  const [renewDryRun, setRenewDryRun] = useState(false);
  const [showLoopProgress, setShowLoopProgress] = useState(false);

  const [quickFilter, setQuickFilter] = useState('');

  const [action, setAction] = useState<FbUpdateActionType>('RENEW');
  const [matchQuery, setMatchQuery] = useState('');
  const [listingUrl, setListingUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [taskFormError, setTaskFormError] = useState<string | null>(null);
  const [taskPrefillHint, setTaskPrefillHint] = useState<string | null>(null);

  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const newPriceInputRef = useRef<HTMLInputElement | null>(null);

  const runnableTaskCount = tasks.filter(
    (t) => t.status === 'pending' || t.status === 'failed',
  ).length;
  const completedTaskCount = tasks.filter(
    (t) =>
      t.status === 'updated' ||
      t.status === 'review_ready' ||
      t.status === 'skipped',
  ).length;
  const isUpdaterRunning = progress.mode === 'updating' && isAgentActive;
  const isUpdaterPaused =
    progress.mode === 'updating' && progress.status === 'paused';

  const handleQueueEditFromDetected = (item: FbDetectedListing) => {
    setAction('EDIT');
    setMatchQuery(item.title);
    setListingUrl(item.listingUrl ?? '');
    setTaskFormError(null);
    setTaskPrefillHint(
      `Target "${item.title}" diisi ke form EDIT. Masukkan perubahan lalu klik Tambah Tugas.`,
    );
    setTimeout(() => newPriceInputRef.current?.focus(), 0);
  };

  const handleQueueRenewFromDetected = async (item: FbDetectedListing) => {
    await onCreateTask({
      action: 'RENEW',
      matchQuery: item.title,
      listingUrl: item.listingUrl,
    });
  };

  const handleAddTask = async (event: FormEvent) => {
    event.preventDefault();
    setTaskFormError(null);
    setTaskPrefillHint(null);

    const trimmedQuery = matchQuery.trim();
    const trimmedUrl = listingUrl.trim();
    if (!trimmedQuery && !trimmedUrl) {
      setTaskFormError('Isi kata kunci judul listing atau URL listing target.');
      return;
    }

    if (
      action === 'EDIT' &&
      !newTitle.trim() &&
      !newPrice.trim() &&
      !newDescription.trim()
    ) {
      setTaskFormError(
        'Untuk aksi EDIT, isi minimal satu perubahan (Judul, Harga, atau Deskripsi Baru).',
      );
      return;
    }

    await onCreateTask({
      action,
      matchQuery: trimmedQuery,
      listingUrl: trimmedUrl || undefined,
      newTitle: action === 'EDIT' && newTitle.trim() ? newTitle.trim() : undefined,
      newPrice: action === 'EDIT' && newPrice.trim() ? newPrice.trim() : undefined,
      newDescription:
        action === 'EDIT' && newDescription.trim()
          ? newDescription.trim()
          : undefined,
    });

    setMatchQuery('');
    setListingUrl('');
    setNewTitle('');
    setNewPrice('');
    setNewDescription('');
  };

  const handleCsvImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const rawCsv = await file.text();
      const result = parseUpdateTasksCsv(rawCsv);
      await onBulkImportTasks(result.items, result.errors);
    } finally {
      event.target.value = '';
    }
  };

  const trimmedQuickFilter = quickFilter.trim() || undefined;
  const isRenewLoopProgressVisible =
    showLoopProgress &&
    progress.mode === 'updating' &&
    progress.totalItems > 0 &&
    progress.currentLabel.startsWith('Loop ');
  const renewLoopPercent = isRenewLoopProgressVisible
    ? Math.min(100, Math.round((progress.currentIndex / progress.totalItems) * 100))
    : 0;

  return (
    <div className="divide-y divide-slate-200 dark:divide-zinc-800">
      {/* Perbarui Cepat (Loop /marketplace/selling/renew_listings) */}
      <section
        aria-label="Perbarui Cepat (Loop)"
        className="space-y-2.5 bg-white p-3 dark:bg-zinc-900/60"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            Perbarui Cepat (Loop)
          </h3>
          <span className="truncate font-mono text-[10px] text-slate-500 dark:text-zinc-400">
            /selling/renew_listings
          </span>
        </div>

        <p className="text-[11px] leading-snug text-slate-600 dark:text-zinc-400">
          Reload halaman Perbarui Listing FB sesuai Jumlah Loop; tiap reload mengklik tombol Perbarui hingga {renewClicksPerLoop} listing.
        </p>

        <div className="grid grid-cols-3 gap-1.5">
          <div className="min-w-0 space-y-1">
            <label
              htmlFor="fb-renew-loop-count"
              className="block truncate text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              Jumlah Loop
            </label>
            <input
              id="fb-renew-loop-count"
              type="number"
              min={1}
              max={999}
              value={renewLoopCount}
              disabled={isAgentActive}
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                if (!Number.isNaN(parsed)) {
                  setRenewLoopCount(Math.min(999, Math.max(1, parsed)));
                }
              }}
              className="h-8 w-full rounded border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-900 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>

          <div className="min-w-0 space-y-1">
            <label
              htmlFor="fb-renew-clicks-per-loop"
              className="block truncate text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              Klik / Loop
            </label>
            <input
              id="fb-renew-clicks-per-loop"
              type="number"
              min={1}
              max={100}
              value={renewClicksPerLoop}
              disabled={isAgentActive}
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                if (!Number.isNaN(parsed)) {
                  setRenewClicksPerLoop(Math.min(100, Math.max(1, parsed)));
                }
              }}
              className="h-8 w-full rounded border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-900 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>

          <div className="min-w-0 space-y-1">
            <label
              htmlFor="fb-renew-loop-delay"
              className="block truncate text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              Jeda (detik)
            </label>
            <input
              id="fb-renew-loop-delay"
              type="number"
              min={1}
              max={60}
              value={renewDelaySec}
              disabled={isAgentActive}
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                if (!Number.isNaN(parsed)) {
                  setRenewDelaySec(Math.min(60, Math.max(1, parsed)));
                }
              }}
              className="h-8 w-full rounded border border-slate-200 bg-slate-50 px-2 font-mono text-xs text-slate-900 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[1, 3, 5, 10].map((preset) => {
            const active = renewLoopCount === preset;
            return (
              <button
                key={preset}
                type="button"
                disabled={isAgentActive}
                onClick={() => setRenewLoopCount(preset)}
                className={`inline-flex h-6 items-center rounded border px-2 font-mono text-[11px] font-medium transition-colors disabled:opacity-50 ${
                  active
                    ? 'border-indigo-400 bg-indigo-50 text-indigo-800 dark:border-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
                }`}
              >
                {preset}x
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            disabled={isAgentActive || isScanning}
            onClick={() => {
              setShowLoopProgress(true);
              void onRunRenewDialogLoop({
                loopCount: renewLoopCount,
                clicksPerLoop: renewClicksPerLoop,
                delaySec: renewDelaySec,
                dryRun: renewDryRun,
              });
            }}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-emerald-700 px-2 text-xs font-medium text-white hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span className="truncate">Play Loop</span>
          </button>

          <button
            type="button"
            onClick={onPauseResume}
            disabled={!isUpdaterRunning}
            aria-label={isUpdaterPaused ? 'Lanjutkan Loop Perbarui' : 'Jeda Loop Perbarui'}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
          >
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isUpdaterPaused ? 'Lanjutkan' : 'Jeda'}</span>
          </button>

          <button
            type="button"
            onClick={onStop}
            disabled={!isUpdaterRunning}
            aria-label="Stop Loop Perbarui"
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-rose-700 px-2 text-xs font-medium text-white hover:bg-rose-800 active:bg-rose-900 disabled:opacity-45"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Stop</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="fb-renew-loop-dryrun"
            className="inline-flex min-w-0 cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-zinc-300"
          >
            <input
              id="fb-renew-loop-dryrun"
              type="checkbox"
              checked={renewDryRun}
              disabled={isAgentActive}
              onChange={(e) => setRenewDryRun(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-zinc-600 dark:bg-zinc-800"
            />
            <span className="truncate">Simulasi (tanpa klik)</span>
          </label>

          <button
            type="button"
            onClick={() =>
              void onExportRenewLoopIim(
                renewLoopCount,
                renewDelaySec,
                renewClicksPerLoop,
              )
            }
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            <FileCode2 className="h-3 w-3" aria-hidden="true" />
            <span>Simpan .iim</span>
          </button>
        </div>

        {isRenewLoopProgressVisible && (
          <div className="space-y-1 pt-0.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate font-mono text-slate-700 dark:text-zinc-300">
                {progress.currentLabel}
              </span>
              <span className="shrink-0 font-mono text-emerald-700 dark:text-emerald-400">
                {progress.currentIndex}/{progress.totalItems} · ✓ {progress.succeeded}
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={renewLoopPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progres Loop Perbarui"
              className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-zinc-800"
            >
              <div
                className={`h-full transition-[width] duration-150 ${
                  progress.status === 'error'
                    ? 'bg-rose-600'
                    : progress.status === 'paused' || progress.status === 'guard_paused'
                      ? 'bg-amber-500'
                      : 'bg-emerald-600'
                }`}
                style={{ width: `${renewLoopPercent}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Aksi Cepat Listing Saya (/marketplace/you/selling) */}
      <section className="space-y-2.5 bg-white p-3 dark:bg-zinc-900/60">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            Aksi Cepat Listing Saya
          </h3>
          <span className="truncate font-mono text-[10px] text-slate-500 dark:text-zinc-400">
            /marketplace/you/selling
          </span>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="fb-selling-filter" className="sr-only">
            Filter kata kunci listing saya
          </label>
          <input
            id="fb-selling-filter"
            type="text"
            value={quickFilter}
            onChange={(e) => setQuickFilter(e.target.value)}
            placeholder="Filter kata kunci opsional (mis. ThinkPad)..."
            className="h-8 w-full rounded border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
          />

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={isAgentActive || isScanning}
              onClick={() => void onScanSelling(trimmedQuickFilter)}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-[11px] font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
            >
              <Search className="h-3 w-3" aria-hidden="true" />
              <span>{isScanning ? 'Memindai...' : 'Pindai Listing'}</span>
            </button>

            <button
              type="button"
              disabled={isAgentActive || isScanning}
              onClick={() => void onRunBulkAction('RENEW', trimmedQuickFilter)}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-600 px-2 text-[11px] font-medium text-white hover:bg-indigo-700 disabled:opacity-45"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Renew Massal (Perbarui)</span>
            </button>

            <button
              type="button"
              disabled={isAgentActive || isScanning}
              onClick={() =>
                void onRunBulkAction('DELETE_AND_RELIST', trimmedQuickFilter)
              }
              className="inline-flex h-7 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 text-[11px] font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-45 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-950"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Delete &amp; Relist (Hapus &amp; Tawarkan Ulang)</span>
            </button>
          </div>
        </div>

        {detectedListings.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <p className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">
              Listing Terdeteksi ({detectedListings.length})
            </p>
            <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-slate-50/70 dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-950/50">
              {detectedListings.map((item) => (
                <li key={item.id} className="space-y-1.5 px-2.5 py-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-900 dark:text-zinc-100">
                        {item.title}
                      </p>
                      <p className="text-[10.5px] text-slate-600 dark:text-zinc-400">
                        {item.priceText}
                        {item.statusText ? ` · ${item.statusText}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      {item.canRenew && (
                        <span className="rounded-full border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[9.5px] font-medium text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-200">
                          Bisa Renew
                        </span>
                      )}
                      {item.canDeleteAndRelist && (
                        <span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-medium text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-200">
                          Bisa Relist
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => handleQueueEditFromDetected(item)}
                      className="inline-flex h-6 items-center gap-1 rounded border border-slate-200 bg-white px-2 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                    >
                      <span>+ Antrekan Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleQueueRenewFromDetected(item)}
                      className="inline-flex h-6 items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 text-[10.5px] font-medium text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-950"
                    >
                      <span>+ Antrekan Renew</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Form Tambah Tugas Pembaruan */}
      <section className="space-y-2.5 bg-slate-50/70 p-3 dark:bg-zinc-950/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            Antrean Pembaruan Listing ({tasks.length})
          </h3>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Upload className="h-3 w-3" aria-hidden="true" />
              <span>Impor CSV Update</span>
            </button>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv,text/plain"
              onChange={(e) => void handleCsvImport(e)}
              className="hidden"
              aria-label="Impor CSV pembaruan listing"
            />
            <button
              type="button"
              onClick={() => void onClearCompletedTasks()}
              disabled={completedTaskCount === 0}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Eraser className="h-3 w-3" aria-hidden="true" />
              <span>Hapus Selesai</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => void handleAddTask(e)}
          className="space-y-2 rounded-md border border-slate-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-900/60"
        >
          {taskPrefillHint && (
            <p className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
              {taskPrefillHint}
            </p>
          )}
          {taskFormError && (
            <p role="alert" className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
              {taskFormError}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 space-y-1">
              <label
                htmlFor="fb-task-action"
                className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
              >
                Jenis Aksi
              </label>
              <select
                id="fb-task-action"
                value={action}
                onChange={(e) => {
                  setAction(e.target.value as FbUpdateActionType);
                  setTaskFormError(null);
                }}
                className="h-8 w-full rounded border border-slate-300 bg-slate-50 px-1.5 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              >
                {UPDATE_ACTION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0 space-y-1">
              <label
                htmlFor="fb-task-match"
                className="block truncate text-[11px] font-medium text-slate-700 dark:text-zinc-300"
              >
                Kata Kunci Target
              </label>
              <input
                id="fb-task-match"
                type="text"
                value={matchQuery}
                onChange={(e) => setMatchQuery(e.target.value)}
                placeholder="ThinkPad X1"
                className="h-8 w-full rounded border border-slate-300 bg-slate-50 px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="fb-task-url"
              className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              URL Listing (opsional)
            </label>
            <input
              id="fb-task-url"
              type="url"
              value={listingUrl}
              onChange={(e) => setListingUrl(e.target.value)}
              placeholder="https://www.facebook.com/marketplace/item/..."
              className="h-8 w-full rounded border border-slate-300 bg-slate-50 px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </div>

          {action === 'EDIT' && (
            <div className="space-y-2 border-t border-slate-200 pt-2 dark:border-zinc-800">
              <div className="grid grid-cols-2 gap-2">
                <div className="min-w-0 space-y-1">
                  <label
                    htmlFor="fb-task-new-title"
                    className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                  >
                    Judul Baru
                  </label>
                  <input
                    id="fb-task-new-title"
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Opsional"
                    className="h-8 w-full rounded border border-slate-300 bg-slate-50 px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>

                <div className="min-w-0 space-y-1">
                  <label
                    htmlFor="fb-task-new-price"
                    className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                  >
                    Harga Baru
                  </label>
                  <input
                    ref={newPriceInputRef}
                    id="fb-task-new-price"
                    type="text"
                    inputMode="numeric"
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    placeholder="9250000"
                    className="h-8 w-full rounded border border-slate-300 bg-slate-50 px-2 font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="fb-task-new-desc"
                  className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                >
                  Deskripsi Baru
                </label>
                <textarea
                  id="fb-task-new-desc"
                  rows={2}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Opsional: deskripsi pembaruan..."
                  className="w-full rounded border border-slate-300 bg-slate-50 p-1.5 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            className="inline-flex h-7 w-full items-center justify-center gap-1 rounded bg-indigo-600 px-3 text-[11px] font-medium text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tambah Tugas</span>
          </button>
        </form>

        {/* Kontrol Agen Pembaruan */}
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={onStartTasks}
            disabled={runnableTaskCount === 0 || isAgentActive}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-emerald-700 px-2 text-xs font-medium text-white hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span className="truncate">Mulai Update</span>
          </button>

          <button
            type="button"
            onClick={onPauseResume}
            disabled={!isUpdaterRunning}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
          >
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isUpdaterPaused ? 'Lanjutkan' : 'Jeda'}</span>
          </button>

          <button
            type="button"
            onClick={onStop}
            disabled={!isUpdaterRunning}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-rose-700 px-2 text-xs font-medium text-white hover:bg-rose-800 active:bg-rose-900 disabled:opacity-45"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Stop</span>
          </button>
        </div>

        {/* Daftar Antrean Tugas */}
        {tasks.length === 0 ? (
          <p className="rounded border border-dashed border-slate-300 bg-white p-3 text-center text-xs text-slate-600 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-400">
            Antrean pembaruan kosong. Tambah tugas di atas atau pindai listing Anda.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900/60">
            {tasks.map((task) => {
              const statusMeta = UPDATE_STATUS_META[task.status];
              return (
                <li key={task.id} className="space-y-1 px-2.5 py-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800 dark:bg-zinc-800 dark:text-zinc-200">
                          {UPDATE_ACTION_SHORT_LABELS[task.action]}
                        </span>
                        <p className="truncate text-xs font-medium text-slate-900 dark:text-zinc-100">
                          {task.matchQuery || task.listingUrl || '(Semua listing)'}
                        </p>
                      </div>

                      {(task.newTitle || task.newPrice) && (
                        <p className="mt-0.5 truncate text-[10.5px] text-slate-600 dark:text-zinc-400">
                          {task.newTitle ? `Judul: ${task.newTitle}` : ''}
                          {task.newTitle && task.newPrice ? ' · ' : ''}
                          {task.newPrice ? `Harga: Rp ${task.newPrice}` : ''}
                        </p>
                      )}
                    </div>

                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusMeta.classes}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>

                  {task.lastError && task.status === 'failed' && (
                    <p className="text-[10.5px] break-words text-rose-700 dark:text-rose-400">
                      {task.lastError}
                    </p>
                  )}

                  <div className="flex items-center gap-1 pt-0.5">
                    {task.status !== 'pending' && (
                      <button
                        type="button"
                        onClick={() => void onResetTask(task.id)}
                        aria-label={`Reset tugas ${task.matchQuery || task.id}`}
                        className="inline-flex h-6 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                      >
                        <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void onDeleteTask(task.id)}
                      aria-label={`Hapus tugas ${task.matchQuery || task.id}`}
                      className="inline-flex h-6 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 text-[10.5px] font-medium text-rose-700 hover:bg-rose-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-rose-300 dark:hover:bg-rose-950/60"
                    >
                      <Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

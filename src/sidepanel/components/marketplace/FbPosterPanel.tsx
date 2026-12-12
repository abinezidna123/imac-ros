import {
  Download,
  FileCode2,
  Image as ImageIcon,
  Link as LinkIcon,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { type ChangeEvent, useRef, useState } from 'react';
import {
  formatListingsToCsv,
  parseListingsCsv,
} from '../../../modules/fb-marketplace';
import type {
  FbAgentProgress,
  FbAgentSettings,
  FbMarketplaceListingDraft,
} from '../../../shared/fb-marketplace';
import type {
  FbListingCreateInput,
  FbListingUpdatePatch,
} from '../../../shared/fb-storage';
import { downloadTextFile } from '../../utils/csv-export';
import { FbListingForm } from './FbListingForm';
import { POSTING_STATUS_META, formatRupiah } from './types';

export interface FbPosterPanelProps {
  listings: FbMarketplaceListingDraft[];
  settings: FbAgentSettings;
  progress: FbAgentProgress;
  isAgentActive: boolean;
  onCreateListing: (input: FbListingCreateInput) => Promise<void>;
  onUpdateListing: (id: string, patch: FbListingUpdatePatch) => Promise<void>;
  onDeleteListing: (draft: FbMarketplaceListingDraft) => Promise<void>;
  onBulkImportListings: (
    items: FbListingCreateInput[],
    parseErrors: string[],
  ) => Promise<void>;
  onExportIim: (draft: FbMarketplaceListingDraft) => Promise<void>;
  onToggleDryRun: (dryRun: boolean) => Promise<void>;
  onToggleCaptureLink: (capture: boolean) => Promise<void>;
  onStartPosting: () => void;
  onPauseResume: () => void;
  onStop: () => void;
}

export function FbPosterPanel({
  listings,
  settings,
  progress,
  isAgentActive,
  onCreateListing,
  onUpdateListing,
  onDeleteListing,
  onBulkImportListings,
  onExportIim,
  onToggleDryRun,
  onToggleCaptureLink,
  onStartPosting,
  onPauseResume,
  onStop,
}: FbPosterPanelProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const editingDraft = editingId
    ? listings.find((item) => item.id === editingId) ?? null
    : null;

  const pendingCount = listings.filter((item) => item.status === 'pending').length;
  const runnableCount = listings.filter(
    (item) => item.status === 'pending' || item.status === 'failed',
  ).length;
  const isPosterRunning = progress.mode === 'posting' && isAgentActive;
  const isPosterPaused =
    progress.mode === 'posting' && progress.status === 'paused';

  const openCreateForm = () => {
    if (formOpen && editingId === null) {
      setFormOpen(false);
      return;
    }
    setEditingId(null);
    setFormOpen(true);
  };

  const openEditForm = (draft: FbMarketplaceListingDraft) => {
    setEditingId(draft.id);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
  };

  const handleDelete = async (draft: FbMarketplaceListingDraft) => {
    await onDeleteListing(draft);
    if (editingId === draft.id) {
      closeForm();
    }
  };

  const handleCsvImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const rawCsv = await file.text();
      const result = parseListingsCsv(rawCsv);
      await onBulkImportListings(result.items, result.errors);
    } finally {
      event.target.value = '';
    }
  };

  const handleCsvExport = () => {
    if (listings.length === 0) {
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`fb-listings-${stamp}.csv`, formatListingsToCsv(listings));
  };

  return (
    <div className="divide-y divide-slate-200 dark:divide-zinc-800">
      {/* Toolbar & Kontrol Agen Posting */}
      <section className="space-y-2.5 bg-white p-3 dark:bg-zinc-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-600 px-2.5 text-[11px] font-medium text-white hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tambah Listing</span>
            </button>

            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Impor CSV</span>
            </button>

            <button
              type="button"
              onClick={handleCsvExport}
              disabled={listings.length === 0}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ekspor CSV</span>
            </button>

            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv,text/plain"
              onChange={(e) => void handleCsvImport(e)}
              className="hidden"
              aria-label="Impor file CSV listing"
            />
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={settings.dryRun}
            aria-label="Mode Dry-Run (Review dulu)"
            onClick={() => void onToggleDryRun(!settings.dryRun)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
              settings.dryRun
                ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-200'
                : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-200'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                settings.dryRun ? 'bg-amber-600 dark:bg-amber-400' : 'bg-emerald-600 dark:bg-emerald-400'
              }`}
              aria-hidden="true"
            />
            <span>{settings.dryRun ? 'Dry-Run: Review dulu' : 'Auto-Publish'}</span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={settings.capturePublishedLink ?? false}
            aria-label="Simpan link listing otomatis"
            onClick={() =>
              void onToggleCaptureLink(!(settings.capturePublishedLink ?? false))
            }
            className={`inline-flex h-7 items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition-colors ${
              settings.capturePublishedLink
                ? 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-200'
                : 'border-slate-300 bg-white text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400'
            }`}
          >
            <LinkIcon className="h-3 w-3" aria-hidden="true" />
            <span>Simpan link</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={onStartPosting}
            disabled={runnableCount === 0 || isAgentActive}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-emerald-700 px-2 text-xs font-medium text-white hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span className="truncate">Mulai Posting</span>
          </button>

          <button
            type="button"
            onClick={onPauseResume}
            disabled={!isPosterRunning}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
          >
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isPosterPaused ? 'Lanjutkan' : 'Jeda'}</span>
          </button>

          <button
            type="button"
            onClick={onStop}
            disabled={!isPosterRunning}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-md bg-rose-700 px-2 text-xs font-medium text-white hover:bg-rose-800 active:bg-rose-900 disabled:opacity-45"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Stop</span>
          </button>
        </div>
      </section>

      {/* Collapsible Tambah / Edit Listing Form */}
      {formOpen && (
        <FbListingForm
          editingDraft={editingDraft}
          onCreateListing={onCreateListing}
          onUpdateListing={onUpdateListing}
          onClose={closeForm}
        />
      )}

      {/* Antrean Posting */}
      <section className="bg-slate-50/70 p-3 dark:bg-zinc-950/60">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            Antrean Posting ({listings.length})
          </h3>
          <span className="font-mono text-[10.5px] text-slate-600 dark:text-zinc-400">
            {pendingCount} pending
          </span>
        </div>

        {listings.length === 0 ? (
          <p className="rounded border border-dashed border-slate-300 bg-white p-3 text-center text-xs text-slate-600 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-400">
            Belum ada draf listing. Klik Tambah Listing atau Impor CSV untuk memulai.
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900/60">
            {listings.map((draft) => {
              const statusMeta = POSTING_STATUS_META[draft.status];
              return (
                <li key={draft.id} className="space-y-1.5 px-2.5 py-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-900 dark:text-zinc-100">
                        {draft.title}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-zinc-400">
                        <span className="font-mono font-medium text-slate-800 dark:text-zinc-200">
                          {formatRupiah(draft.price)}
                        </span>
                        {draft.location && (
                          <span className="truncate">{draft.location}</span>
                        )}
                        <span className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.2 text-[10px] text-slate-700 dark:bg-zinc-800 dark:text-zinc-300">
                          <ImageIcon className="h-2.5 w-2.5" aria-hidden="true" />
                          <span>{draft.photoIds.length} foto</span>
                        </span>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${statusMeta.classes}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>

                  {draft.lastError && draft.status === 'failed' && (
                    <p className="text-[10.5px] break-words text-rose-700 dark:text-rose-400">
                      {draft.lastError}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => openEditForm(draft)}
                      aria-label={`Edit ${draft.title}`}
                      className="inline-flex h-6 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                    >
                      <Pencil className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void onExportIim(draft)}
                      aria-label={`Ekspor ke .iim ${draft.title}`}
                      className="inline-flex h-6 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 text-[10.5px] font-medium text-indigo-700 hover:bg-indigo-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
                    >
                      <FileCode2 className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>Ekspor .iim</span>
                    </button>

                    {draft.status !== 'pending' && (
                      <button
                        type="button"
                        onClick={() =>
                          void onUpdateListing(draft.id, {
                            status: 'pending',
                            lastError: undefined,
                          })
                        }
                        aria-label={`Reset ke Pending ${draft.title}`}
                        className="inline-flex h-6 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 text-[10.5px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                      >
                        <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleDelete(draft)}
                      aria-label={`Hapus ${draft.title}`}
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

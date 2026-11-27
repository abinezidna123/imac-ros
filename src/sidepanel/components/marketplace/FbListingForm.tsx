import { Image as ImageIcon, X } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import type {
  FbListingAvailability,
  FbListingCondition,
  FbMarketplaceListingDraft,
  FbPhotoPayload,
} from '../../../shared/fb-marketplace';
import type {
  FbListingCreateInput,
  FbListingUpdatePatch,
} from '../../../shared/fb-storage';
import {
  deletePhotoPayload,
  fileToPhotoPayload,
  getPhotoPayloads,
  savePhotoPayload,
} from '../../../shared/media-store';
import {
  AVAILABILITY_OPTIONS,
  CATEGORY_SUGGESTIONS,
  CONDITION_OPTIONS,
} from './types';

export interface FbListingFormProps {
  editingDraft: FbMarketplaceListingDraft | null;
  onCreateListing: (input: FbListingCreateInput) => Promise<void>;
  onUpdateListing: (id: string, patch: FbListingUpdatePatch) => Promise<void>;
  onClose: () => void;
}

interface ListingFormState {
  title: string;
  price: string;
  category: string;
  condition: FbListingCondition;
  description: string;
  location: string;
  tagsText: string;
  sku: string;
  availability: FbListingAvailability;
  photoIds: string[];
}

function toInitialFormState(
  draft: FbMarketplaceListingDraft | null,
): ListingFormState {
  if (!draft) {
    return {
      title: '',
      price: '',
      category: 'Elektronik & Komputer',
      condition: 'NEW',
      description: '',
      location: '',
      tagsText: '',
      sku: '',
      availability: 'SINGLE',
      photoIds: [],
    };
  }
  return {
    title: draft.title,
    price: draft.price,
    category: draft.category,
    condition: draft.condition,
    description: draft.description,
    location: draft.location,
    tagsText: draft.tags.join(', '),
    sku: draft.sku ?? '',
    availability: draft.availability,
    photoIds: [...draft.photoIds],
  };
}

export function FbListingForm({
  editingDraft,
  onCreateListing,
  onUpdateListing,
  onClose,
}: FbListingFormProps) {
  const [form, setForm] = useState<ListingFormState>(() =>
    toInitialFormState(editingDraft),
  );
  const [photoPreviews, setPhotoPreviews] = useState<FbPhotoPayload[]>([]);
  const [sessionUploadedIds, setSessionUploadedIds] = useState<string[]>([]);
  const [removedExistingPhotoIds, setRemovedExistingPhotoIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setForm(toInitialFormState(editingDraft));
    setSessionUploadedIds([]);
    setRemovedExistingPhotoIds([]);
    setFormError(null);
  }, [editingDraft]);

  useEffect(() => {
    let active = true;
    if (form.photoIds.length === 0) {
      setPhotoPreviews([]);
      return;
    }
    void getPhotoPayloads(form.photoIds).then((loaded) => {
      if (active) {
        setPhotoPreviews(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, [form.photoIds]);

  const handleCancel = async () => {
    if (sessionUploadedIds.length > 0) {
      await Promise.all(
        sessionUploadedIds.map((id) => deletePhotoPayload(id).catch(() => undefined)),
      );
    }
    onClose();
  };

  const handlePhotoFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;
    setFormError(null);
    try {
      const uploadedIds: string[] = [];
      for (const file of files) {
        const payload = await fileToPhotoPayload(file);
        await savePhotoPayload(payload);
        uploadedIds.push(payload.id);
      }
      setSessionUploadedIds((prev) => [...prev, ...uploadedIds]);
      setForm((prev) => ({
        ...prev,
        photoIds: [...prev.photoIds, ...uploadedIds],
      }));
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      event.target.value = '';
    }
  };

  const handleRemovePhoto = (photoId: string) => {
    setForm((prev) => ({
      ...prev,
      photoIds: prev.photoIds.filter((id) => id !== photoId),
    }));
    if (sessionUploadedIds.includes(photoId)) {
      setSessionUploadedIds((prev) => prev.filter((id) => id !== photoId));
      void deletePhotoPayload(photoId).catch(() => undefined);
    } else {
      setRemovedExistingPhotoIds((prev) =>
        prev.includes(photoId) ? prev : [...prev, photoId],
      );
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const title = form.title.trim();
    if (!title) {
      setFormError('Judul listing wajib diisi.');
      return;
    }

    const tags = form.tagsText
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);

    setIsSaving(true);
    try {
      if (editingDraft) {
        await onUpdateListing(editingDraft.id, {
          title,
          price: form.price.trim() || '0',
          category: form.category.trim() || 'Lainnya',
          condition: form.condition,
          description: form.description,
          location: form.location.trim(),
          tags,
          sku: form.sku.trim(),
          availability: form.availability,
          photoIds: form.photoIds,
        });
        if (removedExistingPhotoIds.length > 0) {
          await Promise.all(
            removedExistingPhotoIds.map((id) =>
              deletePhotoPayload(id).catch(() => undefined),
            ),
          );
        }
      } else {
        await onCreateListing({
          title,
          price: form.price.trim() || '0',
          category: form.category.trim() || 'Lainnya',
          condition: form.condition,
          description: form.description,
          location: form.location.trim(),
          tags,
          sku: form.sku.trim() || undefined,
          availability: form.availability,
          photoIds: form.photoIds,
        });
      }
      onClose();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="bg-indigo-50/50 p-3 dark:bg-indigo-950/20">
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-zinc-100">
            {editingDraft ? 'Edit Listing' : 'Tambah Listing Baru'}
          </h3>
          <button
            type="button"
            onClick={() => void handleCancel()}
            aria-label="Tutup form listing"
            className="rounded p-0.5 text-slate-600 hover:bg-slate-200 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {formError && (
          <p role="alert" className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
            {formError}
          </p>
        )}

        <div className="space-y-1">
          <label
            htmlFor="fb-draft-title"
            className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
          >
            Judul
          </label>
          <input
            id="fb-draft-title"
            type="text"
            value={form.title}
            onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
            placeholder="Contoh: MacBook Air M2 2022 8/256GB Mulus"
            className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0 space-y-1">
            <label
              htmlFor="fb-draft-price"
              className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              Harga (Rp)
            </label>
            <input
              id="fb-draft-price"
              type="text"
              inputMode="numeric"
              value={form.price}
              onChange={(e) => setForm((p) => ({ ...p, price: e.target.value }))}
              placeholder="9850000"
              className="h-8 w-full rounded border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>

          <div className="min-w-0 space-y-1">
            <label
              htmlFor="fb-draft-condition"
              className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              Kondisi
            </label>
            <select
              id="fb-draft-condition"
              value={form.condition}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  condition: e.target.value as FbListingCondition,
                }))
              }
              className="h-8 w-full rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            >
              {CONDITION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0 space-y-1">
            <label
              htmlFor="fb-draft-category"
              className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              Kategori
            </label>
            <input
              id="fb-draft-category"
              type="text"
              list="fb-category-list"
              value={form.category}
              onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
              className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
            <datalist id="fb-category-list">
              {CATEGORY_SUGGESTIONS.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
          </div>

          <div className="min-w-0 space-y-1">
            <label
              htmlFor="fb-draft-location"
              className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              Lokasi
            </label>
            <input
              id="fb-draft-location"
              type="text"
              value={form.location}
              onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
              placeholder="Jakarta Selatan"
              className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="min-w-0 space-y-1">
            <label
              htmlFor="fb-draft-availability"
              className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              Ketersediaan
            </label>
            <select
              id="fb-draft-availability"
              value={form.availability}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  availability: e.target.value as FbListingAvailability,
                }))
              }
              className="h-8 w-full rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            >
              {AVAILABILITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0 space-y-1">
            <label
              htmlFor="fb-draft-tags"
              className="block truncate text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              Tag (dipisah koma)
            </label>
            <input
              id="fb-draft-tags"
              type="text"
              value={form.tagsText}
              onChange={(e) => setForm((p) => ({ ...p, tagsText: e.target.value }))}
              placeholder="laptop, kerja, mulus"
              className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="fb-draft-description"
            className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
          >
            Deskripsi
          </label>
          <textarea
            id="fb-draft-description"
            rows={3}
            value={form.description}
            onChange={(e) =>
              setForm((p) => ({ ...p, description: e.target.value }))
            }
            placeholder="Spesifikasi, kondisi barang, lokasi COD..."
            className="w-full rounded border border-slate-300 bg-white p-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        </div>

        {/* Lampirkan Foto */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="fb-draft-photos"
              className="text-[11px] font-medium text-slate-700 dark:text-zinc-300"
            >
              Lampirkan Foto ({form.photoIds.length})
            </label>
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              className="inline-flex h-6 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-[10.5px] font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ImageIcon className="h-3 w-3" aria-hidden="true" />
              <span>Pilih Foto</span>
            </button>
            <input
              ref={photoInputRef}
              id="fb-draft-photos"
              type="file"
              multiple
              accept="image/*"
              onChange={(e) => void handlePhotoFiles(e)}
              className="sr-only"
            />
          </div>

          {photoPreviews.length > 0 && (
            <div className="sp-scroll flex gap-2 overflow-x-auto py-1">
              {photoPreviews.map((photo) => (
                <div
                  key={photo.id}
                  className="relative h-14 w-14 shrink-0 overflow-hidden rounded border border-slate-300 bg-white dark:border-zinc-700 dark:bg-zinc-900"
                >
                  <img
                    src={photo.dataUrl}
                    alt={photo.name}
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemovePhoto(photo.id)}
                    aria-label={`Hapus foto ${photo.name}`}
                    className="absolute top-0.5 right-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-slate-900/80 text-white hover:bg-rose-700"
                  >
                    <X className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => void handleCancel()}
            className="h-7 rounded border border-slate-300 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="h-7 rounded bg-indigo-600 px-3 text-[11px] font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {editingDraft ? 'Simpan Perubahan' : 'Simpan Listing'}
          </button>
        </div>
      </form>
    </section>
  );
}

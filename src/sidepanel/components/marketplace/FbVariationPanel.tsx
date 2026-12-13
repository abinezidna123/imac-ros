import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Image as ImageIcon,
  KeyRound,
  Layers,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  filterLocationsByQuery,
  formatLocationsToCsv,
  generateListingVariations,
  generateVariationsWithAi,
  mergeLocationSuggestions,
  parseVariationLines,
  validateManualLocations,
} from '../../../modules/fb-marketplace';
import type {
  FbListingAvailability,
  FbListingCondition,
  FbLocationSuggestion,
  FbMarketplaceListingDraft,
  FbPhotoPayload,
} from '../../../shared/fb-marketplace';
import type { FbListingCreateInput } from '../../../shared/fb-storage';
import {
  fileToPhotoPayload,
  getPhotoPayloads,
  savePhotoPayload,
} from '../../../shared/media-store';
import { generateCoverVariants } from '../../utils/cover-variants';
import {
  DEFAULT_AI_SETTINGS,
  loadAiSettings,
  saveAiSettings,
  toAiConfig,
  type AiSettings,
} from '../../utils/ai-settings';
import { downloadTextFile } from '../../utils/csv-export';
import {
  AVAILABILITY_OPTIONS,
  CATEGORY_SUGGESTIONS,
  CONDITION_OPTIONS,
} from './types';

export interface FbVariationPanelProps {
  listings: FbMarketplaceListingDraft[];
  onAddListings: (items: FbListingCreateInput[]) => Promise<void>;
  /**
   * Scrapes FB-registered locations for a keyword from the create-item page.
   * `context` fills the form's title/price/category when empty so FB reveals
   * the Location field (it only appears after those are set).
   */
  onSearchLocations?: (
    query: string,
    context?: { title?: string; price?: string; category?: string },
  ) => Promise<FbLocationSuggestion[]>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const MAX_POOL_PHOTOS = 30;

function splitCsvInput(raw: string): string[] {
  return raw
    .split(/[,;|]/)
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

function appendUniqueLines(existingRaw: string, added: string[]): string {
  const existing = parseVariationLines(existingRaw);
  const keys = new Set(existing.map((line) => line.toLowerCase()));
  const next = [...existing];
  for (const line of added) {
    const cleaned = line.trim();
    if (cleaned && !keys.has(cleaned.toLowerCase())) {
      next.push(cleaned);
      keys.add(cleaned.toLowerCase());
    }
  }
  return next.join('\n');
}

export function FbVariationPanel({
  listings,
  onAddListings,
  onSearchLocations,
  onNotify,
}: FbVariationPanelProps) {
  const [baseId, setBaseId] = useState('');

  const [titlePatterns, setTitlePatterns] = useState('');
  const [descriptionTemplates, setDescriptionTemplates] = useState('');
  const [locations, setLocations] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState('Lain-lain');
  const [condition, setCondition] = useState<FbListingCondition>('NEW');
  const [availability, setAvailability] =
    useState<FbListingAvailability>('SINGLE');
  const [tags, setTags] = useState('');
  const [targetGroups, setTargetGroups] = useState('');
  const [skuPrefix, setSkuPrefix] = useState('');
  const [count, setCount] = useState('5');

  const [covers, setCovers] = useState<FbPhotoPayload[]>([]);
  const [gallery, setGallery] = useState<FbPhotoPayload[]>([]);
  const [coverBaseId, setCoverBaseId] = useState('');
  const [variantCount, setVariantCount] = useState('3');

  const [preview, setPreview] = useState<FbListingCreateInput[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isWorking, setIsWorking] = useState(false);

  // Location scrape (FB-registered locations recap)
  const [locKeyword, setLocKeyword] = useState('');
  const [scrapedLocations, setScrapedLocations] = useState<FbLocationSuggestion[]>([]);
  const [selectedLocLabels, setSelectedLocLabels] = useState<string[]>([]);
  const [isScraping, setIsScraping] = useState(false);

  // Optional AI (OpenAI-compatible). Empty key = local server without auth.
  const [aiSettings, setAiSettings] = useState<AiSettings>({ ...DEFAULT_AI_SETTINGS });
  const [aiTopic, setAiTopic] = useState('');
  const [aiCount, setAiCount] = useState('5');
  const [isAiWorking, setIsAiWorking] = useState(false);
  const [showAiKey, setShowAiKey] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadAiSettings().then((loaded) => {
      if (!cancelled) setAiSettings(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const updateAiSettings = (patch: Partial<AiSettings>) => {
    setAiSettings((prev) => {
      const next = { ...prev, ...patch };
      void saveAiSettings(next);
      return next;
    });
  };

  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const coverPreviewById = useMemo(() => {
    const map = new Map<string, string>();
    for (const photo of covers) {
      map.set(photo.id, photo.dataUrl);
    }
    return map;
  }, [covers]);

  const manualLocationCheck = useMemo(() => {
    if (scrapedLocations.length === 0) return null;
    return validateManualLocations(
      parseVariationLines(locations),
      scrapedLocations,
    );
  }, [locations, scrapedLocations]);

  const toggleScrapedLocation = (label: string, checked: boolean) => {
    setSelectedLocLabels((prev) =>
      checked ? [...prev, label] : prev.filter((item) => item !== label),
    );
  };

  const handleScrapeLocations = async () => {
    const keyword = locKeyword.trim();
    if (!keyword) {
      onNotify('Ketik kata kunci lokasi dulu, misal: bogor.', 'error');
      return;
    }
    if (!onSearchLocations) {
      onNotify('Scrape lokasi hanya tersedia dari tab Market.', 'error');
      return;
    }
    setIsScraping(true);
    try {
      // Short throwaway values let FB reveal the Location field; the scrape
      // clears them again afterwards.
      const raw = await onSearchLocations(keyword, {
        title: 'judul tes',
        price: 'Rp 900',
        category: 'Lain-Lain',
      });
      const filtered = filterLocationsByQuery(raw, keyword);
      if (filtered.length === 0) {
        onNotify(
          `Tidak ada lokasi terdaftar di FB yang mengandung "${keyword}".`,
          'error',
        );
        return;
      }
      setScrapedLocations((prev) => mergeLocationSuggestions(prev, filtered));
      setSelectedLocLabels((prev) => {
        const merged = mergeLocationSuggestions(
          prev.map((label) => ({ label, rawText: label })),
          filtered,
        );
        return merged.map((item) => item.label);
      });
      onNotify(
        `Ditemukan ${filtered.length} lokasi terdaftar untuk "${keyword}".`,
        'success',
      );
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Scrape lokasi gagal.',
        'error',
      );
    } finally {
      setIsScraping(false);
    }
  };

  const handleUseScrapedAsTargets = () => {
    const chosen = scrapedLocations.filter((loc) =>
      selectedLocLabels.includes(loc.label),
    );
    if (chosen.length === 0) {
      onNotify('Centang minimal satu lokasi hasil scrape.', 'error');
      return;
    }
    setLocations((prev) => {
      const existing = parseVariationLines(prev);
      const keys = new Set(existing.map((item) => item.toLowerCase()));
      const next = [...existing];
      for (const loc of chosen) {
        if (!keys.has(loc.label.toLowerCase())) {
          next.push(loc.label);
          keys.add(loc.label.toLowerCase());
        }
      }
      return next.join('\n');
    });
    onNotify(
      `${chosen.length} lokasi terdaftar ditambahkan ke Target Lokasi. Lokasi ini ikut terbawa saat Ekspor CSV.`,
      'success',
    );
  };

  const handleDownloadLocationsCsv = () => {
    const chosen = scrapedLocations.filter((loc) =>
      selectedLocLabels.includes(loc.label),
    );
    if (chosen.length === 0) {
      onNotify('Centang minimal satu lokasi untuk diunduh.', 'error');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    const slug = locKeyword.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'hasil';
    downloadTextFile(
      `fb-lokasi-${slug}-${stamp}.csv`,
      formatLocationsToCsv(chosen, locKeyword.trim()),
    );
    onNotify(`CSV ${chosen.length} lokasi disimpan.`, 'success');
  };

  const handleAiGenerate = async () => {
    const topic =
      aiTopic.trim() || parseVariationLines(titlePatterns)[0]?.trim() || '';
    if (!topic) {
      onNotify('Isi Topik iklan AI (atau pilih template listing) dulu.', 'error');
      return;
    }
    setIsAiWorking(true);
    try {
      const result = await generateVariationsWithAi(
        toAiConfig(aiSettings, {
          topic,
          count: Number(aiCount) || 5,
          price,
          category,
          locations: parseVariationLines(locations),
        }),
      );
      if (result.titles.length > 0) {
        setTitlePatterns((prev) => appendUniqueLines(prev, result.titles));
      }
      if (result.descriptions.length > 0) {
        setDescriptionTemplates((prev) =>
          appendUniqueLines(prev, result.descriptions),
        );
      }
      onNotify(
        `AI membuat ${result.titles.length} judul dan ${result.descriptions.length} deskripsi. Periksa di kotak pola judul/deskripsi, lalu Buat Variasi.`,
        'success',
      );
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'AI gagal membuat variasi.',
        'error',
      );
    } finally {
      setIsAiWorking(false);
    }
  };

  const applyTemplate = async (id: string) => {
    setBaseId(id);
    const draft = listings.find((item) => item.id === id);
    if (!draft) {
      return;
    }
    setTitlePatterns(draft.title);
    setAiTopic(draft.title);
    setDescriptionTemplates(draft.description);
    setLocations((prev) => prev || draft.location);
    setPrice(draft.price);
    setCategory(draft.category);
    setCondition(draft.condition);
    setAvailability(draft.availability);
    setTags(draft.tags.join(', '));
    setTargetGroups((draft.targetGroups ?? []).join(', '));
    setSkuPrefix(draft.sku ?? '');

    if (draft.photoIds.length > 0) {
      const payloads = await getPhotoPayloads(draft.photoIds);
      if (payloads.length > 0) {
        setCovers([payloads[0]]);
        setGallery(payloads.slice(1));
        setCoverBaseId(payloads[0].id);
      }
    }
    onNotify('Template diambil dari listing terpilih.', 'success');
  };

  const handlePhotoUpload = async (
    event: ChangeEvent<HTMLInputElement>,
    target: 'cover' | 'gallery',
  ) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) {
      return;
    }
    setIsWorking(true);
    try {
      const added: FbPhotoPayload[] = [];
      for (const file of files) {
        const payload = await fileToPhotoPayload(file);
        await savePhotoPayload(payload);
        added.push(payload);
      }
      if (target === 'cover') {
        setCovers((prev) => [...prev, ...added].slice(0, MAX_POOL_PHOTOS));
        if (!coverBaseId && added[0]) {
          setCoverBaseId(added[0].id);
        }
      } else {
        setGallery((prev) => [...prev, ...added].slice(0, MAX_POOL_PHOTOS));
      }
      onNotify(`${added.length} foto ditambahkan ke ${target === 'cover' ? 'cover' : 'galeri'}.`, 'success');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Gagal menambahkan foto.',
        'error',
      );
    } finally {
      setIsWorking(false);
      event.target.value = '';
    }
  };

  const removePhoto = async (id: string, target: 'cover' | 'gallery') => {
    if (target === 'cover') {
      setCovers((prev) => prev.filter((photo) => photo.id !== id));
      if (coverBaseId === id) {
        setCoverBaseId('');
      }
    } else {
      setGallery((prev) => prev.filter((photo) => photo.id !== id));
    }
  };

  const handleGenerateCovers = async () => {
    const base = covers.find((photo) => photo.id === coverBaseId);
    if (!base) {
      onNotify('Pilih satu foto cover sebagai dasar variasi.', 'error');
      return;
    }
    setIsWorking(true);
    try {
      const variants = await generateCoverVariants(
        base,
        Math.min(20, Math.max(1, Number(variantCount) || 1)),
      );
      for (const variant of variants) {
        await savePhotoPayload(variant);
      }
      setCovers((prev) => [...prev, ...variants].slice(0, MAX_POOL_PHOTOS));
      onNotify(`${variants.length} variasi cover unik dibuat dari "${base.name}".`, 'success');
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Gagal membuat variasi cover.',
        'error',
      );
    } finally {
      setIsWorking(false);
    }
  };

  const handleGenerate = async () => {
    const config = {
      count: Number(count) || 0,
      price,
      category,
      condition,
      availability,
      tags: splitCsvInput(tags),
      targetGroups: splitCsvInput(targetGroups),
      skuPrefix,
      titlePatterns: parseVariationLines(titlePatterns),
      descriptionTemplates: parseVariationLines(descriptionTemplates),
      locations: parseVariationLines(locations),
      photos: {
        coverPhotoIds: covers.map((photo) => photo.id),
        galleryPhotoIds: gallery.map((photo) => photo.id),
      },
    };

    const result = generateListingVariations(config);
    setWarnings(result.warnings);
    if (result.items.length === 0) {
      onNotify(result.warnings[0] ?? 'Tidak ada variasi yang dibuat.', 'error');
      return;
    }

    setIsWorking(true);
    try {
      await onAddListings(result.items);
      setPreview(result.items);
      onNotify(
        `Berhasil menambahkan ${result.items.length} variasi ke antrean posting.`,
        'success',
      );
    } catch (error) {
      onNotify(
        error instanceof Error ? error.message : 'Gagal menambahkan variasi.',
        'error',
      );
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <div className="divide-y divide-slate-200 dark:divide-zinc-800">
      <section className="space-y-2.5 bg-white p-3 dark:bg-zinc-900/60">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
              <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              Generator Variasi Listing
            </h3>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-zinc-400">
              Buat banyak judul, deskripsi, lokasi, dan cover unik dari satu template.
            </p>
          </div>
          <Layers className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
            Ambil template dari listing
          </span>
          <select
            value={baseId}
            onChange={(event) => void applyTemplate(event.target.value)}
            className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
          >
            <option value="">— Pilih listing sebagai dasar —</option>
            {listings.map((draft) => (
              <option key={draft.id} value={draft.id}>
                {draft.title}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">Harga (Rp)</span>
            <input
              type="text"
              inputMode="numeric"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder="590000000"
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">Jumlah variasi</span>
            <input
              type="number"
              min={1}
              max={100}
              value={count}
              onChange={(event) => setCount(event.target.value)}
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">Kategori</span>
            <input
              type="text"
              list="fb-variation-categories"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
            <datalist id="fb-variation-categories">
              {CATEGORY_SUGGESTIONS.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">Kondisi</span>
            <select
              value={condition}
              onChange={(event) => setCondition(event.target.value as FbListingCondition)}
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              {CONDITION_OPTIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">Ketersediaan</span>
            <select
              value={availability}
              onChange={(event) => setAvailability(event.target.value as FbListingAvailability)}
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            >
              {AVAILABILITY_OPTIONS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">Prefix SKU</span>
            <input
              type="text"
              value={skuPrefix}
              onChange={(event) => setSkuPrefix(event.target.value)}
              placeholder="RUMAH-PWT"
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
            Pola judul <span className="font-normal text-slate-500 dark:text-zinc-500">(satu per baris · token {'{n}'} {'{kota}'})</span>
          </span>
          <textarea
            value={titlePatterns}
            onChange={(event) => setTitlePatterns(event.target.value)}
            rows={4}
            placeholder={'Rumah Minimalis di {kota} #1\nJual Cepat Rumah {kota} Siap Huni\nRumah Strategis {kota} Harga Nego'}
            className="w-full rounded-md border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
            Variasi deskripsi <span className="font-normal text-slate-500 dark:text-zinc-500">(token {'{judul}'} {'{lokasi}'} {'{harga}'})</span>
          </span>
          <textarea
            value={descriptionTemplates}
            onChange={(event) => setDescriptionTemplates(event.target.value)}
            rows={4}
            placeholder={'{judul}. Lokasi strategis di {lokasi}, harga {harga}. Cocok untuk keluarga.'}
            className="w-full rounded-md border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
            Target lokasi <span className="font-normal text-slate-500 dark:text-zinc-500">(satu per baris)</span>
          </span>
          <textarea
            value={locations}
            onChange={(event) => setLocations(event.target.value)}
            rows={3}
            placeholder={'Purwokerto Kota\nPurwokerto Utara\nBanyumas'}
            className="w-full rounded-md border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
          />
        </label>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">Tags</span>
            <input
              type="text"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="rumah, purwokerto"
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">Grup FB</span>
            <input
              type="text"
              value={targetGroups}
              onChange={(event) => setTargetGroups(event.target.value)}
              placeholder="NEW FJB PURWOKERTO"
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </label>
        </div>
      </section>

      {/* Location scrape / recap */}
      <section className="space-y-2.5 bg-emerald-50/60 p-3 dark:bg-emerald-950/30">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
            <MapPin className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Cek &amp; Rekap Lokasi Terdaftar di FB
          </h3>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-zinc-400">
            Ketik kata kunci, misal <span className="font-mono">bogor</span> — semua lokasi FB yang
            mengandung kata itu discrape dan bisa dijadikan target posting (aman, terdaftar di FB),
            lalu ikut masuk CSV.
          </p>
        </div>

        <div className="flex items-end gap-1.5">
          <label className="min-w-0 flex-1 space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">Kata kunci lokasi</span>
            <input
              type="text"
              value={locKeyword}
              onChange={(event) => setLocKeyword(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void handleScrapeLocations();
              }}
              placeholder="bogor"
              aria-label="Kata kunci lokasi"
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </label>
          <button
            type="button"
            onClick={() => void handleScrapeLocations()}
            disabled={isScraping || isWorking || !onSearchLocations}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-45"
          >
            <Search className="h-3 w-3" aria-hidden="true" />
            {isScraping ? 'Scraping...' : 'Scrape dari FB'}
          </button>
        </div>
        <p className="text-[10.5px] text-slate-500 dark:text-zinc-500">
          Membuka halaman Buat Listing Marketplace di tab aktif, mengisi otomatis Judul{' '}
          <span className="font-mono">judul tes</span>, Harga{' '}
          <span className="font-mono">Rp 900</span>, dan Kategori{' '}
          <span className="font-mono">Lain-Lain</span> bila masih kosong (FB baru menampilkan kolom
          Lokasi setelah ketiganya terisi), lalu mengetik kata kunci. Setelah selesai, isian
          sementara itu dikosongkan lagi — isian yang sudah kamu ketik sendiri tidak diubah.
        </p>

        {scrapedLocations.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
              Hasil scrape ({selectedLocLabels.length}/{scrapedLocations.length} dipilih) — hanya
              lokasi terdaftar di FB:
            </p>
            <ul className="max-h-44 space-y-1 overflow-y-auto rounded-md border border-slate-200 bg-white p-1.5 dark:border-zinc-800 dark:bg-zinc-900/60">
              {scrapedLocations.map((loc) => (
                <li key={loc.label}>
                  <label className="flex cursor-pointer items-start gap-1.5 rounded px-1 py-0.5 text-[11px] text-slate-800 hover:bg-slate-50 dark:text-zinc-200 dark:hover:bg-zinc-800">
                    <input
                      type="checkbox"
                      checked={selectedLocLabels.includes(loc.label)}
                      onChange={(event) =>
                        toggleScrapedLocation(loc.label, event.target.checked)
                      }
                      className="mt-0.5 h-3 w-3 shrink-0"
                    />
                    <span className="min-w-0">
                      <span className="font-medium">{loc.label}</span>
                      {loc.subLabel && (
                        <span className="text-slate-500 dark:text-zinc-500"> · {loc.subLabel}</span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={handleUseScrapedAsTargets}
                disabled={selectedLocLabels.length === 0}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-45"
              >
                <MapPin className="h-3 w-3" aria-hidden="true" />
                Pakai sebagai Target Lokasi
              </button>
              <button
                type="button"
                onClick={handleDownloadLocationsCsv}
                disabled={selectedLocLabels.length === 0}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              >
                <Download className="h-3 w-3" aria-hidden="true" />
                Unduh CSV Lokasi
              </button>
            </div>
          </div>
        )}

        {manualLocationCheck && manualLocationCheck.unknown.length > 0 && (
          <div className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
            <p className="flex items-center gap-1 font-medium">
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
              Lokasi manualmu yang belum ditemukan di hasil scrape — kemungkinan tidak terdaftar di FB:
            </p>
            <ul className="list-inside list-disc">
              {manualLocationCheck.unknown.map((loc) => (
                <li key={loc}>{loc}</li>
              ))}
            </ul>
            {manualLocationCheck.registered.length > 0 && (
              <p className="flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                Sudah terdaftar: {manualLocationCheck.registered.join(', ')}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Optional AI (OpenAI-compatible) */}
      <section className="space-y-2.5 bg-violet-50/60 p-3 dark:bg-violet-950/25">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
            <Bot className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" aria-hidden="true" />
            AI Buat Judul &amp; Deskripsi <span className="font-normal text-slate-500 dark:text-zinc-500">(opsional)</span>
          </h3>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-zinc-400">
            Pakai endpoint OpenAI-compatible apa saja (OpenAI, DeepSeek, OpenRouter, Ollama/LM Studio
            lokal). Tanpa konfigurasi ini, generator pola manual di atas tetap berjalan seperti biasa.
            Key hanya disimpan lokal di browser ini dan dikirim ke Base URL yang kamu isi sendiri.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="col-span-2 space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">AI Base URL</span>
            <input
              type="url"
              value={aiSettings.baseUrl}
              onChange={(event) => updateAiSettings({ baseUrl: event.target.value })}
              placeholder="https://api.openai.com/v1"
              aria-label="AI Base URL"
              autoComplete="off"
              spellCheck={false}
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">AI Model</span>
            <input
              type="text"
              list="fb-ai-models"
              value={aiSettings.model}
              onChange={(event) => updateAiSettings({ model: event.target.value })}
              placeholder="gpt-4o-mini"
              aria-label="AI Model"
              autoComplete="off"
              spellCheck={false}
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
            <datalist id="fb-ai-models">
              <option value="gpt-4o-mini" />
              <option value="gpt-4o" />
              <option value="gpt-4.1-mini" />
              <option value="deepseek-chat" />
              <option value="deepseek-reasoner" />
            </datalist>
          </label>
          <label className="w-20 space-y-1">
            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">AI Jumlah ide</span>
            <input
              type="number"
              min={1}
              max={10}
              value={aiCount}
              onChange={(event) => setAiCount(event.target.value)}
              aria-label="AI Jumlah ide"
              className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="flex items-center gap-1 text-[11px] font-medium text-slate-700 dark:text-zinc-300">
            <KeyRound className="h-3 w-3" aria-hidden="true" />
            AI API Key <span className="font-normal text-slate-500 dark:text-zinc-500">(kosongkan untuk server lokal tanpa auth, mis. Ollama)</span>
          </span>
          <span className="flex gap-1.5">
            <input
              type={showAiKey ? 'text' : 'password'}
              value={aiSettings.apiKey}
              onChange={(event) => updateAiSettings({ apiKey: event.target.value })}
              placeholder="sk-..."
              aria-label="AI API Key"
              autoComplete="off"
              spellCheck={false}
              className="h-8 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 font-mono text-[11px] dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            />
            <button
              type="button"
              onClick={() => setShowAiKey((prev) => !prev)}
              aria-label={showAiKey ? 'Sembunyikan API key' : 'Tampilkan API key'}
              className="inline-flex h-8 shrink-0 items-center rounded-md border border-slate-200 bg-white px-2 text-slate-600 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700"
            >
              {showAiKey ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            </button>
          </span>
        </label>

        <label className="block space-y-1">
          <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">Topik iklan AI</span>
          <textarea
            value={aiTopic}
            onChange={(event) => setAiTopic(event.target.value)}
            rows={2}
            placeholder="Rumah minimalis 2 lantai siap huni, 3 kamar, dekat kampus, bisa KPR"
            aria-label="Topik iklan AI"
            className="w-full rounded-md border border-slate-200 bg-white p-2 text-[11px] text-slate-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
          />
        </label>

        <button
          type="button"
          onClick={() => void handleAiGenerate()}
          disabled={isAiWorking || isWorking}
          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-violet-700 px-3 text-xs font-medium text-white hover:bg-violet-800 disabled:opacity-45"
        >
          <Bot className="h-3.5 w-3.5" aria-hidden="true" />
          {isAiWorking ? 'Meminta ke AI...' : 'Buatkan Judul & Deskripsi dengan AI'}
        </button>
        <p className="text-[10.5px] text-slate-500 dark:text-zinc-500">
          Hasil AI ditambahkan ke kotak Pola Judul dan Variasi Deskripsi di atas (tidak langsung
          posting) — periksa/edit dulu sebelum Buat Variasi. Harga, kategori, dan target lokasi
          yang sudah diisi ikut dikirim sebagai konteks.
        </p>
      </section>

      {/* Photo pools */}
      <section className="space-y-2.5 bg-slate-50/70 p-3 dark:bg-zinc-950/60">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
            <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Foto Cover Unik ({covers.length})
          </h3>
          <button
            type="button"
            onClick={() => coverInputRef.current?.click()}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            <Upload className="h-3 w-3" aria-hidden="true" />
            Upload
          </button>
          <input
            ref={coverInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={(event) => void handlePhotoUpload(event, 'cover')}
            className="hidden"
            aria-label="Upload foto cover"
          />
        </div>

        {covers.length === 0 ? (
          <p className="rounded border border-dashed border-slate-300 bg-white p-2 text-center text-[11px] text-slate-600 dark:border-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-400">
            Upload beberapa foto cover, atau buat variasi unik dari satu foto di bawah.
          </p>
        ) : (
          <div className="grid grid-cols-4 gap-1.5">
            {covers.map((photo) => (
              <div key={photo.id} className="group relative">
                <button
                  type="button"
                  onClick={() => setCoverBaseId(photo.id)}
                  aria-label={`Pilih ${photo.name} sebagai dasar variasi`}
                  className={`block h-16 w-full overflow-hidden rounded-md border ${
                    coverBaseId === photo.id
                      ? 'border-indigo-500 ring-2 ring-indigo-300 dark:ring-indigo-700'
                      : 'border-slate-200 dark:border-zinc-700'
                  }`}
                >
                  <img
                    src={photo.dataUrl}
                    alt={photo.name}
                    className="h-full w-full object-cover"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => void removePhoto(photo.id, 'cover')}
                  aria-label={`Hapus ${photo.name}`}
                  className="absolute right-0.5 top-0.5 rounded bg-rose-700 p-0.5 text-white opacity-0 transition-opacity group-hover:opacity-100"
                >
                  <Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 p-2 dark:border-indigo-800/70 dark:bg-indigo-950/50">
          <label className="min-w-0 flex-1 space-y-1">
            <span className="text-[11px] font-medium text-indigo-800 dark:text-indigo-200">
              Buat variasi cover dari satu foto
            </span>
            <select
              value={coverBaseId}
              onChange={(event) => setCoverBaseId(event.target.value)}
              className="h-7 w-full rounded border border-indigo-200 bg-white px-1.5 text-[11px] text-slate-900 dark:border-indigo-800 dark:bg-zinc-900 dark:text-zinc-100"
            >
              <option value="">— pilih foto dasar —</option>
              {covers.map((photo) => (
                <option key={photo.id} value={photo.id}>
                  {photo.name}
                </option>
              ))}
            </select>
          </label>
          <label className="w-14 space-y-1">
            <span className="text-[11px] font-medium text-indigo-800 dark:text-indigo-200">Jumlah</span>
            <input
              type="number"
              min={1}
              max={20}
              value={variantCount}
              onChange={(event) => setVariantCount(event.target.value)}
              className="h-7 w-full rounded border border-indigo-200 bg-white px-1.5 text-[11px] dark:border-indigo-800 dark:bg-zinc-900 dark:text-zinc-100"
            />
          </label>
          <button
            type="button"
            onClick={() => void handleGenerateCovers()}
            disabled={isWorking || !coverBaseId}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded bg-indigo-600 px-2 text-[11px] font-medium text-white hover:bg-indigo-700 disabled:opacity-45"
          >
            <Wand2 className="h-3 w-3" aria-hidden="true" />
            Buat
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-zinc-100">
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            Foto Galeri ({gallery.length})
          </h3>
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            Tambah
          </button>
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={(event) => void handlePhotoUpload(event, 'gallery')}
            className="hidden"
            aria-label="Upload foto galeri"
          />
        </div>

        {gallery.length > 0 && (
          <div className="grid grid-cols-5 gap-1.5">
            {gallery.map((photo) => (
              <div key={photo.id} className="group relative">
                <img
                  src={photo.dataUrl}
                  alt={photo.name}
                  className="h-12 w-full rounded border border-slate-200 object-cover dark:border-zinc-700"
                />
                <button
                  type="button"
                  onClick={() => void removePhoto(photo.id, 'gallery')}
                  aria-label={`Hapus ${photo.name}`}
                  className="absolute right-0.5 top-0.5 rounded bg-rose-700 p-0.5 text-white opacity-0 transition-opacity group-hover:opacity-100"
                >
                  <Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Preview + action */}
      <section className="space-y-2 bg-white p-3 dark:bg-zinc-900/60">
        {warnings.length > 0 && (
          <ul className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
            {warnings.map((warning) => (
              <li key={warning}>• {warning}</li>
            ))}
          </ul>
        )}

        {preview.length > 0 && (
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-slate-700 dark:text-zinc-300">
              Pratinjau {Math.min(preview.length, 5)} dari {preview.length} variasi
            </p>
            <ul className="divide-y divide-slate-200 overflow-hidden rounded-md border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
              {preview.slice(0, 5).map((item, index) => {
                const coverId = item.photoIds?.[0];
                const coverUrl = coverId ? coverPreviewById.get(coverId) : undefined;
                return (
                  <li key={`${item.title}-${index}`} className="flex items-center gap-2 p-1.5">
                    {coverUrl ? (
                      <img
                        src={coverUrl}
                        alt={item.title}
                        className="h-9 w-9 shrink-0 rounded object-cover"
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded bg-slate-100 text-slate-400 dark:bg-zinc-800">
                        <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-medium text-slate-900 dark:text-zinc-100">
                        {item.title}
                      </p>
                      <p className="truncate text-[10.5px] text-slate-600 dark:text-zinc-400">
                        {item.location || 'Tanpa lokasi'} · {item.photoIds?.length ?? 0} foto
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleGenerate()}
          disabled={isWorking}
          className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-45"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          {isWorking ? 'Memproses...' : 'Buat Variasi & Tambah ke Antrean'}
        </button>
      </section>
    </div>
  );
}

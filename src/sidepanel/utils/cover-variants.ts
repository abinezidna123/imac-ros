import type { FbPhotoPayload } from '../../shared/fb-marketplace';

export interface CoverVariantPlan {
  scale: number;
  flipX: boolean;
  rotateDeg: number;
  brightness: number;
  contrast: number;
  saturation: number;
}

const SCALES = [1, 1.06, 1.12, 1.18];
const ROTATIONS = [0, -1.2, 1.2, -0.6, 0.6];
const BRIGHTNESS = [1, 1.05, 0.96, 1.08];
const CONTRAST = [1, 1.06, 0.97];
const SATURATION = [1, 1.1, 0.94, 1.05];

/**
 * Builds a deterministic transform plan for each cover variant. Kept pure so
 * the variation logic can be verified without a canvas.
 */
export function buildCoverVariantPlans(count: number): CoverVariantPlan[] {
  const total = Math.max(1, Math.floor(count || 1));
  const plans: CoverVariantPlan[] = [];
  for (let i = 0; i < total; i += 1) {
    plans.push({
      scale: SCALES[i % SCALES.length],
      flipX: i % 2 === 1,
      rotateDeg: ROTATIONS[i % ROTATIONS.length],
      brightness: BRIGHTNESS[(i * 3) % BRIGHTNESS.length],
      contrast: CONTRAST[(i * 2) % CONTRAST.length],
      saturation: SATURATION[(i * 5) % SATURATION.length],
    });
  }
  return plans;
}

function stripExtension(name: string): string {
  return name.replace(/\.[a-zA-Z0-9]+$/, '') || 'cover';
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Gagal memuat gambar cover.'));
    image.src = dataUrl;
  });
}

/**
 * Produces visually distinct cover variants from a single source image by
 * combining zoom, horizontal flip, slight rotation, and colour grading.
 * Browser-only (uses canvas); returns new photo payloads ready to save.
 */
export async function generateCoverVariants(
  source: FbPhotoPayload,
  count: number,
): Promise<FbPhotoPayload[]> {
  if (typeof document === 'undefined') {
    throw new Error('Pembuatan variasi cover hanya tersedia di browser.');
  }

  const plans = buildCoverVariantPlans(count);
  const image = await loadImage(source.dataUrl);
  const naturalWidth = image.naturalWidth || image.width || 1080;
  const naturalHeight = image.naturalHeight || image.height || 1080;
  const size = Math.min(1080, Math.max(naturalWidth, naturalHeight) || 1080);

  const outputs: FbPhotoPayload[] = [];
  for (let i = 0; i < plans.length; i += 1) {
    const plan = plans[i];
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D tidak tersedia untuk membuat variasi cover.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    if ('filter' in ctx) {
      ctx.filter = `brightness(${plan.brightness}) contrast(${plan.contrast}) saturate(${plan.saturation})`;
    }
    ctx.translate(size / 2, size / 2);
    if (plan.flipX) {
      ctx.scale(-1, 1);
    }
    ctx.rotate((plan.rotateDeg * Math.PI) / 180);

    const coverScale =
      Math.max(size / naturalWidth, size / naturalHeight) * plan.scale;
    const drawWidth = naturalWidth * coverScale;
    const drawHeight = naturalHeight * coverScale;
    ctx.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    ctx.restore();

    outputs.push({
      id: `${source.id}-cover-${i + 1}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${stripExtension(source.name)}-cover-${i + 1}.jpg`,
      mimeType: 'image/jpeg',
      dataUrl: canvas.toDataURL('image/jpeg', 0.9),
    });
  }

  return outputs;
}

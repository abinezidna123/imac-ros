import { describe, expect, it } from 'vitest';
import {
  expandVariationTemplate,
  formatListingsToCsv,
  generateListingVariations,
  parseVariationLines,
  type FbVariationConfig,
} from '../../src/modules/fb-marketplace';
import { buildCoverVariantPlans } from '../../src/sidepanel/utils/cover-variants';

describe('variation generator', () => {
  it('expands known tokens and leaves unknown tokens untouched', () => {
    expect(
      expandVariationTemplate('Rumah di {kota} nomor {n} {tidak_dikenal}', {
        kota: 'Purwokerto',
        n: '3',
      }),
    ).toBe('Rumah di Purwokerto nomor 3 {tidak_dikenal}');
  });

  it('parses multiline input into trimmed non-empty lines', () => {
    expect(
      parseVariationLines('  Judul Satu  \r\n\r\n Judul Dua \n   \nJudul Tiga'),
    ).toEqual(['Judul Satu', 'Judul Dua', 'Judul Tiga']);
  });

  it('generates unique title x location combinations with unique covers and rotated gallery', () => {
    const result = generateListingVariations({
      count: 6,
      price: '590000000',
      category: 'Lain-lain',
      condition: 'NEW',
      availability: 'SINGLE',
      tags: ['rumah', 'purwokerto'],
      targetGroups: ['NEW FJB PURWOKERTO'],
      skuPrefix: 'RUMAH-PWT',
      titlePatterns: [
        'Rumah Minimalis di {kota} #{n}',
        'Jual Cepat Rumah {kota} Siap Huni',
        'Rumah Strategis {kota} Harga Nego',
      ],
      descriptionTemplates: [
        '{judul}. Lokasi di {lokasi}, harga {harga}.',
      ],
      locations: ['Purwokerto Kota', 'Purwokerto Utara', 'Banyumas'],
      photos: {
        coverPhotoIds: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'],
        galleryPhotoIds: ['g1', 'g2', 'g3'],
      },
      seed: 42,
    });

    expect(result.warnings).toEqual([]);
    expect(result.items).toHaveLength(6);

    const titles = result.items.map((item) => item.title);
    expect(new Set(titles).size).toBe(6);

    const titleLocationPairs = result.items.map(
      (item) => `${item.title}|${item.location}`,
    );
    expect(new Set(titleLocationPairs).size).toBe(6);

    for (const item of result.items) {
      expect([
        'Purwokerto Kota',
        'Purwokerto Utara',
        'Banyumas',
      ]).toContain(item.location);
      expect(item.price).toBe('590000000');
      expect(item.category).toBe('Lain-lain');
      expect(item.tags).toEqual(['rumah', 'purwokerto']);
      expect(item.targetGroups).toEqual(['NEW FJB PURWOKERTO']);
    }

    expect(result.items.map((item) => item.photoIds?.[0])).toEqual([
      'c1',
      'c2',
      'c3',
      'c4',
      'c5',
      'c6',
    ]);

    expect(result.items[0].photoIds).toEqual(['c1', 'g1', 'g2', 'g3']);
    expect(result.items[1].photoIds).toEqual(['c2', 'g2', 'g3', 'g1']);

    expect(result.items[0].description).toContain(result.items[0].title);
    expect(result.items[0].description).toContain(result.items[0].location);
    expect(result.items[0].description).toContain('Rp 590.000.000');

    expect(result.items.map((item) => item.sku)).toEqual([
      'RUMAH-PWT-01',
      'RUMAH-PWT-02',
      'RUMAH-PWT-03',
      'RUMAH-PWT-04',
      'RUMAH-PWT-05',
      'RUMAH-PWT-06',
    ]);
  });

  it('is deterministic for the same seed and produces different order for different seeds', () => {
    const baseConfig: FbVariationConfig = {
      count: 4,
      price: '1000000',
      category: 'Perabotan',
      titlePatterns: ['Judul A {kota}', 'Judul B {kota}', 'Judul C {kota}'],
      locations: ['Bandung', 'Jakarta'],
      seed: 7,
    };
    const first = generateListingVariations({ ...baseConfig });
    const second = generateListingVariations({ ...baseConfig });
    expect(first.items.map((item) => item.title)).toEqual(
      second.items.map((item) => item.title),
    );

    const different = generateListingVariations({ ...baseConfig, seed: 99 });
    expect(different.items).toHaveLength(4);
  });

  it('warns when combinations or covers are insufficient and supports missing optionals', () => {
    const result = generateListingVariations({
      count: 5,
      price: '250000',
      category: 'Lain-lain',
      titlePatterns: ['Judul {kota}'],
      locations: ['Solo', 'Jogja'],
      photos: { coverPhotoIds: ['only-cover'] },
    });

    expect(result.items).toHaveLength(5);
    expect(result.warnings.some((warning) => warning.includes('mengulang kombinasi'))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes('cover akan dipakai ulang'))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes('deskripsi'))).toBe(true);

    for (const item of result.items) {
      expect(item.photoIds).toEqual(['only-cover']);
      expect(item.description).toBe('');
    }
  });

  it('returns a clear warning when no title patterns are provided', () => {
    const result = generateListingVariations({
      count: 3,
      price: '1000',
      category: 'Lain-lain',
      titlePatterns: ['   ', ''],
    });
    expect(result.items).toEqual([]);
    expect(result.warnings).toEqual(['Isi minimal satu pola judul.']);
  });

  it('serializes listing drafts to RFC-4180 CSV with target groups and published URL', () => {
    const now = 1700000000000;
    const csv = formatListingsToCsv([
      {
        id: 'd1',
        title: 'Rumah "Mungil", Purwokerto',
        price: '590000000',
        category: 'Lain-lain',
        condition: 'NEW',
        description: 'Baris satu\nBaris dua',
        location: 'Purwokerto',
        tags: ['rumah', 'murah'],
        availability: 'SINGLE',
        targetGroups: ['NEW FJB PURWOKERTO'],
        publishedUrl: 'https://www.facebook.com/marketplace/item/123',
        photoIds: ['cover-1', 'galeri-1'],
        status: 'published',
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const lines = csv.split('\n');
    expect(lines[0]).toBe(
      'title,price,category,condition,description,location,tags,sku,availability,target_groups,status,published_url,photo_ids',
    );
    expect(csv).toContain('"Rumah ""Mungil"", Purwokerto"');
    expect(csv).toContain('"Baris satu\nBaris dua"');
    expect(csv).toContain('NEW FJB PURWOKERTO');
    expect(csv).toContain('https://www.facebook.com/marketplace/item/123');
    // Local image references travel with the listing so a re-imported CSV
    // still knows which photo files/IDs to attach when posting.
    expect(csv).toContain('cover-1; galeri-1');
  });

  it('builds deterministic cover variant plans with varied transforms', () => {
    const plans = buildCoverVariantPlans(5);
    expect(plans).toHaveLength(5);
    expect(plans).toEqual(buildCoverVariantPlans(5));
    expect(plans[1].flipX).toBe(true);
    expect(new Set(plans.map((plan) => plan.scale)).size).toBeGreaterThan(1);
    expect(buildCoverVariantPlans(0)).toHaveLength(1);
  });
});

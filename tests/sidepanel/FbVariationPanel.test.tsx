import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FbVariationPanel } from '../../src/sidepanel/components/marketplace/FbVariationPanel';

describe('FbVariationPanel', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    try {
      globalThis.localStorage.clear();
    } catch {
      // ignore
    }
  });

  it('generates variants from title patterns and locations and sends them to the queue', async () => {
    const onAddListings = vi.fn().mockResolvedValue(undefined);
    const onNotify = vi.fn();

    render(
      <FbVariationPanel
        listings={[]}
        onAddListings={onAddListings}
        onNotify={onNotify}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Harga \(Rp\)/), {
      target: { value: '590000000' },
    });
    fireEvent.change(screen.getByLabelText(/Jumlah variasi/), {
      target: { value: '4' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Rumah Minimalis di/), {
      target: {
        value: 'Rumah Minimalis di {kota} #{n}\nRumah Strategis {kota}',
      },
    });
    fireEvent.change(screen.getByPlaceholderText(/Purwokerto Kota/), {
      target: { value: 'Purwokerto Kota\nBanyumas' },
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Buat Variasi & Tambah ke Antrean/ }),
    );

    await waitFor(() => expect(onAddListings).toHaveBeenCalledTimes(1));

    const items = onAddListings.mock.calls[0][0];
    expect(items).toHaveLength(4);
    expect(new Set(items.map((item: { title: string }) => item.title)).size).toBe(4);
    expect(items[0]).toMatchObject({
      price: '590000000',
      category: 'Lain-lain',
      condition: 'NEW',
    });
    for (const item of items) {
      expect(['Purwokerto Kota', 'Banyumas']).toContain(item.location);
    }

    expect(onNotify).toHaveBeenCalledWith(
      expect.stringContaining('4 variasi'),
      'success',
    );
  });

  it('shows a warning and does not queue anything when title patterns are empty', async () => {
    const onAddListings = vi.fn().mockResolvedValue(undefined);
    const onNotify = vi.fn();

    render(
      <FbVariationPanel
        listings={[]}
        onAddListings={onAddListings}
        onNotify={onNotify}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Buat Variasi & Tambah ke Antrean/ }),
    );

    await waitFor(() =>
      expect(onNotify).toHaveBeenCalledWith('Isi minimal satu pola judul.', 'error'),
    );
    expect(onAddListings).not.toHaveBeenCalled();
    expect(screen.getByText(/Isi minimal satu pola judul/)).toBeInTheDocument();
  });

  it('scrapes registered locations for a keyword and uses them as target locations', async () => {
    const onAddListings = vi.fn().mockResolvedValue(undefined);
    const onNotify = vi.fn();
    const onSearchLocations = vi.fn().mockResolvedValue([
      { label: 'Bogor, Jawa Barat', subLabel: 'Kota', rawText: 'Bogor, Jawa Barat Kota' },
      { label: 'Kabupaten Bogor, Jawa Barat', rawText: 'Kabupaten Bogor, Jawa Barat' },
      { label: 'Depok, Jawa Barat', rawText: 'Depok, Jawa Barat' },
    ]);

    render(
      <FbVariationPanel
        listings={[]}
        onAddListings={onAddListings}
        onSearchLocations={onSearchLocations}
        onNotify={onNotify}
      />,
    );

    // Manual (possibly unregistered) target typed before scraping.
    fireEvent.change(screen.getByPlaceholderText(/Purwokerto Kota/), {
      target: { value: 'Bogor Raya Fiktif' },
    });

    fireEvent.change(screen.getByLabelText('Kata kunci lokasi'), {
      target: { value: 'bogor' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Scrape dari FB/ }));

    await waitFor(() =>
      expect(onSearchLocations).toHaveBeenCalledWith('bogor', {
        title: 'judul tes',
        price: 'Rp 900',
        category: 'Lain-Lain',
      }),
    );
    expect(await screen.findByText('Bogor, Jawa Barat')).toBeInTheDocument();
    expect(screen.getByText('Kabupaten Bogor, Jawa Barat')).toBeInTheDocument();
    // Depok does not contain the keyword and must be filtered out.
    expect(screen.queryByText('Depok, Jawa Barat')).not.toBeInTheDocument();
    // The hand-typed fake city is flagged against the scraped recap (it also
    // still sits in the target textarea, hence getAllByText).
    expect(screen.getAllByText(/Bogor Raya Fiktif/).length).toBeGreaterThan(0);
    expect(screen.getByText(/kemungkinan tidak terdaftar di FB/)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Pakai sebagai Target Lokasi/ }),
    );

    const targetTextarea = screen.getByPlaceholderText(/Purwokerto Kota/) as HTMLTextAreaElement;
    expect(targetTextarea.value).toContain('Bogor, Jawa Barat');
    expect(targetTextarea.value).toContain('Kabupaten Bogor, Jawa Barat');
    expect(targetTextarea.value).toContain('Bogor Raya Fiktif');
  });

  it('optionally uses the configured AI endpoint to add title/description ideas', async () => {
    const onNotify = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              content: JSON.stringify({
                titles: ['Rumah Asri di {kota} Dekat Kampus'],
                descriptions: ['Rumah asri di {lokasi}, harga {harga}, siap huni.'],
              }),
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <FbVariationPanel
        listings={[]}
        onAddListings={vi.fn().mockResolvedValue(undefined)}
        onNotify={onNotify}
      />,
    );

    fireEvent.change(screen.getByLabelText('AI Base URL'), {
      target: { value: 'https://proxy.example/v1' },
    });
    fireEvent.change(screen.getByLabelText('AI API Key'), {
      target: { value: 'sk-panel-test' },
    });
    fireEvent.change(screen.getByLabelText('AI Model'), {
      target: { value: 'deepseek-chat' },
    });
    fireEvent.change(screen.getByLabelText('Topik iklan AI'), {
      target: { value: 'Rumah minimalis siap huni' },
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Buatkan Judul & Deskripsi dengan AI/ }),
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://proxy.example/v1/chat/completions');
    expect(init.headers.Authorization).toBe('Bearer sk-panel-test');
    expect(JSON.parse(init.body).model).toBe('deepseek-chat');

    await waitFor(() =>
      expect(
        (screen.getByPlaceholderText(/Rumah Minimalis di/) as HTMLTextAreaElement).value,
      ).toContain('Rumah Asri di {kota} Dekat Kampus'),
    );
    expect(
      (screen.getByPlaceholderText(/strategis di/) as HTMLTextAreaElement).value,
    ).toContain('Rumah asri di {lokasi}');
    expect(onNotify).toHaveBeenCalledWith(
      expect.stringContaining('AI membuat 1 judul'),
      'success',
    );
    // Key was persisted locally for the next visit.
    await waitFor(() =>
      expect(globalThis.localStorage.getItem('imacros_ai_variation_v1')).toContain('sk-panel-test'),
    );
  });
});

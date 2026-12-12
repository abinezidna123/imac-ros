import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FbVariationPanel } from '../../src/sidepanel/components/marketplace/FbVariationPanel';

describe('FbVariationPanel', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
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
});

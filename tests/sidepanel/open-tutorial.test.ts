import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseListingsCsv,
  parseUpdateTasksCsv,
} from '../../src/modules/fb-marketplace/csv-import';
import { getTutorialUrl, openTutorialPage } from '../../src/sidepanel/utils/open-tutorial';

describe('open-tutorial utility', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('builds chrome-extension URL when chrome.runtime.getURL is available', () => {
    const getURL = vi.fn((filePath: string) => `chrome-extension://test-ext-id/${filePath}`);
    vi.stubGlobal('chrome', {
      runtime: { getURL },
    });

    expect(getTutorialUrl()).toBe('chrome-extension://test-ext-id/tutorial.html');
    expect(getTutorialUrl('fb-marketplace')).toBe(
      'chrome-extension://test-ext-id/tutorial.html#fb-marketplace',
    );
    expect(getTutorialUrl('#safety-guard')).toBe(
      'chrome-extension://test-ext-id/tutorial.html#safety-guard',
    );
    expect(getURL).toHaveBeenCalledWith('tutorial.html');
  });

  it('falls back to relative ./tutorial.html URL when chrome.runtime is unavailable', () => {
    vi.stubGlobal('chrome', undefined);

    expect(getTutorialUrl()).toBe('./tutorial.html');
    expect(getTutorialUrl('  ')).toBe('./tutorial.html');
    expect(getTutorialUrl('makro-iim')).toBe('./tutorial.html#makro-iim');
  });

  it('opens tutorial in a new tab via chrome.tabs.create when available', async () => {
    const createMock = vi.fn(async () => ({ id: 42 }));
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (filePath: string) => `chrome-extension://test-ext-id/${filePath}`,
      },
      tabs: {
        create: createMock,
      },
    });
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);

    await openTutorialPage('fb-poster');

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledWith({
      url: 'chrome-extension://test-ext-id/tutorial.html#fb-poster',
    });
    expect(openSpy).not.toHaveBeenCalled();
  });

  it('falls back to window.open when chrome.tabs.create is unavailable', async () => {
    vi.stubGlobal('chrome', undefined);
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);

    await openTutorialPage('fb-updater');

    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenCalledWith(
      './tutorial.html#fb-updater',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('validates tutorial sample CSV structures with zero parser errors', () => {
    const listingCsv = [
      'title,price,category,condition,description,location,tags,sku,availability',
      '"Lenovo ThinkPad X1 Carbon Gen 9 i7 16GB/512GB",9850000,"Elektronik & Komputer",USED_LIKE_NEW,"Pemakaian pribadi terawat, layar 14 inci FHD IPS bersih, baterai awet 6-8 jam, lengkap charger USB-C original.","Jakarta Selatan","laptop;thinkpad;lenovo;kerja",TP-X1G9-01,SINGLE',
      '"Kursi Kerja Ergonomis Mesh Sandaran Kepala",1250000,"Perabotan",NEW,"Kondisi baru dalam dus, sandaran jaring mesh adem dengan lumbar support dan hidrolik halus.","Bandung","kursi kerja;ergonomis;wfh",KRS-ERG-02,IN_STOCK',
      '"Monitor Dell 27 Inci IPS Full HD",3200000,"Elektronik & Komputer",USED_GOOD,"Layar jernih bebas dead pixel, port HDMI dan DisplayPort normal, siap pakai kerja atau desain.","Surabaya","monitor;dell;ips",MON-DEL-27,SINGLE',
    ].join('\n');

    const listingResult = parseListingsCsv(listingCsv);
    expect(listingResult.errors).toEqual([]);
    expect(listingResult.items).toHaveLength(3);

    const updateCsv = [
      'action,match_query,listing_url,new_title,new_price,new_description',
      'RENEW,"Kursi Kerja Ergonomis",,,,',
      'EDIT,"ThinkPad X1 Carbon",,"Lenovo ThinkPad X1 Carbon Gen 9 Promo",9150000,"Turun harga promo minggu ini, unit mulus siap COD Jakarta Selatan."',
      'DELETE_AND_RELIST,"Meja Belajar Minimalis",,,,',
      'MARK_SOLD,"Monitor Dell 27 Inci",,,,',
      'MARK_AVAILABLE,"Printer Epson L3210","https://www.facebook.com/marketplace/item/1234567890",,,',
    ].join('\n');

    const updateResult = parseUpdateTasksCsv(updateCsv);
    expect(updateResult.errors).toEqual([]);
    expect(updateResult.items).toHaveLength(5);
  });
});

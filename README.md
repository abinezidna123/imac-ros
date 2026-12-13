# iMacRos — Simple Guide

A Chrome extension for macOS that works like iMacros — record, replay, and edit macros right from a side panel.

## Quick Start (3 steps)

1. **Install**: Open `chrome://extensions` → turn on **Developer mode** → click **Load unpacked** and select the `dist/` folder.
2. **Pin**: Pin the iMacRos icon to your Chrome toolbar.
3. **Open**: Click the iMacRos icon or press `⌘⇧M` (`Command+Shift+M`) to open the side panel.

## What It Does

| Tab | What You Can Do |
|-----|-----------------|
| **Play** | Browse `.iim` macro files, run them, loop playback, see live console output |
| **Record** | Record clicks and keystrokes on any web page as `.iim` macros |
| **Edit** | Edit `.iim` files with syntax highlighting and live parser feedback |
| **Data** | Upload CSV files and use `{{!COL1}}` style variables in your macros |
| **Market** | Post and renew Facebook Marketplace listings, and generate listing variants |
| **Settings** | Adjust replay speed, timeouts, theme, and error handling |

## Facebook Marketplace

The **Market** tab has three sub-tabs:

- **Agen Posting** — manage the listing queue, import CSV, export CSV, and post automatically.
- **Perbarui Listing** — renew or relist active listings, including a reload loop for the renew dialog.
- **Generator** — turn one listing into many variants.

### Bikin Banyak Variasi Listing

1. Open **Market → Generator**.
2. Pick an existing listing as the template (optional).
3. Fill in price, category, condition, tags, and target groups.
4. Add title patterns (one per line), for example:

   ```
   Rumah Minimalis di {kota} #{n}
   Jual Cepat Rumah {kota} Siap Huni
   ```

5. Add description templates and target locations (one per line).
6. Upload a pool of cover photos, or pick one photo and click **Buat** to generate unique covers automatically.
7. Set **Jumlah variasi**, then click **Buat Variasi & Tambah ke Antrean**.

Available tokens: `{n}` (variant number), `{kota}` / `{lokasi}` (target location), `{judul}` (expanded title), and `{harga}` (formatted price). Warnings appear if title × location combinations or cover photos are fewer than the requested count.

### Cek Lokasi Terdaftar di FB (Scrape)

Hand-typed cities often are not registered on Facebook, so posting fails or picks the wrong city. Use **Cek & Rekap Lokasi**:

1. In **Market → Generator**, type a keyword such as `bogor` and click **Scrape dari FB**.
2. The extension opens the Marketplace create page and follows the same steps as the recorded iMacros flow: it types Judul `judul tes`, Harga `Rp 900`, picks Kategori `Lain-lain`, then clicks outside to commit — but only for fields that are still empty. FB only renders the Location field after those are set, so this is what makes the field appear. It then types the keyword into the Location field and collects every suggestion containing it (e.g. *Bogor, Jawa Barat*, *Kota Bogor*, *Kabupaten Bogor*). After scraping, the temporary title/price are cleared again; values you typed yourself are left untouched.
3. The scraper also handles FB markup that lacks labels or `role="option"`: inputs are found by position/`inputmode` when labels are missing, the category is picked by clicking its menu option, and suggestions are read from plain divs (`Kota · ... · ...`) when the popup has no option roles.
3. Check the locations you want, then click **Pakai sebagai Target Lokasi** — they fill the target-location box and flow into the Generator and into **Ekspor CSV** automatically. **Unduh CSV Lokasi** saves the recap as its own CSV (`query,location,sub_label,registered_in_facebook`).
4. Locations you typed manually that are not in the scrape are flagged with a warning, so you can drop them before posting.

### AI Opsional (Judul & Deskripsi)

The Generator works fully offline with manual patterns. Optionally, you can let an AI draft extra title/description ideas:

1. In **Market → Generator**, open the **AI** section.
2. Fill in **Base URL** (any OpenAI-compatible endpoint, e.g. `https://api.openai.com/v1`, DeepSeek, OpenRouter, or a local Ollama/LM Studio `http://localhost:11434/v1`), **API Key** (leave empty for local servers without auth), and **Model**.
3. Enter a topic brief and click **Buatkan Judul & Deskripsi dengan AI**. Results are *appended* to the title-pattern and description boxes for you to review/edit — nothing posts automatically.
4. Continue with the normal **Buat Variasi & Tambah ke Antrean** step.

Settings are stored only in this browser (`chrome.storage.local`) and the key is sent solely to your configured Base URL. The manual/token generator remains the default.

### Foto di CSV (`photo_ids`)

CSV export now includes a `photo_ids` column (semicolon-separated, in upload order — first ID is the cover). Photos themselves live in the extension's local media store (IndexedDB), not as file paths: when posting, the extension reads each photo by ID and uploads it to Facebook. Re-importing a CSV with `photo_ids` re-attaches those same photos. Files exported before this column existed have no `photo_ids` — re-export after updating to get it.


## How to Use Macros

A macro is a text file with `.iim` extension containing commands like:

```
VERSION BUILD=1011 RECORDER=CR
URL GOTO=https://example.com
TAG POS=1 TYPE=INPUT:TEXT ATTR=NAME:q CONTENT=hello
```

### Example: Loop with CSV

1. Go to the **Data** tab and upload or paste a CSV file.
2. In your macro, reference columns using `{{!COL1}}`, `{{!COL2}}`, etc.
3. Set `!DATASOURCE` to your filename and `!DATASOURCE_LINE` to `{{!LOOP}}`.
4. In the **Play** tab, set the max loops and click **Play (Loop)**.

## Building & Running

```bash
# Install dependencies
npm install

# Build the extension
npm run build

# Run all tests
npm test
```

## License

MIT

---

Need help? Check the full `README.md` for deeper details on variables, commands, and limitations.
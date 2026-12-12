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
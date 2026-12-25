# Class Inventory Web

A website to record the inventory of computer classrooms. It scans barcodes and QR codes with the camera of a phone, a tablet or a computer.

The site is static. It has no build step, no server and no external requests.

## Publish on GitHub Pages

1. Push this repository to GitHub.
2. Open **Settings → Pages**.
3. Set **Source** to **Deploy from a branch**.
4. Select the branch `main` and the folder `/ (root)`, then save.

GitHub shows the address after about one minute. The camera works only on HTTPS, and GitHub Pages uses HTTPS.

## Use

1. Create a classroom.
2. Add an item and select its type.
3. Create numbered units. The default quantity is 20.
4. Open a unit and touch the barcode icon next to a field.

The scanner reads linear barcodes by default. To read QR and other 2D codes, select "All".

To fill the motherboard and GPU fields, touch "Scan PC QR Code". Then scan the QR code of the GPU_QR_Scanner program.

If the camera does not start, use "Scan from Photo".

## Data

The browser keeps all data in `localStorage`. The data stays on one device and in one browser.

- Safari can delete the data after seven days without a visit. To prevent this, add the site to the Home Screen and use it from there.
- The Home Screen app has its own storage. Install it before you enter data.
- To save or move the data, touch the share icon on the Classrooms screen. Select "Save Backup" or "Restore Backup".
- "Restore Backup" also reads `inventory.json` of the Flutter app.

The CSV export has one row for each unit and one column for each field.

After the first visit, the site also works offline. A new version appears at the second start after an update.

## Run on a computer

```
python3 -m http.server 8000
```

Open `http://localhost:8000`.

## Test

```
node --test
```

## Files

| File | Content |
|---|---|
| `app.js` | Screens, dialogs, storage |
| `scanner.js` | Camera and decoders |
| `worker.js` | ZXing decoder in a background thread |
| `model.js` | Data rules, CSV, PC QR text |
| `sw.js` | Offline copy. If you add a file, add it to `FILES` |
| `vendor/` | [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) 3.1.9, MIT license |

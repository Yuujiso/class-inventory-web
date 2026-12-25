// Decodes camera frames outside the page thread, so the camera image stays smooth.
importScripts('vendor/zxing_reader.js');

ZXingWASM.prepareZXingModule({
  overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? new URL('vendor/' + path, self.location.href).href : prefix + path) },
  fireImmediately: true,
}).then(() => postMessage({ ready: true }), (e) => postMessage({ error: String(e) }));

onmessage = async ({ data: { id, image, formats, thorough } }) => {
  try {
    const found = await ZXingWASM.readBarcodes(image, {
      formats,
      tryHarder: true,
      tryRotate: true,
      tryInvert: thorough,
      tryDownscale: true,
      maxNumberOfSymbols: 1,
      textMode: 'Plain',
    });
    postMessage({ id, codes: found.filter((r) => r.isValid).map((r) => ({ format: r.format, text: r.text })) });
  } catch (e) {
    postMessage({ id, codes: [], error: String(e) });
  }
};

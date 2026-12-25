// Full-screen camera scanner. Two decoders read each frame at the same time:
// ZXing (WebAssembly, all browsers) and BarcodeDetector (where the browser has it).

const LINEAR = ['Code128', 'Code39', 'Code93', 'Codabar', 'EAN13', 'EAN8', 'ITF', 'UPCA', 'UPCE'];
const MATRIX = ['QRCode', 'DataMatrix', 'Aztec', 'PDF417'];
const NATIVE = {
  code_128: 'Code128', code_39: 'Code39', code_93: 'Code93', codabar: 'Codabar', ean_13: 'EAN13', ean_8: 'EAN8',
  itf: 'ITF', upc_a: 'UPCA', upc_e: 'UPCE', qr_code: 'QRCode', data_matrix: 'DataMatrix', aztec: 'Aztec', pdf417: 'PDF417',
};
/** These formats have a weak checksum or none. Two equal reads are necessary. */
const WEAK = /^(Code39|Codabar|ITF|EAN8|UPCE)/;

const CAMERA_KEY = 'class-inventory:camera';
/** The camera stays on for a short time, so the next scan opens at once. */
const KEEP_CAMERA_MS = 20000;

const pref = {
  get() { try { return localStorage.getItem(CAMERA_KEY); } catch { return null; } },
  set(id) { try { id ? localStorage.setItem(CAMERA_KEY, id) : localStorage.removeItem(CAMERA_KEY); } catch { /* optional */ } },
};

// Decoders

let worker = null;
let workerError = null;
let jobId = 0;
const jobs = new Map();

function failWorker(message) {
  workerError = message;
  worker?.terminate();
  worker = null;
  for (const job of jobs.values()) job.reject(new Error(message));
  jobs.clear();
}

/** Loads the decoder before the first scan. */
export function warmUp() {
  if (worker) return;
  workerError = null;
  worker = new Worker(new URL('worker.js', import.meta.url));
  worker.onmessage = ({ data }) => {
    if (data.ready) return;
    if (data.id === undefined) return failWorker(data.error);
    jobs.get(data.id)?.resolve(data.codes);
    jobs.delete(data.id);
  };
  worker.onerror = (e) => failWorker(e.message || 'The decoder did not load.');
}

function decode(image, formats, thorough) {
  warmUp();
  return new Promise((resolve, reject) => {
    const id = ++jobId;
    jobs.set(id, { resolve, reject });
    worker.postMessage({ id, image, formats, thorough }, [image.data.buffer]);
  });
}

let nativePromise = null;
function nativeDetector() {
  nativePromise ??= (async () => {
    if (!('BarcodeDetector' in window)) return null;
    const formats = (await BarcodeDetector.getSupportedFormats()).filter((f) => NATIVE[f]);
    return formats.length ? new BarcodeDetector({ formats }) : null;
  })().catch(() => null);
  return nativePromise;
}

/** A decoder can give UPC-A as EAN-13 with a zero. Keep the 12 printed digits. */
const clean = ({ format, text }) => (/^(UPCA|EAN13)$/.test(format) && /^0\d{12}$/.test(text) ? text.slice(1) : text.trim());

// Camera

let stream = null;
let idleTimer = 0;

function stopCamera() {
  clearTimeout(idleTimer);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}

const requestCamera = (video) =>
  navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 }, ...video },
  });

const listCameras = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');

async function openCamera(deviceId) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(window.isSecureContext ? 'This browser gives no camera access. Open the page in Chrome or Safari.' : 'The camera works only on an HTTPS page.');
  }
  let result = null;
  if (deviceId) {
    try {
      result = await requestCamera({ deviceId: { exact: deviceId } });
    } catch (e) {
      if (e.name === 'NotAllowedError') throw e;
      pref.set(null);
    }
  }
  if (!result) {
    result = await requestCamera({ facingMode: { ideal: 'environment' } });
    // The default iPhone Pro camera cannot focus on a near label. The combined
    // camera changes to the macro lens by itself.
    const macro = (await listCameras()).find((d) => /triple|dual wide|тройн/i.test(d.label));
    if (macro && result.getVideoTracks()[0].getSettings().deviceId !== macro.deviceId) {
      result.getTracks().forEach((t) => t.stop());
      try {
        result = await requestCamera({ deviceId: { exact: macro.deviceId } });
        pref.set(macro.deviceId);
      } catch {
        result = await requestCamera({ facingMode: { ideal: 'environment' } });
      }
    }
  }
  const track = result.getVideoTracks()[0];
  if (track.getCapabilities?.().focusMode?.includes('continuous')) {
    await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  }
  return result;
}

const cameraMessage = (e) =>
  ({
    NotAllowedError: 'Camera access is off. Allow the camera for this site in the browser settings, then try again.',
    NotFoundError: 'This device has no camera.',
    NotReadableError: 'Another app uses the camera. Close that app, then try again.',
  })[e.name] ?? `The camera cannot start. ${e.message ?? ''}`;

// Sound

let audio = null;
function unlockSound() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume().catch(() => {});
  } catch { /* no sound */ }
}
function signal() {
  navigator.vibrate?.(60);
  if (audio?.state !== 'running') return;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.frequency.value = 1800;
  gain.gain.value = 0.15;
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.09);
}

// Screen

const HTML = `
  <video playsinline muted autoplay></video>
  <div class="scan-window"><i></i></div>
  <div class="scan-bar">
    <button data-a="cancel">Cancel</button>
    <strong></strong>
    <span><button data-a="zoom" hidden>2×</button><button data-a="torch" hidden>Light</button><button data-a="flip" hidden>Flip</button></span>
  </div>
  <div class="scan-text"><b></b><p role="status"></p><button data-a="retry" hidden>Try Again</button></div>
  <div class="scan-foot">
    <div class="segmented"><button data-a="linear">Barcode</button><button data-a="all">All (incl. QR)</button></div>
    <label class="photo">Scan from Photo<input type="file" accept="image/*" capture="environment"></label>
  </div>`;

/** Opens the scanner. Returns the text of the first code, or null on cancel. */
export function scan({ title, subtitle, qrOnly = false }) {
  unlockSound();
  warmUp();

  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.className = 'scanner';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', title);
    root.innerHTML = HTML;
    const $ = (s) => root.querySelector(s);
    const button = (a) => $(`[data-a=${a}]`);
    const video = $('video');
    const frame = $('.scan-window');
    $('strong').textContent = title;
    $('.scan-text b').textContent = subtitle;
    $('.segmented').hidden = qrOnly;
    const app = document.getElementById('app');
    app.inert = true;
    document.body.append(root);
    button('cancel').focus();

    let all = qrOnly;
    let closed = false;
    let result = null;
    let session = 0;
    let torch = false;
    let zoomed = false;
    let baseZoom = 1;
    let lastWeak = null;

    const formats = () => (qrOnly ? ['QRCode'] : all ? [...LINEAR, ...MATRIX] : LINEAR);
    const status = (text, retry = false) => {
      $('.scan-text p').textContent = text;
      button('retry').hidden = !retry;
    };
    const hint = () =>
      status(qrOnly ? 'Point the camera at the QR code on the PC screen' : all ? 'Point the camera at any code' : 'Hold the barcode lines across the frame');

    function setMode(value) {
      all = value;
      lastWeak = null;
      root.classList.toggle('square', all);
      button('linear').setAttribute('aria-pressed', String(!all));
      button('all').setAttribute('aria-pressed', String(all));
      if (stream) hint();
    }

    // The Back button of the phone closes the scanner, not the page behind it.
    history.pushState({ scanner: true }, '');
    const onPop = () => {
      if (!closed) teardown();
      window.removeEventListener('popstate', onPop);
      resolve(result);
    };
    window.addEventListener('popstate', onPop);

    function teardown() {
      closed = true;
      session++;
      video.srcObject = null;
      root.remove();
      app.inert = false;
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('keydown', onKey);
      if (torch) stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: false }] }).catch(() => {});
      if (zoomed) stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: baseZoom }] }).catch(() => {});
      clearTimeout(idleTimer);
      idleTimer = setTimeout(stopCamera, KEEP_CAMERA_MS);
    }
    function finish(value) {
      if (closed) return;
      result = value;
      if (value) signal();
      teardown();
      history.back();
    }

    function accept(codes) {
      if (closed) return false;
      const allowed = formats();
      for (const code of codes) {
        const { format } = code;
        const value = clean(code);
        if (!value || !allowed.some((f) => format.startsWith(f))) continue;
        if (WEAK.test(format) && lastWeak !== value) {
          lastWeak = value;
          continue;
        }
        finish(value);
        return true;
      }
      return false;
    }

    /** Copies the part of the camera image inside the frame, in full resolution. */
    function grab(canvas) {
      const { videoWidth: vw, videoHeight: vh } = video;
      const box = video.getBoundingClientRect();
      const win = frame.getBoundingClientRect();
      const scale = Math.max(box.width / vw, box.height / vh); // object-fit: cover
      const w = Math.min(vw, win.width / scale);
      const h = Math.min(vh, win.height / scale);
      const x = Math.max(0, Math.min(vw - w, (win.left + win.width / 2 - box.left - box.width / 2) / scale + vw / 2 - w / 2));
      const y = Math.max(0, Math.min(vh - h, (win.top + win.height / 2 - box.top - box.height / 2) / scale + vh / 2 - h / 2));
      canvas.width = Math.round(w);
      canvas.height = Math.round(h);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, x, y, w, h, 0, 0, canvas.width, canvas.height);
      return ctx;
    }

    /** Runs one decoder on new frames, one frame at a time. */
    function loop(mine, read) {
      const canvas = document.createElement('canvas');
      let count = 0;
      const next = () => {
        if (mine !== session) return;
        if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(step);
        else requestAnimationFrame(step);
      };
      const step = async () => {
        if (mine !== session) return;
        if (video.readyState >= 2 && video.videoWidth) {
          const mode = all;
          try {
            const codes = await read(grab(canvas), canvas, count++);
            if (mine !== session || (mode === all && accept(codes))) return;
          } catch (e) {
            if (mine === session && workerError) status(`The decoder cannot start. ${workerError}`, true);
            return;
          }
        }
        next();
      };
      next();
    }

    async function start(deviceId = pref.get()) {
      const mine = ++session;
      status('Starting the camera…');
      clearTimeout(idleTimer);
      try {
        if (stream?.getVideoTracks()[0].readyState !== 'live') {
          stopCamera();
          const opened = await openCamera(deviceId);
          if (mine !== session) {
            opened.getTracks().forEach((t) => t.stop());
            return;
          }
          stream = opened;
        }
        const track = stream.getVideoTracks()[0];
        const caps = track.getCapabilities?.() ?? {};
        const settings = track.getSettings();
        torch = zoomed = false;
        baseZoom = settings.zoom ?? 1;
        button('torch').hidden = !caps.torch;
        button('zoom').hidden = !(caps.zoom?.max >= baseZoom * 2);
        button('torch').setAttribute('aria-pressed', 'false');
        button('zoom').setAttribute('aria-pressed', 'false');
        video.classList.toggle('mirror', settings.facingMode === 'user');
        video.srcObject = stream;
        track.onended = () => mine === session && status('The camera stopped.', true);
        await video.play().catch((e) => {
          if (e.name !== 'AbortError') throw e;
        });
        if (mine !== session) return;
        hint();
        loop(mine, (ctx, canvas, n) => decode(ctx.getImageData(0, 0, canvas.width, canvas.height), formats(), n % 3 === 2));
        const detector = await nativeDetector();
        if (detector && mine === session) {
          loop(mine, async (_, canvas) =>
            (await detector.detect(canvas))
              .map((c) => ({ format: NATIVE[c.format] ?? '', text: c.rawValue }))
              // Some systems read UTF-8 as Latin-1. ZXing reads these codes.
              .filter((c) => /^[\x20-\x7e]*$/.test(c.text)));
        }
        listCameras().then((c) => (button('flip').hidden = c.length < 2), () => {});
      } catch (e) {
        if (mine === session) status(cameraMessage(e), true);
      }
    }

    async function setTrack(name, on, constraint) {
      try {
        await stream.getVideoTracks()[0].applyConstraints({ advanced: [constraint] });
        button(name).setAttribute('aria-pressed', String(on));
        return on;
      } catch {
        return !on;
      }
    }

    async function flip() {
      const cameras = await listCameras();
      const current = stream?.getVideoTracks()[0].getSettings().deviceId;
      const next = cameras[(cameras.findIndex((c) => c.deviceId === current) + 1) % cameras.length];
      if (closed || !next) return;
      session++;
      stopCamera();
      pref.set(next.deviceId);
      start(next.deviceId);
    }

    async function readPhoto(file) {
      session++; // Pause the camera decoders.
      status('Reading the photo…');
      try {
        const bitmap = await createImageBitmap(file);
        let codes = [];
        for (const max of [2400, 1200]) {
          const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(bitmap.width * k);
          canvas.height = Math.round(bitmap.height * k);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          codes = await decode(ctx.getImageData(0, 0, canvas.width, canvas.height), formats(), true);
          if (codes.length) break;
        }
        if (closed) return;
        const value = codes[0] && clean(codes[0]);
        if (value) finish(value);
        else status('No code found in the photo. Move nearer and hold the phone still.', true);
      } catch (e) {
        if (!closed) status(`The photo cannot be read. ${workerError ?? ''}`, true);
      }
    }

    function onVisibility() {
      if (document.hidden) {
        session++;
        stopCamera();
      } else if (!stream) start();
    }
    const onKey = (e) => e.key === 'Escape' && finish(null);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('keydown', onKey);

    root.addEventListener('click', async (e) => {
      switch (e.target.closest('[data-a]')?.dataset.a) {
        case 'cancel': return finish(null);
        case 'retry': return start();
        case 'linear': return setMode(false);
        case 'all': return setMode(true);
        case 'flip': return flip();
        case 'torch': torch = await setTrack('torch', !torch, { torch: !torch }); return;
        case 'zoom': zoomed = await setTrack('zoom', !zoomed, { zoom: zoomed ? baseZoom : baseZoom * 2 }); return;
      }
    });
    $('input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) readPhoto(file);
    });

    setMode(all);
    start();
  });
}

document.addEventListener('visibilitychange', () => document.hidden && stopCamera());

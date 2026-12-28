import jsQR from 'jsqr';
import { createWorker, type Worker } from 'tesseract.js';

let cachedWorker: Worker | null = null;
let workerInitPromise: Promise<Worker> | null = null;

function loadFileToImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

/**
 * Attempts to decode Thai bank Mini-QR code on the slip image.
 * Checks full image first, then bottom-right and bottom-left quadrants where bank apps place Mini-QR.
 */
export async function scanQrFromFile(file: File): Promise<string | null> {
  try {
    const img = await loadFileToImage(file);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    const maxDim = 1400;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(img, 0, 0, w, h);

    const regions: Array<[number, number, number, number]> = [
      [0, 0, w, h],
      [Math.floor(w * 0.45), Math.floor(h * 0.55), Math.ceil(w * 0.55), Math.ceil(h * 0.45)],
      [0, Math.floor(h * 0.55), Math.ceil(w * 0.55), Math.ceil(h * 0.45)],
    ];

    for (const [rx, ry, rw, rh] of regions) {
      if (rw <= 0 || rh <= 0) continue;
      const imageData = ctx.getImageData(rx, ry, rw, rh);
      const code = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'dontInvert',
      });
      if (code?.data) {
        return code.data;
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Preprocesses slip image to grayscale + clean contrast for improved Thai OCR readability.
 */
async function preprocessForOcr(file: File): Promise<HTMLCanvasElement> {
  const img = await loadFileToImage(file);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas context unavailable');

  // Target crisp height ~1500px so Thai diacritics / tone marks stay legible
  const targetHeight = Math.min(2000, Math.max(1200, img.height));
  const scale = targetHeight / img.height;
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  canvas.width = w;
  canvas.height = h;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const imageData = ctx.getImageData(0, 0, w, h);
  const d = imageData.data;
  for (let i = 0; i < d.length; i += 4) {
    // Weighted luminance
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    // Gentle contrast stretch to suppress soft slip watermarks while keeping dark text sharp
    const stretched = Math.max(0, Math.min(255, (lum - 135) * 1.45 + 135));
    const val = stretched > 215 ? 255 : stretched;
    d[i] = val;
    d[i + 1] = val;
    d[i + 2] = val;
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

async function getOcrWorker(onProgress?: (pct: number, status: string) => void): Promise<Worker> {
  if (cachedWorker) return cachedWorker;
  if (!workerInitPromise) {
    workerInitPromise = (async () => {
      onProgress?.(10, 'กำลังเตรียมระบบอ่านภาษาไทย (OCR)...');
      const worker = await createWorker(['tha', 'eng'], 1, {
        logger: (m) => {
          if (m.status === 'loading language traineddata') {
            onProgress?.(Math.round(15 + (m.progress || 0) * 45), 'กำลังดาวน์โหลดโมเดลภาษาไทย (ครั้งแรก)...');
          } else if (m.status === 'recognizing text') {
            onProgress?.(Math.round(60 + (m.progress || 0) * 35), 'กำลังอ่านข้อความจากสลิป...');
          }
        },
      });
      cachedWorker = worker;
      return worker;
    })();
  }
  return workerInitPromise;
}

export async function runOfflineOcr(
  file: File,
  onProgress?: (pct: number, status: string) => void
): Promise<string> {
  onProgress?.(8, 'กำลังปรับความคมชัดรูปสลิป...');
  const canvas = await preprocessForOcr(file);
  const worker = await getOcrWorker(onProgress);
  onProgress?.(60, 'กำลังอ่านข้อความบนสลิป...');
  const { data } = await worker.recognize(canvas);
  onProgress?.(98, 'กำลังวิเคราะห์และจำแนกหมวดหมู่...');
  return data.text || '';
}

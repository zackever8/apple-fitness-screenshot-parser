export interface PreprocessedImageResult {
  dataUrl: string;
  width: number;
  height: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode screenshot image.'));
    img.src = src;
  });
}

/**
 * Prepares an Apple Fitness dark-mode iOS screenshot for high-accuracy local Tesseract.js OCR:
 * 1. Crops out the top iOS status bar + circular nav icons (top ~10%) and bottom tab bar (bottom ~8%)
 *    so the phone's clock ("5:14") never confuses workout start time extraction.
 * 2. Upscales 2.4x (capped for memory safety) for crisp glyph recognition.
 * 3. Uses max(R, G, B) channel intensity so bright colored metrics (pink/red/cyan/lime/amber)
 *    retain full contrast alongside white text, stretches contrast, and inverts to dark-on-white.
 */
export async function preprocessAppleFitnessScreenshot(
  imageUrl: string
): Promise<PreprocessedImageResult> {
  const img = await loadImage(imageUrl);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  // Detect standard tall iPhone aspect ratio (~19.5:9) vs cropped card screenshot
  const aspectRatio = srcH / Math.max(1, srcW);
  const isFullPhoneScreenshot = aspectRatio >= 1.75;

  const cropTopRatio = isFullPhoneScreenshot ? 0.1 : 0.0;
  const cropBottomRatio = isFullPhoneScreenshot ? 0.085 : 0.0;

  const sx = 0;
  const sy = Math.round(srcH * cropTopRatio);
  const sw = srcW;
  const sh = Math.max(100, Math.round(srcH * (1 - cropTopRatio - cropBottomRatio)));

  // Target scale ~2.5x while keeping height bounded around 2000px for fast WebAssembly OCR
  const scale = Math.min(3.0, Math.max(1.8, 1950 / sh));
  const outW = Math.round(sw * scale);
  const outH = Math.round(sh * scale);

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  const imageData = ctx.getImageData(0, 0, outW, outH);
  const data = imageData.data;

  // Detect whether screenshot is dark-mode (Apple Fitness default) or light-mode
  let darkPixels = 0;
  const sampleStep = 16;
  let totalSampled = 0;
  for (let i = 0; i < data.length; i += 4 * sampleStep) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    if (lum < 85) darkPixels += 1;
    totalSampled += 1;
  }
  const isDarkMode = darkPixels / Math.max(1, totalSampled) > 0.55;

  if (isDarkMode) {
    // Detect if the top 25% of the cropped view contains an Apple Maps banner
    // (slate/blue mid-tone tiles), leaving HR Zone and modal screens untouched.
    const topCutoff = Math.floor(outH * 0.25);
    let mapTileSamples = 0;
    let totalTopSamples = 0;
    for (let y = 0; y < topCutoff; y += 4) {
      for (let x = 0; x < outW; x += 4) {
        const idx = (y * outW + x) * 4;
        const mr = data[idx];
        const mg = data[idx + 1];
        const mb = data[idx + 2];
        totalTopSamples += 1;
        if (
          mr >= 35 &&
          mr <= 135 &&
          mg >= 45 &&
          mg <= 145 &&
          mb >= 55 &&
          mb <= 165 &&
          mb >= mr + 6
        ) {
          mapTileSamples += 1;
        }
      }
    }
    const hasTopMapBanner = mapTileSamples / Math.max(1, totalTopSamples) > 0.28;
    const heroSuppressionHeight = Math.floor(outH * 0.36);

    // Black level ~24 (dark card surface), white ceiling ~215
    const low = 24;
    const high = 215;
    const range = high - low;

    for (let i = 0, px = 0; i < data.length; i += 4, px += 1) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      // Colored Apple Fitness numbers (e.g., #FA114F crimson, #FF3B30 coral, #00D8FF cyan)
      // have high max-channel energy even when perceived luminance is lower.
      const maxChan = Math.max(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const energy = 0.72 * maxChan + 0.28 * lum;

      if (hasTopMapBanner) {
        const py = Math.floor(px / outW);
        if (
          py < heroSuppressionHeight &&
          energy < 168 &&
          r < 140 &&
          g < 155 &&
          b < 170 &&
          b >= r + 4 &&
          b >= g - 8
        ) {
          data[i] = 255;
          data[i + 1] = 255;
          data[i + 2] = 255;
          data[i + 3] = 255;
          continue;
        }
      }

      let norm = (energy - low) / range;
      if (norm < 0) norm = 0;
      if (norm > 1) norm = 1;

      // Mild gamma lift so muted gray text ("December 1, 2026", "177", "128") stays crisp
      const boosted = Math.pow(norm, 0.78);
      const inverted = Math.round((1 - boosted) * 255);

      data[i] = inverted;
      data[i + 1] = inverted;
      data[i + 2] = inverted;
      data[i + 3] = 255;
    }
  } else {
    // Light mode contrast boost
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const clamped = Math.max(0, Math.min(255, Math.round((lum - 20) * 1.15)));
      data[i] = clamped;
      data[i + 1] = clamped;
      data[i + 2] = clamped;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: outW,
    height: outH,
  };
}

import {createWorker, PSM, type Worker} from 'tesseract.js';
import {preprocessAppleFitnessScreenshot} from './imagePreprocess';
import {parseAppleFitnessOcrText} from './appleFitnessParser';
import type {PartialFitnessExtraction, ScreenshotKind} from '../types/fitness';

let sharedWorkerPromise: Promise<Worker> | null = null;
let ocrQueue: Promise<void> = Promise.resolve();

async function getOcrWorker(): Promise<Worker> {
  if (!sharedWorkerPromise) {
    sharedWorkerPromise = (async () => {
      try {
        const worker = await createWorker('eng', 1);
        await worker.setParameters({
          tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
          preserve_interword_spaces: '1',
        });
        return worker;
      } catch (err) {
        sharedWorkerPromise = null;
        throw err;
      }
    })();
  }
  return sharedWorkerPromise;
}

async function resetBrokenWorker(): Promise<void> {
  const existing = sharedWorkerPromise;
  sharedWorkerPromise = null;
  if (!existing) return;
  try {
    const worker = await existing;
    await worker.terminate();
  } catch {
    // Ignore cleanup errors on already-failed worker
  }
}

export interface OcrRunResult {
  preprocessedUrl: string;
  rawText: string;
  detectedKind: ScreenshotKind;
  extracted: PartialFitnessExtraction;
}

export async function runLocalScreenshotOcr(
  previewUrl: string,
  onPhase?: (phase: 'preprocessing' | 'ocr', progress: number) => void
): Promise<OcrRunResult> {
  const execute = async (): Promise<OcrRunResult> => {
    onPhase?.('preprocessing', 0.15);
    const preprocessed = await preprocessAppleFitnessScreenshot(previewUrl);

    onPhase?.('ocr', 0.35);
    let rawText = '';
    try {
      const worker = await getOcrWorker();
      const result = await worker.recognize(preprocessed.dataUrl);
      rawText = result.data.text || '';
    } catch (err) {
      await resetBrokenWorker();
      throw err;
    }

    onPhase?.('ocr', 0.95);
    const extracted = parseAppleFitnessOcrText(rawText);

    return {
      preprocessedUrl: preprocessed.dataUrl,
      rawText,
      detectedKind: extracted.kind,
      extracted,
    };
  };

  const runPromise = ocrQueue.then(execute, execute);
  ocrQueue = runPromise.then(
    () => undefined,
    () => undefined
  );
  return runPromise;
}

export async function terminateOcrWorker(): Promise<void> {
  await resetBrokenWorker();
}

import React, {useState} from 'react';
import {X, RotateCcw} from 'lucide-react';
import type {UploadedScreenshot} from '../types/fitness';

interface OcrInspectorModalProps {
  screenshot: UploadedScreenshot | null;
  onClose: () => void;
  onReprocess: (id: string) => void;
}

export const OcrInspectorModal: React.FC<OcrInspectorModalProps> = ({
  screenshot,
  onClose,
  onReprocess,
}) => {
  const [tab, setTab] = useState<'preprocessed' | 'original' | 'text'>('preprocessed');

  if (!screenshot) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="OCR Inspector"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#14161B]">
        <div className="flex items-center justify-between gap-4 border-b border-white/[0.08] px-5 py-4">
          <div className="min-w-0">
            <h3 className="font-display text-base font-semibold text-[#F4F6FA] truncate">
              OCR Inspector
            </h3>
            <p className="text-xs text-[#9AA3B2] truncate">{screenshot.fileName}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onReprocess(screenshot.id)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.08] whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Re-run OCR
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#9AA3B2] hover:bg-white/[0.08] hover:text-[#F4F6FA]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 border-b border-white/[0.08] px-5 py-2.5">
          {(
            [
              ['preprocessed', 'Preprocessed (OCR Input)'],
              ['original', 'Original Screenshot'],
              ['text', 'Raw Extracted Text'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === id
                  ? 'bg-white/[0.12] text-[#F4F6FA]'
                  : 'text-[#9AA3B2] hover:text-[#F4F6FA]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 bg-[#090A0D]">
          {tab === 'preprocessed' && (
            <div className="flex justify-center">
              {screenshot.preprocessedUrl ? (
                <img
                  src={screenshot.preprocessedUrl}
                  alt="Preprocessed OCR frame"
                  className="max-h-[65vh] rounded-lg border border-white/10 object-contain"
                />
              ) : (
                <p className="text-xs text-[#9AA3B2]">
                  Preprocessed frame not generated yet.
                </p>
              )}
            </div>
          )}

          {tab === 'original' && (
            <div className="flex justify-center">
              <img
                src={screenshot.previewUrl}
                alt={screenshot.fileName}
                className="max-h-[65vh] rounded-lg border border-white/10 object-contain"
              />
            </div>
          )}

          {tab === 'text' && (
            <pre className="whitespace-pre-wrap rounded-xl border border-white/[0.08] bg-[#14161B] p-4 font-mono text-xs leading-relaxed text-[#F4F6FA]">
              {screenshot.rawText || '(No text extracted)'}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};

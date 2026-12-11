import React, {useRef, useState} from 'react';
import {Upload, Eye, Trash2, Layers, SplitSquareHorizontal} from 'lucide-react';
import type {UploadedScreenshot} from '../types/fitness';

interface CollectionOption {
  id: string;
  label: string;
}

interface DropzonePanelProps {
  activeCollectionId: string;
  activeCollectionLabel: string;
  collections: CollectionOption[];
  screenshots: UploadedScreenshot[];
  isProcessing: boolean;
  onFilesSelected: (files: File[]) => void;
  onInspectScreenshot: (id: string) => void;
  onRemoveScreenshot: (id: string) => void;
  onMoveScreenshot: (shotId: string, targetCollectionIdOrNew: string) => void;
  onSplitByThree: () => void;
  onClearAll: () => void;
}

function kindLabel(kind: UploadedScreenshot['detectedKind']): string {
  switch (kind) {
    case 'summary':
      return 'Summary Card';
    case 'hr_zones':
      return 'HR Zones & Recovery';
    case 'combined':
      return 'Full Summary + Zones';
    default:
      return 'Unclassified';
  }
}

export const DropzonePanel: React.FC<DropzonePanelProps> = ({
  activeCollectionId,
  activeCollectionLabel,
  collections,
  screenshots,
  isProcessing,
  onFilesSelected,
  onInspectScreenshot,
  onRemoveScreenshot,
  onMoveScreenshot,
  onSplitByThree,
  onClearAll,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const openFilePicker = () => {
    if (inputRef.current) {
      inputRef.current.value = '';
      inputRef.current.click();
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dropped = Array.from(e.dataTransfer.files).filter(
      (f) =>
        f.type.startsWith('image/') ||
        /\.(png|jpe?g|webp|gif|heic|heif|bmp|tiff?)$/i.test(f.name)
    );
    if (dropped.length > 0) {
      onFilesSelected(dropped);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (selected.length > 0) {
      onFilesSelected(selected);
    }
  };

  const showMoveControl = screenshots.length > 1 || collections.length > 1;
  const hasScreenshots = screenshots.length > 0;

  return (
    <div className="flex flex-col gap-3">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleFileInput}
      />

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={openFilePicker}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openFilePicker();
          }
        }}
        aria-label={`Upload Apple Fitness screenshots for ${activeCollectionLabel}`}
        className={`group cursor-pointer rounded-xl border border-dashed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A4FF00] ${
          hasScreenshots ? 'px-4 py-3' : 'p-5 sm:p-6'
        } ${
          isDragging
            ? 'border-[#A4FF00] bg-[#A4FF00]/10'
            : 'border-white/15 bg-[#090A0D]/70 hover:border-white/30 hover:bg-white/[0.03]'
        }`}
      >
        {hasScreenshots ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-[#A4FF00]">
                <Upload className="h-4 w-4" />
              </div>
              <span className="truncate text-xs font-medium text-[#9AA3B2]">
                Add more screenshots to this collection
              </span>
            </div>
            <span className="inline-flex min-h-[36px] shrink-0 items-center rounded-lg bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-[#F4F6FA] group-hover:bg-white/[0.14] whitespace-nowrap">
              + Choose
            </span>
          </div>
        ) : (
          <div className="flex flex-col items-center text-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/[0.06] text-[#A4FF00] transition-transform duration-150 group-hover:scale-105">
              <Upload className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <p className="font-display text-sm sm:text-base font-semibold text-[#F4F6FA]">
                Drop screenshots for {activeCollectionLabel}
              </p>
              <p className="text-xs leading-relaxed text-[#9AA3B2]">
                Select 1–5 screenshots for this workout (or drop all 9 at once and split by 3).
              </p>
            </div>
            <span className="mt-0.5 inline-flex min-h-[40px] items-center rounded-lg bg-white/[0.08] px-4 py-2 text-xs font-medium text-[#F4F6FA] transition-colors group-hover:bg-white/[0.14] whitespace-nowrap">
              Choose Screenshots
            </span>
          </div>
        )}
      </div>

      {/* Screenshot Queue */}
      {hasScreenshots && (
        <div className="rounded-xl border border-white/[0.07] bg-[#090A0D]/70 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-[#9AA3B2]">
              <Layers className="h-3.5 w-3.5 text-[#A4FF00]" />
              <span className="font-medium text-[#F4F6FA]">Screenshots</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{screenshots.length}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {screenshots.length >= 4 && (
                <button
                  type="button"
                  onClick={onSplitByThree}
                  title="Split every 3 screenshots into separate collections"
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-white/15 bg-white/[0.04] px-2.5 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0"
                >
                  <SplitSquareHorizontal className="h-3.5 w-3.5 text-[#A4FF00]" />
                  Split by 3
                </button>
              )}
              <button
                type="button"
                onClick={onClearAll}
                disabled={isProcessing}
                className="min-h-[32px] px-2 text-xs font-medium text-[#9AA3B2] hover:text-[#FF453A] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                Clear Set
              </button>
            </div>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {screenshots.map((shot) => (
              <div
                key={shot.id}
                className="flex flex-col gap-2 py-2.5 first:pt-1 last:pb-1"
              >
                <div className="flex items-center gap-3">
                  <img
                    src={shot.previewUrl}
                    alt={shot.fileName}
                    className="h-14 w-9 shrink-0 rounded-md border border-white/10 object-cover bg-black"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[#F4F6FA]">
                        {shot.fileName}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#9AA3B2]">
                        {shot.status === 'done'
                          ? 'Parsed'
                          : shot.status === 'error'
                          ? 'Error'
                          : shot.status === 'preprocessing'
                          ? 'Inverting'
                          : shot.status === 'ocr'
                          ? 'Reading OCR'
                          : 'Queued'}
                      </span>
                    </div>

                    {shot.status === 'done' ? (
                      <div className="flex items-center gap-1.5 text-[11px] text-[#9AA3B2]">
                        <span className="truncate">{kindLabel(shot.detectedKind)}</span>
                        {shot.extracted.workoutType && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#F4F6FA] truncate">
                              {shot.extracted.workoutType}
                            </span>
                          </>
                        )}
                        {shot.extracted.avgHr && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-[#FA114F] shrink-0">
                              {shot.extracted.avgHr} bpm
                            </span>
                          </>
                        )}
                      </div>
                    ) : shot.status === 'error' ? (
                      <p className="text-[11px] text-[#FF453A]">
                        {shot.errorMessage || 'OCR extraction failed.'}
                      </p>
                    ) : (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                        <div
                          className="h-full bg-[#A4FF00] transition-all duration-150"
                          style={{width: `${Math.round(shot.progress * 100)}%`}}
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onInspectScreenshot(shot.id)}
                      aria-label={`Inspect OCR for ${shot.fileName}`}
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#9AA3B2] hover:bg-white/[0.06] hover:text-[#F4F6FA] transition-colors"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveScreenshot(shot.id)}
                      aria-label={`Remove ${shot.fileName}`}
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#9AA3B2] hover:bg-white/[0.06] hover:text-[#FF453A] transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {showMoveControl && (
                  <div className="flex items-center justify-end gap-2 pl-12">
                    <label className="flex items-center gap-2 text-[11px] text-[#9AA3B2]">
                      <span className="whitespace-nowrap">Group:</span>
                      <select
                        aria-label={`Assign ${shot.fileName} to collection`}
                        value={activeCollectionId}
                        onChange={(e) => {
                          if (e.target.value !== activeCollectionId) {
                            onMoveScreenshot(shot.id, e.target.value);
                          }
                        }}
                        className="min-h-[32px] max-w-[190px] rounded-md border border-white/12 bg-[#090A0D] px-2 text-[11px] text-[#F4F6FA] focus:outline-none focus:ring-2 focus:ring-[#A4FF00]"
                      >
                        {collections.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                        <option value="__new__">+ New Collection</option>
                      </select>
                    </label>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

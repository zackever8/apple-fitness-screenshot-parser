import React, {useState} from 'react';
import {Check, Copy, Download, Trash2, Search} from 'lucide-react';
import {MASTER_SCHEMA} from '../config/masterSchema';
import {sessionToRowValues} from '../lib/exportUtils';
import type {WorkoutSession} from '../types/fitness';

interface HistoryViewProps {
  history: WorkoutSession[];
  onCopyAllTsv: () => void;
  onDownloadAllCsv: () => void;
  onDeleteEntry: (id: string) => void;
  onClearHistory: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  history,
  onCopyAllTsv,
  onDownloadAllCsv,
  onDeleteEntry,
  onClearHistory,
}) => {
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const filtered = history.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      item.workoutType.toLowerCase().includes(q) ||
      item.date.toLowerCase().includes(q) ||
      item.sessionFormat.toLowerCase().includes(q)
    );
  });

  const handleCopy = () => {
    onCopyAllTsv();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (history.length === 0) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-white/[0.08] bg-[#14161B] p-10 text-center space-y-2">
        <h2 className="font-display text-lg font-semibold text-[#F4F6FA]">
          No Logged Sessions Yet
        </h2>
        <p className="text-sm text-[#9AA3B2]">
          Sessions you export or submit to Google Forms are saved locally here for quick re-export.
        </p>
      </div>
    );
  }

  return (
    <section className="rounded-2xl border border-white/[0.08] bg-[#14161B] p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA3B2]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by date or workout..."
            className="min-h-[40px] w-full rounded-xl border border-white/15 bg-[#090A0D] pl-9 pr-3 text-xs text-[#F4F6FA] placeholder:text-[#6B7280] focus:outline-none focus:ring-2 focus:ring-[#A4FF00]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-3.5 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.1] whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#A4FF00]" />
                Copied All TSV
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy All TSV
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onDownloadAllCsv}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/15 bg-white/[0.04] px-3.5 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.1] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Download CSV
          </button>

          <button
            type="button"
            onClick={onClearHistory}
            className="min-h-[40px] px-3 text-xs font-medium text-[#9AA3B2] hover:text-[#FF453A] whitespace-nowrap"
          >
            Clear History
          </button>
        </div>
      </div>

      <div className="overflow-x-auto border-t border-white/[0.08]">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-white/[0.08] text-[11px] font-medium text-[#9AA3B2]">
              {MASTER_SCHEMA.map((col) => (
                <th key={col.key} className="py-2.5 px-3 whitespace-nowrap">
                  {col.header}
                </th>
              ))}
              <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
              <th className="py-2.5 px-2 text-right whitespace-nowrap">Remove</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06] font-mono text-xs tabular-nums">
            {filtered.map((item) => {
              const cells = sessionToRowValues(item, 'mmss');
              return (
                <tr
                  key={item.id}
                  className="hover:bg-white/[0.03] transition-colors h-10"
                >
                  {cells.map((cell, idx) => (
                    <td
                      key={`${item.id}-${idx}`}
                      className="py-2 px-3 whitespace-nowrap text-[#F4F6FA]"
                    >
                      {cell || '—'}
                    </td>
                  ))}
                  <td className="py-2 px-3 whitespace-nowrap font-sans text-xs">
                    {item.submissionStatus === 'submitted' ? (
                      <span className="text-[#A4FF00]">Submitted</span>
                    ) : (
                      <span className="text-[#9AA3B2]">Exported</span>
                    )}
                  </td>
                  <td className="py-2 px-2 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteEntry(item.id)}
                      aria-label={`Delete ${item.workoutType} row`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#9AA3B2] hover:text-[#FF453A]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};

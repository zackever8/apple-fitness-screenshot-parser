import React, {useState} from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Send,
  ExternalLink,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import {MASTER_SCHEMA} from '../config/masterSchema';
import {buildPrefilledReviewUrl} from '../lib/exportUtils';
import type {
  GoogleFormConfig,
  MasterFieldKey,
  WorkoutSession,
} from '../types/fitness';

interface SessionCardProps {
  session: WorkoutSession;
  formConfig: GoogleFormConfig;
  copiedSessionId: string | null;
  onUpdateField: (sessionId: string, key: MasterFieldKey, value: string) => void;
  onCopyTsv: (session: WorkoutSession) => void;
  onDownloadCsv: (session: WorkoutSession) => void;
  onSubmitForm: (session: WorkoutSession) => void;
  onDeleteSession: (sessionId: string) => void;
}

function parseSeconds(mmss: string): number {
  const m = mmss.trim().match(/^(\d{1,3}):(\d{2})$/);
  if (!m) return 0;
  return Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10);
}

const ZONE_BAR_COLORS: Record<string, string> = {
  zone1: '#32ADE6',
  zone2: '#00D8FF',
  zone3: '#A4FF00',
  zone4: '#FF9F0A',
  zone5: '#FA114F',
};

export const SessionCard: React.FC<SessionCardProps> = ({
  session,
  formConfig,
  copiedSessionId,
  onUpdateField,
  onCopyTsv,
  onDownloadCsv,
  onSubmitForm,
  onDeleteSession,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const hasFormConfigured = Boolean(formConfig.formResponseUrl);
  const hasBoundFields = Object.values(formConfig.entryBindings).some((v) =>
    Boolean(v && v.trim())
  );
  const prefilledReviewUrl =
    hasFormConfigured && hasBoundFields
      ? buildPrefilledReviewUrl(session, formConfig, 'mmss')
      : null;

  const zoneSeconds = [
    {key: 'zone1', sec: parseSeconds(session.zone1)},
    {key: 'zone2', sec: parseSeconds(session.zone2)},
    {key: 'zone3', sec: parseSeconds(session.zone3)},
    {key: 'zone4', sec: parseSeconds(session.zone4)},
    {key: 'zone5', sec: parseSeconds(session.zone5)},
  ];
  const totalZoneSec = zoneSeconds.reduce((acc, z) => acc + z.sec, 0);

  const missingRequiredCount = MASTER_SCHEMA.filter(
    (f) => f.key !== 'minHr' && !(session[f.key] ?? '').trim()
  ).length;

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#090A0D]/70 p-4 space-y-3.5">
      {/* Parsed Summary Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-display text-base font-semibold text-[#F4F6FA] truncate">
              {session.workoutType || 'Untitled Workout'}
            </h4>
            {session.submissionStatus === 'submitted' && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#C084FC]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Submitted
              </span>
            )}
            {session.submissionStatus === 'failed' && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#FF453A]">
                <AlertCircle className="h-3.5 w-3.5" />
                Submit Failed
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs tabular-nums text-[#9AA3B2]">
            <span className="text-[#F4F6FA]">{session.date || 'No date'}</span>
            <span aria-hidden="true">·</span>
            <span>{session.startTime || 'No time'}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#FFD60A]">{session.durationMins || '--:--:--'}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#FF453A]">
              {session.activeCalories ? `${session.activeCalories} kcal` : '-- kcal'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-[#FA114F]">
              {session.avgHr ? `${session.avgHr} bpm` : '-- bpm'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            missingRequiredCount > 0 && !isExpanded
              ? 'border-[#FF9F0A]/45 bg-[#FF9F0A]/10 text-[#FF9F0A]'
              : 'border-white/15 bg-white/[0.04] text-[#F4F6FA] hover:bg-white/[0.1]'
          }`}
        >
          <span>
            {isExpanded
              ? 'Hide Fields'
              : missingRequiredCount > 0
              ? `Edit Fields (${missingRequiredCount} empty)`
              : 'Edit Fields'}
          </span>
          {isExpanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* HR Zone Visual Distribution Strip */}
      {totalZoneSec > 0 && (
        <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
          {zoneSeconds.map((z) => {
            if (z.sec <= 0) return null;
            const pct = (z.sec / totalZoneSec) * 100;
            return (
              <div
                key={z.key}
                style={{
                  width: `${pct}%`,
                  backgroundColor: ZONE_BAR_COLORS[z.key],
                }}
                title={`${z.key.toUpperCase()}: ${Math.round(pct)}%`}
              />
            );
          })}
        </div>
      )}

      {/* Expandable 13 Confirmed Master Columns Editable Grid */}
      {isExpanded && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-3 border-t border-white/[0.07] pt-3.5">
          {MASTER_SCHEMA.map((field) => {
            const val = session[field.key] ?? '';
            const isMissingRequired = field.key !== 'minHr' && !val.trim();

            return (
              <label key={field.key} className="flex flex-col gap-1 min-w-0">
                <span
                  className="truncate text-[11px] font-medium"
                  style={{color: isMissingRequired ? '#FF9F0A' : '#9AA3B2'}}
                  title={field.header}
                >
                  {field.header}
                </span>
                <input
                  type="text"
                  inputMode={field.inputMode}
                  value={val}
                  placeholder={field.placeholder}
                  onChange={(e) => onUpdateField(session.id, field.key, e.target.value)}
                  className={`min-h-[40px] w-full rounded-lg border bg-[#14161B] px-2.5 py-1.5 font-mono text-sm tabular-nums text-[#F4F6FA] placeholder:text-[#6B7280] focus:outline-none focus:ring-2 focus:ring-[#A4FF00] ${
                    isMissingRequired
                      ? 'border-[#FF9F0A]/40'
                      : 'border-white/[0.08] focus:border-transparent'
                  }`}
                />
              </label>
            );
          })}
        </div>
      )}

      {session.submissionError && (
        <p className="rounded-lg border border-[#FF453A]/30 bg-[#FF453A]/10 px-3 py-2 text-xs text-[#FF453A]">
          {session.submissionError}
        </p>
      )}

      {/* Per-Collection Quick Actions (visible when expanded or when user wants single-row actions) */}
      {isExpanded && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.07] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onCopyTsv(session)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0"
            >
              {copiedSessionId === session.id ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#A4FF00]" />
                  Copied TSV
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Row
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => onDownloadCsv(session)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>

            {prefilledReviewUrl && (
              <a
                href={prefilledReviewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/[0.08] px-3 py-1.5 text-xs font-medium text-[#9AA3B2] hover:text-[#F4F6FA] hover:border-white/20 transition-colors whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Pre-filled Link
              </a>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onDeleteSession(session.id)}
              className="min-h-[38px] px-2.5 text-xs font-medium text-[#9AA3B2] hover:text-[#FF453A] transition-colors whitespace-nowrap shrink-0"
            >
              Clear Row
            </button>

            <button
              type="button"
              disabled={session.submissionStatus === 'submitting'}
              onClick={() => onSubmitForm(session)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 ${
                session.submissionStatus === 'submitted'
                  ? 'bg-[#7C3AED] text-white hover:bg-[#6D28D9]'
                  : 'bg-[#A4FF00] text-[#090A0D] hover:bg-[#B8FF33]'
              }`}
            >
              {session.submissionStatus === 'submitting' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Sending...
                </>
              ) : session.submissionStatus === 'submitted' ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Send Again
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  Send This Row
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

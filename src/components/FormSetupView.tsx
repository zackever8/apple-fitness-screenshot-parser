import React, {useEffect, useState} from 'react';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  Sparkles,
  AlertCircle,
  Trash2,
  Send,
} from 'lucide-react';
import {DEFAULT_GOOGLE_FORM_CONFIG, MASTER_SCHEMA} from '../config/masterSchema';
import {buildGoogleFormPayload, parsePrefilledGoogleFormUrl} from '../lib/exportUtils';
import type {
  DiscoveredFormField,
  GoogleFormConfig,
  MasterFieldKey,
  WorkoutSession,
} from '../types/fitness';

interface FormSetupViewProps {
  config: GoogleFormConfig;
  onSaveConfig: (next: GoogleFormConfig) => void;
}

const TEST_WORKOUT_SESSION: WorkoutSession = {
  id: 'test-session',
  date: '2026-12-01',
  startTime: '4:56 PM',
  workoutType: 'Test Workout (Climbing)',
  sessionFormat: 'stationary',
  durationMins: '00:22:44',
  activeCalories: '208',
  avgHr: '135',
  minHr: '98',
  maxHr: '177',
  zone1: '10:55',
  zone2: '06:00',
  zone3: '03:13',
  zone4: '01:56',
  zone5: '00:39',
  sourceScreenshotIds: [],
  submissionStatus: 'draft',
  createdAt: new Date().toISOString(),
};

function normalizeHeaderForMatch(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function autoMatchFields(
  fields: DiscoveredFormField[],
  existingBindings: Record<MasterFieldKey, string>
): Record<MasterFieldKey, string> {
  const next = {...existingBindings};

  for (const col of MASTER_SCHEMA) {
    if (next[col.key]) continue;
    const colNorm = normalizeHeaderForMatch(col.header);
    const shortNorm = normalizeHeaderForMatch(col.shortLabel);

    const match = fields.find((f) => {
      const fNorm = normalizeHeaderForMatch(f.title);
      return (
        fNorm === colNorm ||
        fNorm.includes(colNorm) ||
        colNorm.includes(fNorm) ||
        (shortNorm.length >= 4 && fNorm.includes(shortNorm))
      );
    });

    if (match) {
      next[col.key] = match.entryId;
    }
  }

  return next;
}

export const FormSetupView: React.FC<FormSetupViewProps> = ({
  config,
  onSaveConfig,
}) => {
  const [urlInput, setUrlInput] = useState(config.formUrl || '');
  const [isInspecting, setIsInspecting] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [testResult, setTestResult] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  useEffect(() => {
    setUrlInput(config.formUrl || '');
  }, [config.formUrl]);

  const handleInspectOrParseUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = urlInput.trim();
    if (!raw) return;

    setStatusMessage(null);
    setTestResult(null);

    if (raw.includes('entry.')) {
      try {
        const parsed = parsePrefilledGoogleFormUrl(raw);
        const syntheticFields: DiscoveredFormField[] = parsed.entries.map((item, idx) => ({
          entryId: item.entryId,
          title: item.sampleValue ? `Sample: "${item.sampleValue}"` : `Entry ${idx + 1}`,
          typeCode: 0,
          required: false,
        }));

        const nextBindings = {...config.entryBindings};
        if (parsed.entries.length === MASTER_SCHEMA.length) {
          MASTER_SCHEMA.forEach((col, i) => {
            if (!nextBindings[col.key]) {
              nextBindings[col.key] = parsed.entries[i].entryId;
            }
          });
        }

        onSaveConfig({
          ...config,
          formUrl: raw,
          formResponseUrl: parsed.formResponseUrl,
          formTitle: config.formTitle || 'Pre-filled Google Form',
          discoveredFields: syntheticFields,
          entryBindings: nextBindings,
        });

        setStatusMessage({
          type: 'success',
          text: `Connected! Extracted ${parsed.entries.length} entry IDs from your pre-filled link.`,
        });
        return;
      } catch (err) {
        setStatusMessage({
          type: 'error',
          text: err instanceof Error ? err.message : 'Invalid pre-filled URL.',
        });
        return;
      }
    }

    setIsInspecting(true);
    try {
      const response = await fetch('/api/google-form/inspect', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({formUrl: raw}),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not inspect Google Form.');
      }

      const fields: DiscoveredFormField[] = Array.isArray(data.fields) ? data.fields : [];
      const fieldTypes: Record<string, number> = {};
      for (const f of fields) {
        fieldTypes[f.entryId] = f.typeCode;
      }

      const matchedBindings = autoMatchFields(fields, config.entryBindings);

      onSaveConfig({
        formUrl: raw,
        formResponseUrl: data.formResponseUrl,
        formTitle: data.formTitle || 'Connected Google Form',
        fieldTypes,
        discoveredFields: fields,
        entryBindings: matchedBindings,
      });

      setStatusMessage({
        type: 'success',
        text: `Connected "${data.formTitle}" and found ${fields.length} form questions.`,
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to inspect form.',
      });
    } finally {
      setIsInspecting(false);
    }
  };

  const handleSendTestData = async () => {
    if (!config.formResponseUrl) return;
    setTestResult(null);

    const payload = buildGoogleFormPayload(TEST_WORKOUT_SESSION, config, 'mmss');
    if (Object.keys(payload).length === 0) {
      setTestResult({
        type: 'error',
        text: 'Bind at least one Google Form entry ID below before sending test data.',
      });
      return;
    }

    setIsSendingTest(true);
    try {
      const response = await fetch('/api/google-form/submit', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          formResponseUrl: config.formResponseUrl,
          entries: payload,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || 'Google Form rejected the test payload.');
      }

      setTestResult({
        type: 'success',
        text: `Test row submitted (HTTP ${data.status}). Check your linked Google Sheet to verify the columns.`,
      });
    } catch (err) {
      setTestResult({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to send test row.',
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleAutoMatch = () => {
    const matched = autoMatchFields(config.discoveredFields, config.entryBindings);
    onSaveConfig({...config, entryBindings: matched});
  };

  const handleBindingChange = (key: MasterFieldKey, entryId: string) => {
    onSaveConfig({
      ...config,
      entryBindings: {
        ...config.entryBindings,
        [key]: entryId.trim(),
      },
    });
  };

  const handleCopyHardcodedConfig = async () => {
    const snippet = JSON.stringify(config.entryBindings, null, 2);
    await navigator.clipboard.writeText(snippet);
    setCopiedSnippet(true);
    setTimeout(() => setCopiedSnippet(false), 1800);
  };

  const boundCount = Object.values(config.entryBindings).filter((v) =>
    /^entry\.\d+$/.test(v.trim())
  ).length;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="rounded-2xl border border-white/[0.08] bg-[#14161B] p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-[#F4F6FA]">
            Google Form Connection
          </h2>
          <p className="text-sm text-[#9AA3B2]">
            Paste your Google Form public link (<span className="font-mono text-xs text-[#F4F6FA]">viewform</span> or{' '}
            <span className="font-mono text-xs text-[#F4F6FA]">forms.gle</span>) or a Pre-filled Link. Apple Health Bridge posts structured{' '}
            <span className="font-mono text-xs text-[#F4F6FA]">entry.*</span> payloads directly to your form without requesting Google account or Sheets access.
          </p>
        </div>

        <form onSubmit={handleInspectOrParseUrl} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9AA3B2]" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://docs.google.com/forms/d/e/.../viewform"
              className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#090A0D] pl-10 pr-4 text-sm text-[#F4F6FA] placeholder:text-[#6B7280] focus:outline-none focus:ring-2 focus:ring-[#A4FF00]"
            />
          </div>
          <button
            type="submit"
            disabled={isInspecting || !urlInput.trim()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#A4FF00] px-5 text-sm font-semibold text-[#090A0D] hover:bg-[#B8FF33] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isInspecting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Inspecting...
              </>
            ) : (
              'Connect Form'
            )}
          </button>
        </form>

        {statusMessage && (
          <div
            className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              statusMessage.type === 'success'
                ? 'border-[#A4FF00]/30 bg-[#A4FF00]/10 text-[#A4FF00]'
                : 'border-[#FF453A]/30 bg-[#FF453A]/10 text-[#FF453A]'
            }`}
          >
            {statusMessage.type === 'success' ? (
              <Check className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
        )}

        {config.formResponseUrl && (
          <div className="space-y-4 border-t border-white/[0.07] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9AA3B2]">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-semibold text-[#F4F6FA]">
                  {config.formTitle || 'Connected Form'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#A4FF00]">
                  {boundCount} / {MASTER_SCHEMA.length} columns bound
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setUrlInput('');
                  setStatusMessage(null);
                  setTestResult(null);
                  onSaveConfig(DEFAULT_GOOGLE_FORM_CONFIG);
                }}
                className="inline-flex items-center gap-1 text-xs text-[#9AA3B2] hover:text-[#FF453A] whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </div>

            {/* Send Test Data Offer */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#090A0D] p-4">
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-semibold text-[#F4F6FA]">
                  Verify Connection with Test Data
                </p>
                <p className="font-mono text-[11px] text-[#9AA3B2] truncate">
                  2026-12-01 · 4:56 PM · Test Workout (Climbing) · 00:22:44 · 208 kcal · 135 bpm
                </p>
              </div>
              <button
                type="button"
                disabled={isSendingTest || boundCount === 0}
                onClick={handleSendTestData}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[#A4FF00] px-4 text-xs font-semibold text-[#090A0D] hover:bg-[#B8FF33] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isSendingTest ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Sending Test...
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    Send Test Data
                  </>
                )}
              </button>
            </div>

            {testResult && (
              <div
                className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  testResult.type === 'success'
                    ? 'border-[#A4FF00]/30 bg-[#A4FF00]/10 text-[#A4FF00]'
                    : 'border-[#FF453A]/30 bg-[#FF453A]/10 text-[#FF453A]'
                }`}
              >
                {testResult.type === 'success' ? (
                  <Check className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{testResult.text}</span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Hard-Coded Master Headers -> Entry ID Binding Table */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#14161B] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-[#F4F6FA]">
              Master Header Bindings
            </h3>
            <p className="text-xs text-[#9AA3B2]">
              Your 13 confirmed Google Sheet headers mapped to Google Form <span className="font-mono">entry.&lt;id&gt;</span> fields.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {config.discoveredFields.length > 0 && (
              <button
                type="button"
                onClick={handleAutoMatch}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.08] whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#A4FF00]" />
                Auto-Match
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyHardcodedConfig}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.08] whitespace-nowrap"
            >
              {copiedSnippet ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#A4FF00]" />
                  Copied IDs
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Entry JSON
                </>
              )}
            </button>
          </div>
        </div>

        <div className="divide-y divide-white/[0.06] border-t border-white/[0.08]">
          {MASTER_SCHEMA.map((col, idx) => {
            const currentEntry = config.entryBindings[col.key] || '';
            return (
              <div
                key={col.key}
                className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 py-3"
              >
                <div className="md:col-span-5 flex items-center gap-2.5 min-w-0">
                  <span className="font-mono text-xs tabular-nums text-[#6B7280] w-5 shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="text-sm font-medium text-[#F4F6FA] truncate">
                    {col.header}
                  </span>
                </div>

                <div className="md:col-span-7 flex flex-col sm:flex-row gap-2">
                  {config.discoveredFields.length > 0 && (
                    <select
                      aria-label={`Select Google Form question for ${col.header}`}
                      value={
                        config.discoveredFields.some((f) => f.entryId === currentEntry)
                          ? currentEntry
                          : ''
                      }
                      onChange={(e) => handleBindingChange(col.key, e.target.value)}
                      className="min-h-[40px] flex-1 rounded-lg border border-white/15 bg-[#090A0D] px-3 text-xs text-[#F4F6FA] focus:outline-none focus:ring-2 focus:ring-[#A4FF00]"
                    >
                      <option value="">Select form question...</option>
                      {config.discoveredFields.map((f) => (
                        <option key={f.entryId} value={f.entryId}>
                          {f.title} ({f.entryId})
                        </option>
                      ))}
                    </select>
                  )}

                  <input
                    type="text"
                    value={currentEntry}
                    onChange={(e) => handleBindingChange(col.key, e.target.value)}
                    placeholder="entry.123456789"
                    className="min-h-[40px] w-full sm:w-44 rounded-lg border border-white/15 bg-[#090A0D] px-3 font-mono text-xs text-[#F4F6FA] placeholder:text-[#6B7280] focus:outline-none focus:ring-2 focus:ring-[#A4FF00]"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

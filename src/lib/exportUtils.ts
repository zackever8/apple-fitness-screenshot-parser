import {MASTER_SCHEMA} from '../config/masterSchema';
import {mmssToMinutes} from './appleFitnessParser';
import type {
  GoogleFormConfig,
  MasterFieldKey,
  WorkoutSession,
  ZoneExportFormat,
} from '../types/fitness';

function formatFieldValue(
  session: WorkoutSession,
  key: MasterFieldKey,
  zoneFormat: ZoneExportFormat
): string {
  const val = session[key] ?? '';
  if (
    zoneFormat === 'mins' &&
    (key === 'zone1' || key === 'zone2' || key === 'zone3' || key === 'zone4' || key === 'zone5')
  ) {
    return mmssToMinutes(val);
  }
  return val;
}

function sanitizeSpreadsheetCell(value: string): string {
  // Guard against spreadsheet formula injection (=, +, -, @) while preserving pure negative numbers if ever needed
  if (/^[=+\-@\t\r]/.test(value) && !/^-\d+(\.\d+)?$/.test(value)) {
    return `'${value}`;
  }
  return value;
}

export function sessionToRowValues(
  session: WorkoutSession,
  zoneFormat: ZoneExportFormat
): string[] {
  return MASTER_SCHEMA.map((field) => formatFieldValue(session, field.key, zoneFormat));
}

export function sessionsToTsv(
  sessions: WorkoutSession[],
  zoneFormat: ZoneExportFormat,
  includeHeaders = false
): string {
  const rows: string[] = [];
  if (includeHeaders) {
    rows.push(MASTER_SCHEMA.map((f) => f.header).join('\t'));
  }
  for (const session of sessions) {
    const cells = sessionToRowValues(session, zoneFormat).map((cell) =>
      sanitizeSpreadsheetCell(cell).replace(/[\t\r\n]+/g, ' ')
    );
    rows.push(cells.join('\t'));
  }
  return rows.join('\n');
}

function escapeCsvCell(value: string): string {
  const safe = sanitizeSpreadsheetCell(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function sessionsToCsv(
  sessions: WorkoutSession[],
  zoneFormat: ZoneExportFormat
): string {
  const headerLine = MASTER_SCHEMA.map((f) => escapeCsvCell(f.header)).join(',');
  const dataLines = sessions.map((session) =>
    sessionToRowValues(session, zoneFormat).map(escapeCsvCell).join(',')
  );
  return [headerLine, ...dataLines].join('\n');
}

/**
 * Parses a pasted Google Form Pre-filled Link (e.g., ?usp=pp_url&entry.123=val...)
 * and returns the formResponse URL plus discovered entry.<id> keys.
 */
export function parsePrefilledGoogleFormUrl(rawUrl: string): {
  formResponseUrl: string;
  entries: {entryId: string; sampleValue: string}[];
} {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'docs.google.com') {
    throw new Error('Pre-filled link must be an HTTPS docs.google.com/forms URL.');
  }

  let pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname.endsWith('/viewform')) {
    pathname = pathname.slice(0, -'/viewform'.length) + '/formResponse';
  } else if (!pathname.endsWith('/formResponse')) {
    pathname = pathname + '/formResponse';
  }

  const entries: {entryId: string; sampleValue: string}[] = [];
  for (const [key, value] of parsed.searchParams.entries()) {
    if (/^entry\.\d+$/.test(key)) {
      entries.push({entryId: key, sampleValue: value});
    }
  }

  return {
    formResponseUrl: `${parsed.origin}${pathname}`,
    entries,
  };
}

function parseStartTimeTo24Hour(startTime: string): {hour: string; minute: string} | null {
  const m = startTime.trim().match(/^(\d{1,2}):(\d{2})(?:\s*([AP]M))?$/i);
  if (!m) return null;
  let hour = Number.parseInt(m[1], 10);
  const minute = m[2];
  const mer = m[3]?.toUpperCase();
  if (mer === 'PM' && hour < 12) hour += 12;
  if (mer === 'AM' && hour === 12) hour = 0;
  return {hour: String(hour), minute};
}

/**
 * Builds the exact URL-encoded entry.<id> payload for Google Forms,
 * expanding native Date (typeCode 9) and Time (typeCode 10) fields automatically.
 */
export function buildGoogleFormPayload(
  session: WorkoutSession,
  config: GoogleFormConfig,
  zoneFormat: ZoneExportFormat
): Record<string, string> {
  const payload: Record<string, string> = {};

  for (const field of MASTER_SCHEMA) {
    const entryId = config.entryBindings[field.key]?.trim();
    if (!entryId || !/^entry\.\d+$/.test(entryId)) continue;

    const value = formatFieldValue(session, field.key, zoneFormat).trim();
    if (!value) continue;

    const typeCode = config.fieldTypes[entryId];

    // Google Forms native Date question (typeCode 9)
    if (typeCode === 9 && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split('-');
      payload[`${entryId}_year`] = y;
      payload[`${entryId}_month`] = String(Number.parseInt(m, 10));
      payload[`${entryId}_day`] = String(Number.parseInt(d, 10));
      continue;
    }

    // Google Forms native Time question (typeCode 10)
    if (typeCode === 10) {
      const parsedTime = parseStartTimeTo24Hour(value);
      if (parsedTime) {
        payload[`${entryId}_hour`] = parsedTime.hour;
        payload[`${entryId}_minute`] = parsedTime.minute;
        continue;
      }
    }

    payload[entryId] = value;
  }

  return payload;
}

export function buildPrefilledReviewUrl(
  session: WorkoutSession,
  config: GoogleFormConfig,
  zoneFormat: ZoneExportFormat
): string | null {
  if (!config.formResponseUrl) return null;
  const viewUrl = config.formResponseUrl.replace(/\/formResponse$/, '/viewform');
  const url = new URL(viewUrl);
  url.searchParams.set('usp', 'pp_url');

  const payload = buildGoogleFormPayload(session, config, zoneFormat);
  for (const [key, value] of Object.entries(payload)) {
    // Pre-filled link uses entry.X=YYYY-MM-DD for native dates too
    if (key.endsWith('_year') || key.endsWith('_month') || key.endsWith('_day') || key.endsWith('_hour') || key.endsWith('_minute')) {
      continue;
    }
    url.searchParams.set(key, value);
  }

  // Also include raw Date / Start Time if they were split for POST
  for (const field of MASTER_SCHEMA) {
    const entryId = config.entryBindings[field.key]?.trim();
    if (!entryId) continue;
    const val = formatFieldValue(session, field.key, zoneFormat).trim();
    if (val && !url.searchParams.has(entryId)) {
      url.searchParams.set(entryId, val);
    }
  }

  return url.toString();
}

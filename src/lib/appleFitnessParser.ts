import type {
  PartialFitnessExtraction,
  ScreenshotKind,
  SessionFormat,
  UploadedScreenshot,
  WorkoutSession,
} from '../types/fitness';

const MONTHS: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

const KNOWN_MOVEMENT_TYPES = [
  'Outdoor Cycle',
  'Indoor Cycle',
  'Outdoor Run',
  'Indoor Run',
  'Outdoor Walk',
  'Indoor Walk',
  'Hiking',
  'Rowing',
  'Pool Swim',
  'Open Water Swim',
  'Swimming',
  'Elliptical',
  'Stair Stepper',
  'Paddling',
  'Cross Country Skiing',
  'Downhill Skiing',
  'Snowboarding',
  'Skating',
];

const KNOWN_STATIONARY_TYPES = [
  'Climbing',
  'Traditional Strength Training',
  'Functional Strength Training',
  'Strength Training',
  'Yoga',
  'Core Training',
  'Pilates',
  'HIIT',
  'High Intensity Interval Training',
  'Mixed Cardio',
  'Cooldown',
  'Flexibility',
  'Mind & Body',
  'Barre',
  'Kickboxing',
  'Boxing',
  'Jump Rope',
  'Dance',
];

const ALL_KNOWN_TYPES = [...KNOWN_MOVEMENT_TYPES, ...KNOWN_STATIONARY_TYPES];

function normalizeNumericToken(raw: string): string {
  return raw
    .replace(/[OoQD]/g, '0')
    .replace(/[Il|!]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/[Zz]/g, '2')
    .replace(/[Bb]/g, '8');
}

function normalizeMmSs(raw: string): string | undefined {
  const cleaned = normalizeNumericToken(raw).replace(/[.,;]/g, ':').replace(/\s+/g, '');
  let m = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) {
    // Handle colonless 4-digit OCR strings like "1055" -> "10:55", "0313" -> "03:13"
    m = cleaned.match(/^(\d{2})(\d{2})$/);
  }
  if (!m) return undefined;
  const mins = Number.parseInt(m[1], 10);
  const secs = Number.parseInt(m[2], 10);
  if (Number.isNaN(mins) || Number.isNaN(secs) || secs > 59) return undefined;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationHhMmSs(durationRaw: string): string | undefined {
  const cleaned = normalizeNumericToken(durationRaw).replace(/[.,;]/g, ':').replace(/\s+/g, '');
  const parts = cleaned.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return undefined;

  let totalSeconds = 0;
  if (parts.length === 3) {
    totalSeconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else if (parts.length === 2) {
    totalSeconds = parts[0] * 60 + parts[1];
  } else {
    return undefined;
  }

  if (totalSeconds <= 0) return undefined;
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function secondsToHhMmSs(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function mmssToMinutes(mmss: string): string {
  const trimmed = mmss.trim();
  if (!trimmed) return '';
  const m = trimmed.match(/^(\d{1,3}):(\d{2})$/);
  if (!m) return trimmed;
  const totalSec = Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10);
  return (totalSec / 60).toFixed(2);
}

function inferStartMeridiem(
  startHour: number,
  endHour: number,
  endMeridiem: string
): string {
  const mer = endMeridiem.toUpperCase();
  if (mer !== 'AM' && mer !== 'PM') return '';
  if (mer === 'PM' && startHour === 11 && endHour === 12) return 'AM';
  if (mer === 'PM' && startHour > endHour && endHour !== 12 && startHour !== 12) {
    return 'AM';
  }
  if (mer === 'AM' && startHour === 11 && endHour === 12) return 'PM';
  if (mer === 'AM' && startHour > endHour && endHour !== 12 && startHour !== 12) {
    return 'PM';
  }
  return mer;
}

function parseDateAndTimes(text: string): {
  date?: string;
  startTime?: string;
  endTime?: string;
} {
  const fullMatch = text.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2})[,.\s]+(\d{1,2}[:.]\d{2})\s*([AP]M)?\s*[–—\-~to]+\s*(\d{1,2}[:.]\d{2})\s*([AP]M)?/i
  );

  if (fullMatch) {
    const monthNum = MONTHS[fullMatch[1].toLowerCase()];
    const dayNum = fullMatch[2].padStart(2, '0');
    const year = fullMatch[3];
    const sRaw = fullMatch[4].replace('.', ':');
    const eRaw = fullMatch[6].replace('.', ':');
    const sMerExplicit = fullMatch[5]?.toUpperCase();
    const eMerExplicit = fullMatch[7]?.toUpperCase();

    const [sh] = sRaw.split(':').map((n) => Number.parseInt(n, 10));
    const [eh] = eRaw.split(':').map((n) => Number.parseInt(n, 10));
    const sMer =
      sMerExplicit ||
      (eMerExplicit ? inferStartMeridiem(sh, eh, eMerExplicit) : '');

    return {
      date: monthNum ? `${year}-${monthNum}-${dayNum}` : undefined,
      startTime: sMer ? `${sRaw} ${sMer}` : sRaw,
      endTime: eMerExplicit ? `${eRaw} ${eMerExplicit}` : eRaw,
    };
  }

  const dateOnly = text.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(20\d{2})\b/i
  );
  if (dateOnly) {
    const monthNum = MONTHS[dateOnly[1].toLowerCase()];
    const dayNum = dateOnly[2].padStart(2, '0');
    return {
      date: monthNum ? `${dateOnly[3]}-${monthNum}-${dayNum}` : undefined,
    };
  }

  return {};
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({length: n + 1}, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

function normalizeWorkoutMatchText(str: string): string {
  return str
    .toLowerCase()
    .replace(/[0]/g, 'o')
    .replace(/[1|!]/g, 'l')
    .replace(/rn/g, 'm')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isHeroNoiseLine(line: string): boolean {
  return (
    /workout details|apple watch|washington|heart rate|zone \d|weather|humidity|air quality|effort|add effort/i.test(
      line
    ) ||
    /,\s*[A-Z]{2}\s*$/.test(line) ||
    /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(line) ||
    /^\d+(?:\.\d+)?\s*(?:CAL|0AL|KCAL|MI|KM|BPM|8PM)\b/i.test(line)
  );
}

function detectWorkoutType(lines: string[], fullText: string): string | undefined {
  // 1. Exact known-type match allowing line breaks between words (e.g., "Traditional\nStrength Training")
  for (const known of ALL_KNOWN_TYPES) {
    const pattern = known
      .split(/\s+/)
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('\\s+');
    if (new RegExp(`\\b${pattern}\\b`, 'i').test(fullText)) {
      return known;
    }
  }

  // 2. Fuzzy match top hero lines (single lines and 2-line wraps) against known workout types
  const topLines = lines.slice(0, 10).map((l) => l.trim()).filter(Boolean);
  const candidates: string[] = [];
  for (let i = 0; i < topLines.length; i += 1) {
    if (isHeroNoiseLine(topLines[i])) continue;
    candidates.push(topLines[i]);
    if (i + 1 < topLines.length && !isHeroNoiseLine(topLines[i + 1])) {
      candidates.push(`${topLines[i]} ${topLines[i + 1]}`);
    }
  }

  let bestKnownMatch: {name: string; score: number} | null = null;
  for (const cand of candidates) {
    const normCand = normalizeWorkoutMatchText(cand);
    if (normCand.length < 4) continue;

    for (const known of ALL_KNOWN_TYPES) {
      const normKnown = known.toLowerCase();
      const maxLen = Math.max(normCand.length, normKnown.length);
      const dist = levenshteinDistance(normCand, normKnown);
      const sim = 1 - dist / maxLen;

      // Also check token-level containment for noisy tails (e.g. "trengtin Ir LLL I" -> "Strength Training")
      const candWords = normCand.split(' ').filter((w) => w.length >= 3);
      const knownWords = normKnown.split(' ');
      let wordHits = 0;
      let hasDistinctiveStemHit = false;
      for (const kw of knownWords) {
        if (
          candWords.some((cw) => {
            const wSim = 1 - levenshteinDistance(cw, kw) / Math.max(cw.length, kw.length);
            if (wSim >= 0.62) {
              if (kw.length >= 7 && kw !== 'outdoor' && kw !== 'indoor' && kw !== 'training') {
                hasDistinctiveStemHit = true;
              }
              return true;
            }
            return false;
          })
        ) {
          wordHits += 1;
        }
      }
      const tokenScore = wordHits / knownWords.length;
      const combinedScore = Math.max(
        sim,
        tokenScore * 0.85,
        hasDistinctiveStemHit ? 0.66 + tokenScore * 0.1 : 0
      );

      if (combinedScore >= 0.66) {
        if (
          !bestKnownMatch ||
          combinedScore > bestKnownMatch.score ||
          (Math.abs(combinedScore - bestKnownMatch.score) < 0.03 &&
            known.length > bestKnownMatch.name.length)
        ) {
          bestKnownMatch = {name: known, score: combinedScore};
        }
      }
    }
  }

  if (bestKnownMatch) {
    return bestKnownMatch.name;
  }

  // 3. Generic fallback: line(s) right above headline CAL/MI/KM or Date
  for (let i = 0; i < Math.min(lines.length, 8); i += 1) {
    const line = lines[i].trim();
    if (!line || line.length < 3 || line.length > 36) continue;
    if (isHeroNoiseLine(line)) continue;
    if (/^\d/.test(line)) continue;
    if (
      lines[i + 1] &&
      /(\d+(?:\.\d+)?\s*(?:CAL|MI|KM)|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))/i.test(
        lines[i + 1]
      )
    ) {
      const prevLine = i > 0 ? lines[i - 1].trim() : '';
      const combined =
        prevLine &&
        prevLine.length >= 3 &&
        prevLine.length <= 28 &&
        !isHeroNoiseLine(prevLine) &&
        !/^\d/.test(prevLine)
          ? `${prevLine} ${line}`
          : line;
      return combined.replace(/[^a-zA-Z0-9 &/-]/g, '').trim();
    }
  }

  return undefined;
}

function detectSessionFormat(
  workoutType: string | undefined,
  text: string,
  hasMovementStats: boolean
): SessionFormat {
  if (hasMovementStats) return 'movement';
  if (workoutType) {
    const lower = workoutType.toLowerCase();
    if (KNOWN_MOVEMENT_TYPES.some((t) => lower.includes(t.toLowerCase()))) {
      return 'movement';
    }
    if (
      /cycle|cycling|bike|biking|run|running|walk|walking|hike|hiking|swim|row|ski|skate/i.test(
        lower
      )
    ) {
      return 'movement';
    }
  }
  if (/Distance|Avg\.?\s*Speed|Avg\.?\s*Pace|Elevation\s*Gain/i.test(text)) {
    return 'movement';
  }
  return 'stationary';
}

function extractNumberAfterLabel(text: string, labelPattern: RegExp): string | undefined {
  const match = text.match(labelPattern);
  if (!match || !match[1]) return undefined;
  const cleaned = normalizeNumericToken(match[1]).replace(/[^\d.]/g, '');
  if (!cleaned) return undefined;
  return cleaned;
}

/**
 * Extracts Heart Rate Zones 1-5 robustly, tolerating:
 * - Misread Zone labels ("Zone?", "Zone |", "Zone", "Zones", "Zoned")
 * - Colored progress bar artifacts ("em", "=m", "ee—", "*", "»")
 * - Colonless OCR timestamps ("1055" -> "10:55", "0313" -> "03:13", "0000" -> "00:00")
 */
function extractAllZones(lines: string[]): {
  zone1?: string;
  zone2?: string;
  zone3?: string;
  zone4?: string;
  zone5?: string;
} {
  const result: Record<number, string> = {};
  const zoneCandidateLines: {line: string; explicitNum?: number; time?: string}[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Identify lines belonging to the Zone 1-5 table
    const looksLikeZoneLabel = /^Zone[s\sd?|1-5\b]/i.test(line) || /\bZone\s*[1-5|?sd]/i.test(line);
    const hasBpmRangeHint =
      /(?:<1\d{2}|1[2-7]\d\s*[-–—]\s*1[3-8]\d|1[5-9]\d\+|\b(?:8PM|BPM|8pm)\b)/i.test(line);

    if (!looksLikeZoneLabel && !(hasBpmRangeHint && /\b\d{1,2}[:.]\d{2}\b/.test(line))) {
      continue;
    }

    // Strip the trailing BPM range (e.g. "<136BPM", "137-147BPM", "169+8PM") so range digits never confuse the duration
    const rangeCutoff = line.search(/(?:<\s*1\d{2}|1\d{2}\s*[-–—]\s*1\d{2}|1\d{2}\s*\+)/);
    const beforeRange = rangeCutoff > 0 ? line.slice(0, rangeCutoff) : line;

    // Strip the "Zone N" prefix token
    const afterLabel = beforeRange.replace(/^Zone[sd?|1-5\s]*/i, '').trim();

    // Check explicit zone number if clearly present at start
    const explicitMatch = line.match(/^Zone\s*([1-5])\b/i);
    const explicitNum = explicitMatch ? Number.parseInt(explicitMatch[1], 10) : undefined;

    // Find MM:SS or 4-digit MMSS duration token
    const colonMatch = afterLabel.match(/([0-9OoIl|]{1,2}[:.][0-9OoIl|]{2})/);
    const fourDigitMatch = afterLabel.match(/\b([0-9OoIl|]{4})\b/);

    let time: string | undefined;
    if (colonMatch && colonMatch[1]) {
      time = normalizeMmSs(colonMatch[1]);
    } else if (fourDigitMatch && fourDigitMatch[1]) {
      time = normalizeMmSs(fourDigitMatch[1]);
    }

    if (looksLikeZoneLabel || time) {
      zoneCandidateLines.push({line, explicitNum, time});
    }
  }

  // First pass: assign explicit Zone 1-5 matches
  zoneCandidateLines.forEach((entry, idx) => {
    if (entry.explicitNum && entry.time) {
      result[entry.explicitNum] = entry.time;
    } else if (entry.time && idx < 5 && !result[idx + 1]) {
      result[idx + 1] = entry.time;
    }
  });

  // Second pass: if we got <= 5 sequential Zone rows, fill any missing slot by row order
  if (zoneCandidateLines.length >= 2 && zoneCandidateLines.length <= 6) {
    zoneCandidateLines.slice(0, 5).forEach((entry, idx) => {
      const zNum = idx + 1;
      if (!result[zNum] && entry.time) {
        result[zNum] = entry.time;
      }
    });
  }

  return {
    zone1: result[1],
    zone2: result[2],
    zone3: result[3],
    zone4: result[4],
    zone5: result[5],
  };
}

function extractAvgHeartRate(lines: string[], fullText: string): string | undefined {
  // 1. Explicit "135 BPM AVG" (from HR graph card) or "Average: 135BPM" (from Workout Details modal)
  const avgExplicitMatch = fullText.match(
    /(?:([0-9OoIl|]{2,3})\s*(?:BPM|8PM)\s*AVG|Average\s*[:.]?\s*([0-9OoIl|]{2,3})\s*(?:BPM|8PM|B8PM))/i
  );
  const rawExplicit = avgExplicitMatch?.[1] || avgExplicitMatch?.[2];
  if (rawExplicit) {
    const val = Number.parseInt(normalizeNumericToken(rawExplicit), 10);
    if (val >= 35 && val <= 230) return String(val);
  }

  // 2. Scan near "Avg. Heart Rate" requiring a BPM / 8PM suffix so "258CAL" can NEVER match!
  const avgLabelIdx = lines.findIndex((l) => /Avg\.?\s*Heart\s*Rate/i.test(l));
  if (avgLabelIdx >= 0) {
    const windowText = lines.slice(avgLabelIdx, avgLabelIdx + 3).join(' ');
    const bpmMatch = windowText.match(/([0-9OoIl|]{2,3})\s*(?:BPM|8PM|B8PM)/i);
    if (bpmMatch && bpmMatch[1]) {
      const val = Number.parseInt(normalizeNumericToken(bpmMatch[1]), 10);
      if (val >= 35 && val <= 230) return String(val);
    }
  }

  // 3. Global fallback: "Avg. Heart Rate" followed within 60 chars by NNN BPM/8PM
  const globalMatch = fullText.match(
    /Avg\.?\s*Heart\s*Rate[\s\S]{0,60}?([0-9OoIl|]{2,3})\s*(?:BPM|8PM)/i
  );
  if (globalMatch && globalMatch[1]) {
    const val = Number.parseInt(normalizeNumericToken(globalMatch[1]), 10);
    if (val >= 35 && val <= 230) return String(val);
  }

  return undefined;
}

/**
 * Extracts Min–Max HR from the Apple Fitness Workout Details modal (e.g., "101–177BPM" on the "Average: 135BPM" line),
 * while strictly ignoring HR Zone range rows ("137-147BPM", "148-157BPM", etc.).
 */
function extractHeartRateRange(
  lines: string[],
  avgHr?: string
): {minHr?: string; maxHr?: string} {
  const avgNum = avgHr ? Number.parseInt(avgHr, 10) : 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Strictly skip Zone rows
    if (/^Zone|Estimated\s*time|<\s*1\d{2}|1\d{2}\s*\+/i.test(line)) continue;

    const rangeMatches = Array.from(
      line.matchAll(/([0-9OoIl|]{2,3})\s*[-–—~]\s*([0-9OoIl|]{2,3})\s*(?:BPM|8PM|B8PM)/gi)
    );
    for (const m of rangeMatches) {
      const minNum = Number.parseInt(normalizeNumericToken(m[1]), 10);
      const maxNum = Number.parseInt(normalizeNumericToken(m[2]), 10);
      if (Number.isNaN(minNum) || Number.isNaN(maxNum)) continue;
      if (minNum < 35 || maxNum > 230 || minNum >= maxNum) continue;
      if (avgNum > 0 && (minNum > avgNum || maxNum < avgNum)) continue;

      return {
        minHr: String(minNum),
        maxHr: String(maxNum),
      };
    }
  }

  return {};
}

function normalizeCalorieToken(raw: string): string {
  return normalizeNumericToken(raw.replace(/\//g, '7')).replace(/[^\d]/g, '');
}

function extractCalories(lines: string[], fullText: string): {
  activeCalories?: string;
  totalCalories?: string;
} {
  let activeCalories: string | undefined;
  let totalCalories: string | undefined;

  // Handle 2-column row: "Active Calories   Total Calories" followed by "35CAL   50CAL"
  const calPairIdx = lines.findIndex(
    (l) => /Active\s*Calories/i.test(l) && /Total/i.test(l)
  );
  if (calPairIdx >= 0 && lines[calPairIdx + 1]) {
    const calMatches = Array.from(
      lines[calPairIdx + 1].matchAll(/([0-9OoIl|/]{1,4})\s*(?:CAL|0AL|KCAL)/gi)
    );
    if (calMatches[0]?.[1]) {
      activeCalories = normalizeCalorieToken(calMatches[0][1]) || undefined;
    }
    if (calMatches[1]?.[1]) {
      totalCalories = normalizeCalorieToken(calMatches[1][1]) || undefined;
    }
  }

  if (!activeCalories) {
    const m = fullText.match(
      /Active\s*Calories[\s\S]{0,45}?([0-9OoIl|/]{1,4})\s*(?:CAL|0AL|KCAL)/i
    );
    if (m?.[1]) activeCalories = normalizeCalorieToken(m[1]) || undefined;
  }
  if (!activeCalories) {
    const headlineCal = fullText.match(/([0-9OoIl|/]{1,4})\s*(?:CAL|KCAL)\b/i);
    if (headlineCal?.[1]) activeCalories = normalizeCalorieToken(headlineCal[1]) || undefined;
  }

  if (!totalCalories) {
    const m = fullText.match(
      /Total\s*Calories[\s\S]{0,45}?([0-9OoIl|/]{1,4})\s*(?:CAL|0AL|KCAL)/i
    );
    if (m?.[1]) totalCalories = normalizeCalorieToken(m[1]) || undefined;
  }

  return {activeCalories, totalCalories};
}

function extractGraphPeakHr(text: string, avgHr?: string): string | undefined {
  const postIdx = text.search(/Post[-\s]?Workout\s+Heart\s*Rate/i);
  const zoneIdx = text.search(/Zone\s*[1|?]/i);
  const cutoffCandidates = [postIdx, zoneIdx].filter((n) => n > 0);
  const cutoff = cutoffCandidates.length > 0 ? Math.min(...cutoffCandidates) : text.length;

  const hrSectionStart = text.search(/Heart\s*Rate/i);
  const sliceStart = hrSectionStart >= 0 ? hrSectionStart : 0;
  const graphSlice = text.slice(sliceStart, cutoff);

  const avgNum = avgHr ? Number.parseInt(avgHr, 10) : 0;

  const lines = graphSlice
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const candidates: number[] = [];
  for (const line of lines) {
    if (/BPM|8PM|AVG|Zone|:\d{2}|Workout|Details|Effort|Calories|Time/i.test(line)) continue;
    const matches = line.match(/\b([89]\d|1\d{2}|2[0-2]\d)\b/g);
    if (!matches) continue;
    for (const token of matches) {
      const val = Number.parseInt(normalizeNumericToken(token), 10);
      if (val >= 90 && val <= 225) {
        candidates.push(val);
      }
    }
  }

  if (candidates.length > 0) {
    const valid = avgNum > 0 ? candidates.filter((v) => v >= avgNum) : candidates;
    if (valid.length > 0) {
      return String(Math.max(...valid));
    }
  }

  return undefined;
}

export function classifyScreenshotKind(text: string): ScreenshotKind {
  const hasSummary =
    /Workout\s*Details|Workout\s*Time|Active\s*Calories|Total\s*Calories/i.test(text);
  const hasZones =
    /Zone\s*[1-5|?]|Estimated\s*time\s*in\s*each\s*heart\s*rate\s*zone|Post[-\s]?Workout\s*Heart\s*Rate/i.test(
      text
    );

  if (hasSummary && hasZones) return 'combined';
  if (hasSummary) return 'summary';
  if (hasZones) return 'hr_zones';
  return 'unknown';
}

export function parseAppleFitnessOcrText(rawText: string): PartialFitnessExtraction {
  const text = rawText.replace(/\r\n/g, '\n');
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const kind = classifyScreenshotKind(text);
  const {date, startTime, endTime} = parseDateAndTimes(text);
  const workoutType = detectWorkoutType(lines, text);

  // Duration ("Workout Time \n 0:22:44" -> "00:22:44")
  let durationRaw: string | undefined;
  const durationMatch = text.match(
    /Workout\s*Time[\s\S]{0,45}?([0-9OoIl|]{1,2}[:.][0-9OoIl|]{2}(?:[:.][0-9OoIl|]{2})?)/i
  );
  if (durationMatch && durationMatch[1]) {
    durationRaw = normalizeNumericToken(durationMatch[1]).replace(/\./g, ':');
  } else {
    const hmsMatch = text.match(/\b([0-9]:[0-5]\d:[0-5]\d)\b/);
    if (hmsMatch) durationRaw = hmsMatch[1];
  }
  const durationFormatted = durationRaw ? formatDurationHhMmSs(durationRaw) : undefined;

  const {activeCalories, totalCalories} = extractCalories(lines, text);
  const avgHr = extractAvgHeartRate(lines, text);

  const rangeHr = extractHeartRateRange(lines, avgHr);

  const minHr =
    rangeHr.minHr ||
    extractNumberAfterLabel(
      text,
      /(?:Min|Low|Lowest)\.?\s*Heart\s*Rate[\s\S]{0,30}?([0-9OoIl|]{2,3})\s*(?:BPM|8PM)?/i
    );

  let maxHr =
    rangeHr.maxHr ||
    extractNumberAfterLabel(
      text,
      /(?:Max|Peak)\.?\s*Heart\s*Rate[\s\S]{0,30}?([0-9OoIl|]{2,3})\s*(?:BPM|8PM)?/i
    );
  if (!maxHr) {
    maxHr = extractGraphPeakHr(text, avgHr);
  }

  const {zone1, zone2, zone3, zone4, zone5} = extractAllZones(lines);

  const distanceMi = extractNumberAfterLabel(
    text,
    /Distance[\s\S]{0,35}?([0-9OoIl|]+\.[0-9OoIl|]+)\s*(?:MI|KM)?/i
  );
  const avgSpeedMph = extractNumberAfterLabel(
    text,
    /Avg\.?\s*Speed[\s\S]{0,35}?([0-9OoIl|]+(?:\.[0-9OoIl|]+)?)\s*(?:MPH|KMH)?/i
  );
  const elevationGainFt = extractNumberAfterLabel(
    text,
    /Elevation\s*Gain[\s\S]{0,35}?([0-9OoIl|]+)\s*(?:FT|M)?/i
  );

  const hasMovementStats = Boolean(distanceMi || avgSpeedMph || elevationGainFt);
  const sessionFormatHint = detectSessionFormat(workoutType, text, hasMovementStats);

  const post1Match = text.match(/1\s*MIN[\s\S]{0,20}?(\d{2,3})\s*(?:BPM|8PM)/i);
  const post2Match = text.match(/2\s*MIN[\s\S]{0,20}?(\d{2,3})\s*(?:BPM|8PM)/i);

  let fallbackGraphStartTime = startTime;
  if (!fallbackGraphStartTime && kind === 'hr_zones') {
    const axisMatch = text.match(/\b(\d{1,2}:\d{2})\s+\d{1,2}:\d{2}\s+\d{1,2}:\d{2}\b/);
    if (axisMatch) {
      fallbackGraphStartTime = axisMatch[1];
    }
  }

  let finalDuration = durationFormatted;
  if (!finalDuration && zone1 && zone2 && zone3 && zone4 && zone5) {
    const sumSec = [zone1, zone2, zone3, zone4, zone5].reduce((acc, z) => {
      const [m, s] = z.split(':').map((n) => Number.parseInt(n, 10));
      return acc + (Number.isNaN(m) || Number.isNaN(s) ? 0 : m * 60 + s);
    }, 0);
    if (sumSec > 0) {
      finalDuration = secondsToHhMmSs(sumSec);
    }
  }

  return {
    kind,
    sessionFormatHint,
    date,
    startTime: fallbackGraphStartTime,
    endTime,
    workoutType,
    durationRaw,
    durationMins: finalDuration,
    activeCalories,
    totalCalories,
    avgHr,
    minHr,
    maxHr,
    zone1,
    zone2,
    zone3,
    zone4,
    zone5,
    distanceMi,
    avgSpeedMph,
    elevationGainFt,
    postWorkout1MinBpm: post1Match?.[1],
    postWorkout2MinBpm: post2Match?.[1],
  };
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Merges 1-5 screenshots belonging to ONE single workout package into ONE WorkoutSession row.
 */
export function createSessionFromScreenshots(
  shots: UploadedScreenshot[],
  existingSession?: WorkoutSession | null
): WorkoutSession {
  const ordered = [...shots].sort((a, b) => {
    const rank = (k: ScreenshotKind) =>
      k === 'summary' ? 0 : k === 'combined' ? 1 : k === 'hr_zones' ? 2 : 3;
    return rank(a.detectedKind) - rank(b.detectedKind);
  });

  const merged: PartialFitnessExtraction = {kind: 'combined'};
  for (const shot of ordered) {
    const ext = shot.extracted;
    if (ext.date && !merged.date) merged.date = ext.date;
    if (ext.startTime && (!merged.startTime || shot.detectedKind === 'summary')) {
      merged.startTime = ext.startTime;
    }
    if (ext.endTime && !merged.endTime) merged.endTime = ext.endTime;
    if (ext.workoutType && !merged.workoutType) merged.workoutType = ext.workoutType;
    if (ext.durationRaw && !merged.durationRaw) merged.durationRaw = ext.durationRaw;
    if (ext.durationMins && (!merged.durationMins || shot.detectedKind === 'summary')) {
      merged.durationMins = ext.durationMins;
    }
    if (ext.activeCalories && !merged.activeCalories) merged.activeCalories = ext.activeCalories;
    if (ext.totalCalories && !merged.totalCalories) merged.totalCalories = ext.totalCalories;
    if (ext.avgHr && !merged.avgHr) merged.avgHr = ext.avgHr;
    if (ext.minHr && !merged.minHr) merged.minHr = ext.minHr;
    if (ext.maxHr) {
      if (
        !merged.maxHr ||
        Number.parseInt(ext.maxHr, 10) > Number.parseInt(merged.maxHr, 10)
      ) {
        merged.maxHr = ext.maxHr;
      }
    }
    if (ext.zone1 && !merged.zone1) merged.zone1 = ext.zone1;
    if (ext.zone2 && !merged.zone2) merged.zone2 = ext.zone2;
    if (ext.zone3 && !merged.zone3) merged.zone3 = ext.zone3;
    if (ext.zone4 && !merged.zone4) merged.zone4 = ext.zone4;
    if (ext.zone5 && !merged.zone5) merged.zone5 = ext.zone5;
    if (ext.distanceMi && !merged.distanceMi) merged.distanceMi = ext.distanceMi;
    if (ext.avgSpeedMph && !merged.avgSpeedMph) merged.avgSpeedMph = ext.avgSpeedMph;
    if (ext.elevationGainFt && !merged.elevationGainFt) {
      merged.elevationGainFt = ext.elevationGainFt;
    }
    if (ext.sessionFormatHint === 'movement') {
      merged.sessionFormatHint = 'movement';
    }
  }

  const sessionFormat: SessionFormat =
    merged.sessionFormatHint ||
    detectSessionFormat(
      merged.workoutType,
      shots.map((s) => s.rawText).join('\n'),
      Boolean(merged.distanceMi || merged.avgSpeedMph || merged.elevationGainFt)
    );

  return {
    id: existingSession?.id || crypto.randomUUID(),
    date: merged.date || existingSession?.date || getTodayIso(),
    startTime: merged.startTime || existingSession?.startTime || '',
    endTime: merged.endTime || existingSession?.endTime,
    workoutType:
      merged.workoutType ||
      existingSession?.workoutType ||
      (sessionFormat === 'movement' ? 'Outdoor Cycle' : 'Workout'),
    sessionFormat,
    durationMins: merged.durationMins || existingSession?.durationMins || '',
    durationRaw: merged.durationRaw || existingSession?.durationRaw,
    activeCalories: merged.activeCalories || existingSession?.activeCalories || '',
    totalCalories: merged.totalCalories || existingSession?.totalCalories,
    avgHr: merged.avgHr || existingSession?.avgHr || '',
    minHr: merged.minHr || existingSession?.minHr || '',
    maxHr: merged.maxHr || existingSession?.maxHr || '',
    zone1: merged.zone1 || existingSession?.zone1 || '',
    zone2: merged.zone2 || existingSession?.zone2 || '',
    zone3: merged.zone3 || existingSession?.zone3 || '',
    zone4: merged.zone4 || existingSession?.zone4 || '',
    zone5: merged.zone5 || existingSession?.zone5 || '',
    distanceMi: merged.distanceMi || existingSession?.distanceMi,
    avgSpeedMph: merged.avgSpeedMph || existingSession?.avgSpeedMph,
    elevationGainFt: merged.elevationGainFt || existingSession?.elevationGainFt,
    sourceScreenshotIds: ordered.map((s) => s.id),
    submissionStatus: 'draft',
    createdAt: existingSession?.createdAt || new Date().toISOString(),
  };
}

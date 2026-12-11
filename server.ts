import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

interface DiscoveredFormField {
  entryId: string;
  title: string;
  typeCode: number;
  required: boolean;
  options?: string[];
}

const ALLOWED_FIELD_KEYS = [
  'date',
  'startTime',
  'workoutType',
  'durationMins',
  'activeCalories',
  'avgHr',
  'minHr',
  'maxHr',
  'zone1',
  'zone2',
  'zone3',
  'zone4',
  'zone5',
] as const;

interface StoredFormConfig {
  formUrl: string;
  formResponseUrl: string;
  formTitle: string;
  entryBindings: Record<string, string>;
  fieldTypes: Record<string, number>;
  discoveredFields: DiscoveredFormField[];
}

const DATA_DIR = path.resolve(__dirname, '.data');
const FORM_CONFIG_FILE = path.resolve(DATA_DIR, 'form-config.json');

if (!FORM_CONFIG_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid persistence path configuration.');
}

function createEmptyEntryBindings(): Record<string, string> {
  const bindings: Record<string, string> = {};
  for (const key of ALLOWED_FIELD_KEYS) {
    bindings[key] = '';
  }
  return bindings;
}

function sanitizeFormConfig(raw: unknown): StoredFormConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid form configuration payload.');
  }
  const obj = raw as Record<string, unknown>;

  const rawFormUrl = typeof obj.formUrl === 'string' ? obj.formUrl.trim().slice(0, 2048) : '';
  const rawResponseUrl =
    typeof obj.formResponseUrl === 'string' ? obj.formResponseUrl.trim().slice(0, 2048) : '';

  const formUrl = rawFormUrl ? validateGoogleFormUrl(rawFormUrl, true).toString() : '';
  const formResponseUrl = rawResponseUrl ? toFormResponseUrl(rawResponseUrl) : '';
  const formTitle = typeof obj.formTitle === 'string' ? obj.formTitle.trim().slice(0, 200) : '';

  const entryBindings = createEmptyEntryBindings();
  if (obj.entryBindings && typeof obj.entryBindings === 'object' && !Array.isArray(obj.entryBindings)) {
    const rawBindings = obj.entryBindings as Record<string, unknown>;
    for (const key of ALLOWED_FIELD_KEYS) {
      const val = rawBindings[key];
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed === '' || /^entry\.\d+$/.test(trimmed)) {
          entryBindings[key] = trimmed;
        }
      }
    }
  }

  const fieldTypes: Record<string, number> = {};
  if (obj.fieldTypes && typeof obj.fieldTypes === 'object' && !Array.isArray(obj.fieldTypes)) {
    for (const [key, val] of Object.entries(obj.fieldTypes as Record<string, unknown>)) {
      if (/^entry\.\d+$/.test(key) && typeof val === 'number' && Number.isFinite(val)) {
        fieldTypes[key] = Math.trunc(val);
      }
    }
  }

  const discoveredFields: DiscoveredFormField[] = [];
  if (Array.isArray(obj.discoveredFields)) {
    for (const item of obj.discoveredFields.slice(0, 100)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const f = item as Record<string, unknown>;
      const entryId = typeof f.entryId === 'string' ? f.entryId.trim() : '';
      if (!/^entry\.\d+$/.test(entryId)) continue;
      const title =
        typeof f.title === 'string' && f.title.trim() ? f.title.trim().slice(0, 200) : entryId;
      const typeCode =
        typeof f.typeCode === 'number' && Number.isFinite(f.typeCode) ? Math.trunc(f.typeCode) : 0;
      const required = Boolean(f.required);
      const options = Array.isArray(f.options)
        ? f.options
            .filter((opt): opt is string => typeof opt === 'string')
            .map((opt) => opt.slice(0, 200))
            .slice(0, 50)
        : undefined;

      discoveredFields.push({
        entryId,
        title,
        typeCode,
        required,
        ...(options && options.length > 0 ? {options} : {}),
      });
    }
  }

  return {
    formUrl,
    formResponseUrl,
    formTitle,
    entryBindings,
    fieldTypes,
    discoveredFields,
  };
}

function readPersistedFormConfig(): StoredFormConfig | null {
  try {
    if (!fs.existsSync(FORM_CONFIG_FILE)) return null;
    const raw = fs.readFileSync(FORM_CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return sanitizeFormConfig(parsed);
  } catch {
    return null;
  }
}

function writePersistedFormConfig(config: StoredFormConfig): void {
  fs.mkdirSync(DATA_DIR, {recursive: true});
  const tmpPath = `${FORM_CONFIG_FILE}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2), 'utf8');
  fs.renameSync(tmpPath, FORM_CONFIG_FILE);
}

function validateGoogleFormUrl(rawUrl: string, allowShortLink = false): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Please provide a valid Google Form URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Google Form URL must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Invalid credentials in URL.');
  }

  const isDocsForms =
    parsed.hostname === 'docs.google.com' && parsed.pathname.startsWith('/forms/');
  const isShortForm = allowShortLink && parsed.hostname === 'forms.gle';

  if (!isDocsForms && !isShortForm) {
    throw new Error(
      allowShortLink
        ? 'URL must belong to docs.google.com/forms or forms.gle.'
        : 'URL must belong to docs.google.com/forms.'
    );
  }

  return parsed;
}

async function fetchWithValidatedRedirects(
  initialUrl: string,
  allowShortLink: boolean,
  maxRedirects = 3
): Promise<{response: Response; finalUrl: string}> {
  let currentUrl = validateGoogleFormUrl(initialUrl, allowShortLink).toString();

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const response = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'AppleHealthBridge/1.0',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: AbortSignal.timeout(10000),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Redirect missing Location header.');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = validateGoogleFormUrl(nextUrl, false).toString();
      continue;
    }

    return {response, finalUrl: currentUrl};
  }

  throw new Error('Too many redirects while resolving Google Form URL.');
}

function toFormResponseUrl(viewOrActionUrl: string): string {
  const parsed = validateGoogleFormUrl(viewOrActionUrl, false);
  let pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname.endsWith('/viewform')) {
    pathname = pathname.slice(0, -'/viewform'.length) + '/formResponse';
  } else if (!pathname.endsWith('/formResponse')) {
    pathname = pathname + '/formResponse';
  }
  return `${parsed.origin}${pathname}`;
}

function extractPublicLoadData(html: string): {
  formTitle: string;
  fields: DiscoveredFormField[];
} {
  const titleMatch = html.match(/<title>([^<]*)<\/title>/i);
  const rawTitle = titleMatch ? titleMatch[1].replace(/\s*-\s*Google Forms\s*$/i, '').trim() : 'Google Form';

  const marker = 'FB_PUBLIC_LOAD_DATA_';
  const markerIndex = html.indexOf(marker);
  if (markerIndex === -1) {
    throw new Error(
      'Could not inspect form fields automatically. Verify the form is public, or paste a Pre-filled Google Form link instead.'
    );
  }

  const eqIndex = html.indexOf('=', markerIndex);
  const startBracket = html.indexOf('[', eqIndex);
  if (startBracket === -1) {
    throw new Error('Form metadata structure could not be read.');
  }

  // Walk balanced brackets while respecting string literals
  let depth = 0;
  let inString = false;
  let escaped = false;
  let endBracket = -1;

  for (let i = startBracket; i < html.length; i += 1) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        endBracket = i;
        break;
      }
    }
  }

  if (endBracket === -1) {
    throw new Error('Incomplete form metadata payload.');
  }

  const jsonSlice = html.slice(startBracket, endBracket + 1);
  const parsed = JSON.parse(jsonSlice) as unknown[];
  const formBlock = Array.isArray(parsed[1]) ? parsed[1] : [];
  const rawItems = Array.isArray(formBlock[1]) ? formBlock[1] : [];
  const formTitle =
    typeof formBlock[8] === 'string' && formBlock[8].trim()
      ? formBlock[8].trim()
      : rawTitle;

  const fields: DiscoveredFormField[] = [];
  for (const rawItem of rawItems) {
    if (!Array.isArray(rawItem)) continue;
    const title = typeof rawItem[1] === 'string' ? rawItem[1].trim() : '';
    const typeCode = typeof rawItem[3] === 'number' ? rawItem[3] : 0;
    const inputGroups = Array.isArray(rawItem[4]) ? rawItem[4] : [];

    for (const group of inputGroups) {
      if (!Array.isArray(group)) continue;
      const numericId = group[0];
      if (typeof numericId !== 'number' && typeof numericId !== 'string') continue;
      const required = group[2] === 1;
      const optionsRaw = Array.isArray(group[1]) ? group[1] : [];
      const options = optionsRaw
        .map((opt) => (Array.isArray(opt) && typeof opt[0] === 'string' ? opt[0] : null))
        .filter((v): v is string => v !== null);

      fields.push({
        entryId: `entry.${numericId}`,
        title: title || `Field ${numericId}`,
        typeCode,
        required,
        options: options.length > 0 ? options : undefined,
      });
    }
  }

  return {formTitle, fields};
}

async function startServer() {
  const app = express();
  app.use(express.json({limit: '1mb'}));

  app.get('/api/form-config', (_req, res) => {
    const config = readPersistedFormConfig();
    res.json({config});
  });

  app.post('/api/form-config', (req, res) => {
    try {
      const payload =
        req.body && typeof req.body === 'object' && 'config' in req.body
          ? (req.body as {config: unknown}).config
          : req.body;
      const sanitized = sanitizeFormConfig(payload);
      writePersistedFormConfig(sanitized);
      res.json({ok: true, config: sanitized});
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save form configuration.';
      res.status(400).json({ok: false, error: message});
    }
  });

  app.post('/api/google-form/inspect', async (req, res) => {
    try {
      const formUrl = typeof req.body?.formUrl === 'string' ? req.body.formUrl : '';
      if (!formUrl) {
        res.status(400).json({error: 'Form URL is required.'});
        return;
      }

      const {response, finalUrl} = await fetchWithValidatedRedirects(formUrl, true);
      if (!response.ok) {
        res.status(400).json({
          error: `Google Form returned HTTP ${response.status}. Confirm the form is open to anyone with the link.`,
        });
        return;
      }

      const html = await response.text();
      const {formTitle, fields} = extractPublicLoadData(html);
      const formResponseUrl = toFormResponseUrl(finalUrl);

      res.json({
        formTitle,
        formResponseUrl,
        fields,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to inspect Google Form.';
      res.status(400).json({error: message});
    }
  });

  app.post('/api/google-form/submit', async (req, res) => {
    try {
      const rawUrl =
        typeof req.body?.formResponseUrl === 'string' ? req.body.formResponseUrl : '';
      const rawEntries = req.body?.entries;

      if (!rawUrl || !rawEntries || typeof rawEntries !== 'object' || Array.isArray(rawEntries)) {
        res.status(400).json({error: 'formResponseUrl and entries object are required.'});
        return;
      }

      const formResponseUrl = toFormResponseUrl(rawUrl);
      const params = new URLSearchParams();

      for (const [key, value] of Object.entries(rawEntries as Record<string, unknown>)) {
        if (!/^entry\.\d+(_year|_month|_day|_hour|_minute)?$/.test(key)) {
          continue;
        }
        if (value === null || value === undefined) continue;
        params.append(key, String(value));
      }

      if ([...params.keys()].length === 0) {
        res.status(400).json({error: 'No valid Google Form entry.<id> fields were provided.'});
        return;
      }

      const response = await fetch(formResponseUrl, {
        method: 'POST',
        redirect: 'manual',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          'User-Agent': 'AppleHealthBridge/1.0',
        },
        body: params.toString(),
        signal: AbortSignal.timeout(10000),
      });

      if (response.status >= 200 && response.status < 400) {
        res.json({ok: true, status: response.status});
        return;
      }

      res.status(400).json({
        ok: false,
        status: response.status,
        error: `Google Form rejected submission (HTTP ${response.status}). Check required fields or Date/Time field types.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to submit to Google Form.';
      res.status(400).json({ok: false, error: message});
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Apple Health Bridge server listening on http://localhost:${PORT}`);
  });
}

startServer();

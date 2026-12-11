import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Copy,
  Check,
  Download,
  Send,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Loader2,
  Clock,
} from 'lucide-react';
import {
  DEFAULT_GOOGLE_FORM_CONFIG,
  MASTER_SCHEMA,
} from './config/masterSchema';
import {createSessionFromScreenshots} from './lib/appleFitnessParser';
import {
  buildGoogleFormPayload,
  sessionsToCsv,
  sessionsToTsv,
} from './lib/exportUtils';
import {runLocalScreenshotOcr} from './lib/ocrEngine';
import {DropzonePanel} from './components/DropzonePanel';
import {SessionCard} from './components/SessionCard';
import {OcrInspectorModal} from './components/OcrInspectorModal';
import {FormSetupView} from './components/FormSetupView';
import {HistoryView} from './components/HistoryView';
import type {
  GoogleFormConfig,
  MasterFieldKey,
  UploadedScreenshot,
  WorkoutCollection,
  WorkoutSession,
} from './types/fitness';

type ActiveTab = 'capture' | 'history' | 'form';

interface BatchSubmitProgress {
  current: number;
  total: number;
  label: string;
  phase: 'sending' | 'waiting';
  waitSeconds: number;
}

const FORM_CONFIG_STORAGE_KEY = 'pulsesheet_form_config_v1';
const HISTORY_STORAGE_KEY = 'pulsesheet_session_history_v1';

function createEmptyCollection(index: number): WorkoutCollection {
  return {
    id: crypto.randomUUID(),
    name: `Collection ${index}`,
    screenshots: [],
    session: null,
  };
}

function normalizeFormConfig(raw?: Partial<GoogleFormConfig> | null): GoogleFormConfig {
  if (!raw) return DEFAULT_GOOGLE_FORM_CONFIG;
  return {
    ...DEFAULT_GOOGLE_FORM_CONFIG,
    ...raw,
    entryBindings: {
      ...DEFAULT_GOOGLE_FORM_CONFIG.entryBindings,
      ...(raw.entryBindings || {}),
    },
    fieldTypes: raw.fieldTypes || {},
    discoveredFields: raw.discoveredFields || [],
  };
}

function loadStoredFormConfig(): GoogleFormConfig {
  try {
    const raw = localStorage.getItem(FORM_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_GOOGLE_FORM_CONFIG;
    const parsed = JSON.parse(raw) as Partial<GoogleFormConfig>;
    return normalizeFormConfig(parsed);
  } catch {
    return DEFAULT_GOOGLE_FORM_CONFIG;
  }
}

function loadStoredHistory(): WorkoutSession[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function triggerFileDownload(text: string, mimeType: string, fileName: string) {
  const blob = new Blob([text], {type: mimeType});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function rebuildCollectionState(col: WorkoutCollection): WorkoutCollection {
  const doneShots = col.screenshots.filter((s) => s.status === 'done');
  if (doneShots.length === 0) {
    return {...col, session: null};
  }
  const nextSession = createSessionFromScreenshots(doneShots, col.session);
  const taggedShots = col.screenshots.map((s) =>
    s.status === 'done' ? {...s, sessionId: nextSession.id} : s
  );
  return {
    ...col,
    screenshots: taggedShots,
    session: nextSession,
  };
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default function App() {
  const initialCollectionRef = useRef<WorkoutCollection | null>(null);
  if (!initialCollectionRef.current) {
    initialCollectionRef.current = createEmptyCollection(1);
  }

  const [activeTab, setActiveTab] = useState<ActiveTab>('capture');
  const [collections, setCollections] = useState<WorkoutCollection[]>([
    initialCollectionRef.current,
  ]);
  const [history, setHistory] = useState<WorkoutSession[]>(loadStoredHistory);
  const [formConfig, setFormConfig] = useState<GoogleFormConfig>(loadStoredFormConfig);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [copiedSessionId, setCopiedSessionId] = useState<string | null>(null);
  const [copiedOutputBlock, setCopiedOutputBlock] = useState(false);
  const [toast, setToast] = useState<{type: 'success' | 'error'; message: string} | null>(
    null
  );
  const [isProcessingQueue, setIsProcessingQueue] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchSubmitProgress | null>(null);

  const collectionsRef = useRef<WorkoutCollection[]>(collections);
  const lastTargetCollectionIdRef = useRef<string>(initialCollectionRef.current.id);
  const pendingQueueRef = useRef<string[]>([]);
  const queueRunningRef = useRef(false);
  const hasLocalFormMutationRef = useRef(false);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({type, message});
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(timer);
  }, [toast]);

  // Hydrate persisted Google Form configuration from server across new sessions/contexts
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/form-config');
        if (!response.ok) return;
        const data = (await response.json()) as {config?: Partial<GoogleFormConfig> | null};
        if (cancelled || hasLocalFormMutationRef.current) return;

        if (data?.config) {
          const hydrated = normalizeFormConfig(data.config);
          setFormConfig(hydrated);
          try {
            localStorage.setItem(FORM_CONFIG_STORAGE_KEY, JSON.stringify(hydrated));
          } catch {
            // Ignore storage quota issues
          }
        } else {
          const localInitial = loadStoredFormConfig();
          if (localInitial.formResponseUrl || localInitial.formUrl) {
            void fetch('/api/form-config', {
              method: 'POST',
              headers: {'Content-Type': 'application/json'},
              body: JSON.stringify(localInitial),
            }).catch(() => {});
          }
        }
      } catch {
        // Fallback silently to localStorage if server is unavailable
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveFormConfig = useCallback((next: GoogleFormConfig) => {
    hasLocalFormMutationRef.current = true;
    const normalized = normalizeFormConfig(next);
    setFormConfig(normalized);
    try {
      localStorage.setItem(FORM_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota issues
    }
    void fetch('/api/form-config', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(normalized),
    }).catch(() => {});
  }, []);

  const persistHistory = useCallback((nextHistory: WorkoutSession[]) => {
    setHistory(nextHistory);
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(nextHistory));
    } catch {
      // Ignore storage quota issues
    }
  }, []);

  const appendToHistory = useCallback((entry: WorkoutSession) => {
    setHistory((prev) => {
      const existingMap = new Map(prev.map((h) => [h.id, h]));
      existingMap.set(entry.id, entry);
      const next = Array.from(existingMap.values()).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota issues
      }
      return next;
    });
  }, []);

  const commitCollections = useCallback(
    (updater: (prev: WorkoutCollection[]) => WorkoutCollection[]) => {
      const next = updater(collectionsRef.current);
      collectionsRef.current = next;
      setCollections(next);
      return next;
    },
    []
  );

  const findShotById = useCallback(
    (shotId: string): {collectionId: string; shot: UploadedScreenshot} | null => {
      for (const col of collectionsRef.current) {
        const found = col.screenshots.find((s) => s.id === shotId);
        if (found) return {collectionId: col.id, shot: found};
      }
      return null;
    },
    []
  );

  const updateShotAnywhere = useCallback(
    (
      shotId: string,
      updater: (shot: UploadedScreenshot) => UploadedScreenshot,
      rebuildAfter = false
    ) => {
      commitCollections((prev) =>
        prev.map((col) => {
          const hasShot = col.screenshots.some((s) => s.id === shotId);
          if (!hasShot) return col;
          const updatedCol: WorkoutCollection = {
            ...col,
            screenshots: col.screenshots.map((s) => (s.id === shotId ? updater(s) : s)),
          };
          return rebuildAfter ? rebuildCollectionState(updatedCol) : updatedCol;
        })
      );
    },
    [commitCollections]
  );

  const drainScreenshotQueue = useCallback(async () => {
    if (queueRunningRef.current) return;
    queueRunningRef.current = true;
    setIsProcessingQueue(true);

    try {
      while (pendingQueueRef.current.length > 0) {
        const shotId = pendingQueueRef.current.shift();
        if (!shotId) continue;

        const initialLoc = findShotById(shotId);
        if (!initialLoc) continue;

        updateShotAnywhere(shotId, (s) => ({
          ...s,
          status: 'preprocessing',
          progress: 0.15,
          errorMessage: undefined,
        }));

        try {
          const result = await runLocalScreenshotOcr(
            initialLoc.shot.previewUrl,
            (phase, progress) => {
              if (!findShotById(shotId)) return;
              updateShotAnywhere(shotId, (s) => ({
                ...s,
                status: phase,
                progress,
              }));
            }
          );

          if (!findShotById(shotId)) continue;

          updateShotAnywhere(
            shotId,
            (s) => ({
              ...s,
              status: 'done',
              progress: 1,
              preprocessedUrl: result.preprocessedUrl,
              rawText: result.rawText,
              detectedKind: result.detectedKind,
              extracted: result.extracted,
              errorMessage: undefined,
            }),
            true
          );
        } catch (err) {
          if (!findShotById(shotId)) continue;
          const errorMessage =
            err instanceof Error ? err.message : 'Local OCR failed on this image.';
          updateShotAnywhere(shotId, (s) => ({
            ...s,
            status: 'error',
            progress: 0,
            errorMessage,
          }));
        }
      }
    } finally {
      queueRunningRef.current = false;
      setIsProcessingQueue(false);
    }
  }, [findShotById, updateShotAnywhere]);

  const enqueueFiles = useCallback(
    (files: File[], targetCollectionId?: string) => {
      if (files.length === 0) return;

      const fallbackId =
        collectionsRef.current.find((c) => c.id === lastTargetCollectionIdRef.current)?.id ||
        collectionsRef.current[collectionsRef.current.length - 1]?.id;
      const targetId = targetCollectionId || fallbackId;
      if (!targetId) return;

      lastTargetCollectionIdRef.current = targetId;

      const newItems: UploadedScreenshot[] = files.map((file) => ({
        id: crypto.randomUUID(),
        fileName: file.name || `screenshot_${Date.now()}.png`,
        previewUrl: URL.createObjectURL(file),
        status: 'queued',
        progress: 0,
        rawText: '',
        detectedKind: 'unknown',
        extracted: {kind: 'unknown'},
        sessionId: null,
      }));

      commitCollections((prev) =>
        prev.map((col) =>
          col.id === targetId
            ? {
                ...col,
                screenshots: [...col.screenshots, ...newItems],
              }
            : col
        )
      );

      pendingQueueRef.current.push(...newItems.map((item) => item.id));
      void drainScreenshotQueue();
    },
    [commitCollections, drainScreenshotQueue]
  );

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (activeTab !== 'capture') return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }
      if (imageFiles.length > 0) {
        enqueueFiles(imageFiles);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [activeTab, enqueueFiles]);

  const handleReprocessScreenshot = useCallback(
    (id: string) => {
      const loc = findShotById(id);
      if (!loc) return;
      setInspectedId(null);
      updateShotAnywhere(id, (s) => ({
        ...s,
        status: 'queued',
        progress: 0,
        errorMessage: undefined,
      }));
      if (!pendingQueueRef.current.includes(id)) {
        pendingQueueRef.current.push(id);
      }
      void drainScreenshotQueue();
    },
    [drainScreenshotQueue, findShotById, updateShotAnywhere]
  );

  const handleRemoveScreenshot = useCallback(
    (id: string) => {
      pendingQueueRef.current = pendingQueueRef.current.filter((qid) => qid !== id);
      const loc = findShotById(id);
      if (loc?.shot.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(loc.shot.previewUrl);
      }

      commitCollections((prev) =>
        prev.map((col) => {
          if (!col.screenshots.some((s) => s.id === id)) return col;
          const remainingShots = col.screenshots.filter((s) => s.id !== id);
          return rebuildCollectionState({
            ...col,
            screenshots: remainingShots,
            session: remainingShots.some((s) => s.status === 'done') ? col.session : null,
          });
        })
      );
    },
    [commitCollections, findShotById]
  );

  const handleClearCollection = useCallback(
    (collectionId: string) => {
      const targetCol = collectionsRef.current.find((c) => c.id === collectionId);
      if (targetCol) {
        const removedIds = new Set(targetCol.screenshots.map((s) => s.id));
        pendingQueueRef.current = pendingQueueRef.current.filter((qid) => !removedIds.has(qid));
        for (const shot of targetCol.screenshots) {
          if (shot.previewUrl.startsWith('blob:')) {
            URL.revokeObjectURL(shot.previewUrl);
          }
        }
      }

      commitCollections((prev) =>
        prev.map((col) =>
          col.id === collectionId ? {...col, screenshots: [], session: null} : col
        )
      );
      setInspectedId(null);
    },
    [commitCollections]
  );

  const handleClearAllCollections = useCallback(() => {
    pendingQueueRef.current = [];
    for (const col of collectionsRef.current) {
      for (const shot of col.screenshots) {
        if (shot.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(shot.previewUrl);
        }
      }
    }
    const fresh = createEmptyCollection(1);
    lastTargetCollectionIdRef.current = fresh.id;
    collectionsRef.current = [fresh];
    setCollections([fresh]);
    setInspectedId(null);
  }, []);

  const handleAddCollection = useCallback(() => {
    const newCol = createEmptyCollection(collectionsRef.current.length + 1);
    lastTargetCollectionIdRef.current = newCol.id;
    commitCollections((prev) => [...prev, newCol]);
  }, [commitCollections]);

  const handleRemoveCollection = useCallback(
    (collectionId: string) => {
      if (collectionsRef.current.length <= 1) {
        handleClearCollection(collectionId);
        return;
      }

      const target = collectionsRef.current.find((c) => c.id === collectionId);
      if (target) {
        const removedIds = new Set(target.screenshots.map((s) => s.id));
        pendingQueueRef.current = pendingQueueRef.current.filter((qid) => !removedIds.has(qid));
        for (const shot of target.screenshots) {
          if (shot.previewUrl.startsWith('blob:')) {
            URL.revokeObjectURL(shot.previewUrl);
          }
        }
      }

      const nextList = commitCollections((prev) => prev.filter((c) => c.id !== collectionId));
      if (lastTargetCollectionIdRef.current === collectionId && nextList.length > 0) {
        lastTargetCollectionIdRef.current = nextList[nextList.length - 1].id;
      }
    },
    [commitCollections, handleClearCollection]
  );

  const handleMoveScreenshot = useCallback(
    (shotId: string, targetCollectionIdOrNew: string) => {
      const sourceLoc = findShotById(shotId);
      if (!sourceLoc) return;

      let destId = targetCollectionIdOrNew;
      let createdNewCol: WorkoutCollection | null = null;
      if (destId === '__new__') {
        createdNewCol = createEmptyCollection(collectionsRef.current.length + 1);
        destId = createdNewCol.id;
      }
      if (destId === sourceLoc.collectionId) return;

      const movingShot = sourceLoc.shot;
      commitCollections((prev) => {
        const base = createdNewCol ? [...prev, createdNewCol] : prev;
        return base.map((col) => {
          if (col.id === sourceLoc.collectionId) {
            const remaining = col.screenshots.filter((s) => s.id !== shotId);
            return rebuildCollectionState({
              ...col,
              screenshots: remaining,
              session: null,
            });
          }
          if (col.id === destId) {
            return rebuildCollectionState({
              ...col,
              screenshots: [...col.screenshots, movingShot],
              session: null,
            });
          }
          return col;
        });
      });

      const destCol = collectionsRef.current.find((c) => c.id === destId);
      const destName = destCol?.session?.workoutType || destCol?.name || 'collection';
      showToast('success', `Moved ${movingShot.fileName} to ${destName}.`);
    },
    [commitCollections, findShotById, showToast]
  );

  const handleSplitByThree = useCallback(
    (sourceCollectionId: string) => {
      const sourceCol = collectionsRef.current.find((c) => c.id === sourceCollectionId);
      if (!sourceCol || sourceCol.screenshots.length < 4) return;

      const allShots = sourceCol.screenshots;
      const chunks: UploadedScreenshot[][] = [];
      for (let i = 0; i < allShots.length; i += 3) {
        chunks.push(allShots.slice(i, i + 3));
      }

      commitCollections((prev) => {
        const idxInList = prev.findIndex((c) => c.id === sourceCollectionId);
        const before = prev.slice(0, idxInList);
        const after = prev.slice(idxInList + 1);

        const updatedSource = rebuildCollectionState({
          ...sourceCol,
          screenshots: chunks[0],
          session: null,
        });

        let nextNumber = prev.length + 1;
        const inserted: WorkoutCollection[] = [];
        for (let i = 1; i < chunks.length; i += 1) {
          inserted.push(
            rebuildCollectionState({
              ...createEmptyCollection(nextNumber),
              screenshots: chunks[i],
            })
          );
          nextNumber += 1;
        }

        return [...before, updatedSource, ...inserted, ...after];
      });

      showToast(
        'success',
        `Split ${allShots.length} screenshots into ${chunks.length} workout collections.`
      );
    },
    [commitCollections, showToast]
  );

  const handleUpdateField = useCallback(
    (sessionId: string, key: MasterFieldKey, value: string) => {
      commitCollections((prev) =>
        prev.map((col) => {
          if (!col.session || col.session.id !== sessionId) return col;
          return {
            ...col,
            session: {
              ...col.session,
              [key]: value,
              submissionStatus: 'draft',
              submissionError: undefined,
            },
          };
        })
      );
    },
    [commitCollections]
  );

  const parsedSessions = collections
    .map((c) => c.session)
    .filter((s): s is WorkoutSession => Boolean(s));

  const unsubmittedSessions = parsedSessions.filter(
    (s) => s.submissionStatus !== 'submitted'
  );
  const allParsedSubmitted =
    parsedSessions.length > 0 && unsubmittedSessions.length === 0;
  const submittedCount = parsedSessions.length - unsubmittedSessions.length;

  const handleCopyTsv = useCallback(
    async (target: WorkoutSession) => {
      const tsv = sessionsToTsv([target], 'mmss', false);
      await navigator.clipboard.writeText(tsv);
      setCopiedSessionId(target.id);
      setTimeout(() => setCopiedSessionId(null), 1800);
      appendToHistory(target);
      showToast('success', `Copied ${target.workoutType} row as TSV.`);
    },
    [appendToHistory, showToast]
  );

  const handleDownloadCsv = useCallback(
    (target?: WorkoutSession) => {
      const exportRows = target ? [target] : parsedSessions;
      if (exportRows.length === 0) {
        const headersCsv = MASTER_SCHEMA.map((f) => `"${f.header}"`).join(',');
        triggerFileDownload(headersCsv, 'text/csv;charset=utf-8;', 'apple_fitness_headers.csv');
        showToast('success', 'Downloaded header template CSV.');
        return;
      }
      const csv = sessionsToCsv(exportRows, 'mmss');
      const fileName =
        exportRows.length === 1
          ? `${exportRows[0].date || 'workout'}_${(exportRows[0].workoutType || 'workout')
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')}.csv`
          : `apple_health_bridge_${exportRows.length}_workouts_${new Date()
              .toISOString()
              .slice(0, 10)}.csv`;
      triggerFileDownload(csv, 'text/csv;charset=utf-8;', fileName);
      for (const s of exportRows) appendToHistory(s);
      showToast(
        'success',
        exportRows.length === 1
          ? `Exported ${exportRows[0].workoutType} as .csv.`
          : `Exported ${exportRows.length} workout rows as .csv.`
      );
    },
    [appendToHistory, parsedSessions, showToast]
  );

  const handleDownloadTsv = useCallback(() => {
    if (parsedSessions.length === 0) {
      const headersTsv = MASTER_SCHEMA.map((f) => f.header).join('\t');
      triggerFileDownload(
        headersTsv,
        'text/tab-separated-values;charset=utf-8;',
        'apple_fitness_headers.tsv'
      );
      showToast('success', 'Downloaded header template TSV.');
      return;
    }
    const tsv = sessionsToTsv(parsedSessions, 'mmss', true);
    const fileName =
      parsedSessions.length === 1
        ? `${parsedSessions[0].date || 'workout'}_${(parsedSessions[0].workoutType || 'workout')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')}.tsv`
        : `apple_health_bridge_${parsedSessions.length}_workouts_${new Date()
            .toISOString()
            .slice(0, 10)}.tsv`;
    triggerFileDownload(tsv, 'text/tab-separated-values;charset=utf-8;', fileName);
    for (const s of parsedSessions) appendToHistory(s);
    showToast(
      'success',
      parsedSessions.length === 1
        ? `Exported ${parsedSessions[0].workoutType} as .tsv.`
        : `Exported ${parsedSessions.length} workout rows as .tsv.`
    );
  }, [appendToHistory, parsedSessions, showToast]);

  const copyableBlockText =
    parsedSessions.length > 0
      ? sessionsToTsv(parsedSessions, 'mmss', true)
      : MASTER_SCHEMA.map((f) => f.header).join('\t');

  const handleCopyBlock = useCallback(async () => {
    await navigator.clipboard.writeText(copyableBlockText);
    setCopiedOutputBlock(true);
    setTimeout(() => setCopiedOutputBlock(false), 1800);
    if (parsedSessions.length > 0) {
      for (const s of parsedSessions) appendToHistory(s);
      showToast(
        'success',
        parsedSessions.length === 1
          ? `Copied ${parsedSessions[0].workoutType} row to clipboard.`
          : `Copied ${parsedSessions.length} workout rows to clipboard.`
      );
    } else {
      showToast('success', 'Copied 13-column header row to clipboard.');
    }
  }, [appendToHistory, copyableBlockText, parsedSessions, showToast]);

  const submitWorkoutSession = useCallback(
    async (target: WorkoutSession): Promise<boolean> => {
      if (!formConfig.formResponseUrl) {
        setActiveTab('form');
        showToast('error', 'Connect your Google Form URL first to submit rows.');
        return false;
      }

      const payload = buildGoogleFormPayload(target, formConfig, 'mmss');
      if (Object.keys(payload).length === 0) {
        setActiveTab('form');
        showToast('error', 'Bind at least one Google Form entry.<id> field before submitting.');
        return false;
      }

      commitCollections((prev) =>
        prev.map((col) =>
          col.session?.id === target.id
            ? {
                ...col,
                session: {
                  ...col.session,
                  submissionStatus: 'submitting',
                  submissionError: undefined,
                },
              }
            : col
        )
      );

      try {
        const response = await fetch('/api/google-form/submit', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            formResponseUrl: formConfig.formResponseUrl,
            entries: payload,
          }),
        });
        const data = await response.json();
        if (!response.ok || !data.ok) {
          throw new Error(data.error || 'Google Form submission failed.');
        }

        const updated: WorkoutSession = {
          ...target,
          submissionStatus: 'submitted',
          submittedAt: new Date().toISOString(),
          submissionError: undefined,
        };

        commitCollections((prev) =>
          prev.map((col) =>
            col.session?.id === target.id ? {...col, session: updated} : col
          )
        );
        appendToHistory(updated);
        return true;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to submit to Google Form.';
        commitCollections((prev) =>
          prev.map((col) =>
            col.session?.id === target.id && col.session
              ? {
                  ...col,
                  session: {
                    ...col.session,
                    submissionStatus: 'failed',
                    submissionError: message,
                  },
                }
              : col
          )
        );
        return false;
      }
    },
    [appendToHistory, commitCollections, formConfig, showToast]
  );

  const handleRunSendToForm = useCallback(async () => {
    if (batchProgress) return;
    if (!formConfig.formResponseUrl) {
      setActiveTab('form');
      showToast('error', 'Connect your Google Form URL first.');
      return;
    }

    const currentParsed = collectionsRef.current
      .map((c, idx) => ({col: c, idx}))
      .filter(
        (item): item is {col: WorkoutCollection & {session: WorkoutSession}; idx: number} =>
          Boolean(item.col.session)
      );

    if (currentParsed.length === 0) {
      showToast('error', 'Upload screenshots for at least one collection first.');
      return;
    }

    const targets = currentParsed.filter(
      (item) => item.col.session.submissionStatus !== 'submitted'
    );

    if (targets.length === 0) {
      showToast(
        'success',
        'All collections are already submitted. Clear collections before logging a new batch.'
      );
      return;
    }

    let sentCount = 0;
    try {
      for (let i = 0; i < targets.length; i += 1) {
        const {col, idx} = targets[i];
        const label = col.session.workoutType || `Collection ${idx + 1}`;
        setBatchProgress({
          current: i + 1,
          total: targets.length,
          label,
          phase: 'sending',
          waitSeconds: 0,
        });

        const ok = await submitWorkoutSession(col.session);
        if (ok) {
          sentCount += 1;
        }

        if (i < targets.length - 1) {
          for (let sec = 3; sec >= 1; sec -= 1) {
            setBatchProgress({
              current: i + 1,
              total: targets.length,
              label,
              phase: 'waiting',
              waitSeconds: sec,
            });
            await sleepMs(1000);
          }
        }
      }

      if (sentCount === targets.length) {
        showToast(
          'success',
          sentCount === 1
            ? `Submitted ${targets[0].col.session.workoutType} to Google Form.`
            : `Submitted all ${sentCount} collections to Google Form.`
        );
      } else if (sentCount > 0) {
        showToast(
          'error',
          `Submitted ${sentCount} of ${targets.length} collections. Check the failed collection above.`
        );
      }
    } finally {
      setBatchProgress(null);
    }
  }, [batchProgress, formConfig.formResponseUrl, showToast, submitWorkoutSession]);

  const inspectedScreenshot =
    collections
      .flatMap((c) => c.screenshots)
      .find((s) => s.id === inspectedId) || null;

  const hasFormConnected = Boolean(formConfig.formResponseUrl);
  const collectionOptions = collections.map((col, idx) => ({
    id: col.id,
    label: `${idx + 1}. ${col.session?.workoutType || col.name}`,
  }));
  const isBatchBusy = Boolean(batchProgress);
  const anyScreenshotsPresent = collections.some((c) => c.screenshots.length > 0);

  return (
    <div className="min-h-screen bg-[#090A0D] text-[#F4F6FA] flex flex-col">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#090A0D]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 sm:gap-8 px-3 sm:px-6">
          {/* Zone 1: Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('capture');
            }}
            className="font-display text-[15px] sm:text-lg font-bold tracking-tight text-[#F4F6FA] whitespace-nowrap shrink-0"
          >
            Apple Health Bridge
          </a>

          {/* Zone 2: Clean Typography Nav Links */}
          <nav className="flex items-center gap-3 sm:gap-6 text-xs sm:text-sm font-medium">
            {(
              [
                ['capture', 'Capture'],
                ['history', 'History'],
                ['form', 'Form'],
              ] as const
            ).map(([tabKey, label]) => {
              const active = activeTab === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className={`relative py-1 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#F4F6FA]'
                      : 'text-[#9AA3B2] hover:text-[#F4F6FA]'
                  }`}
                >
                  {tabKey === 'form' ? (
                    <>
                      Form<span className="hidden sm:inline"> Setup</span>
                    </>
                  ) : (
                    label
                  )}
                  {active && (
                    <span className="absolute inset-x-0 -bottom-[19px] h-[2px] bg-[#A4FF00]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            {parsedSessions.length > 0 && hasFormConnected ? (
              <button
                type="button"
                disabled={isBatchBusy}
                onClick={handleRunSendToForm}
                className={`min-h-[38px] sm:min-h-[40px] rounded-lg px-2.5 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  allParsedSubmitted
                    ? 'bg-[#7C3AED] text-white hover:bg-[#6D28D9]'
                    : 'bg-[#A4FF00] text-[#090A0D] hover:bg-[#B8FF33]'
                }`}
              >
                {batchProgress ? (
                  `${batchProgress.current}/${batchProgress.total}`
                ) : allParsedSubmitted ? (
                  <>
                    <span className="sm:hidden">Sent ✓</span>
                    <span className="hidden sm:inline">Submitted ✓</span>
                  </>
                ) : (
                  <>
                    Send<span className="hidden sm:inline"> to Form</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === 'form' ? 'capture' : 'form')}
                className="min-h-[38px] sm:min-h-[40px] rounded-lg border border-white/15 bg-white/[0.06] px-2.5 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-[#F4F6FA] hover:bg-white/[0.12] transition-colors whitespace-nowrap shrink-0"
              >
                {activeTab === 'form' ? (
                  'Capture'
                ) : (
                  <>
                    <span className="hidden sm:inline">Connect </span>Form
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 pb-24 sm:px-6 md:pb-12 space-y-5">
        {/* Workspace Hero */}
        <div className="space-y-2">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F4F6FA] text-balance">
            {activeTab === 'capture'
              ? 'Apple Health Bridge'
              : activeTab === 'form'
              ? 'Google Form Endpoint Setup'
              : 'Exported Session Log'}
          </h1>
          {activeTab === 'capture' ? (
            <ol className="flex flex-col sm:flex-row sm:flex-wrap gap-x-5 gap-y-1 text-xs sm:text-sm text-[#9AA3B2]">
              <li>
                <span className="font-mono text-[#A4FF00]">1.</span> Take screenshot(s) of your Apple Fitness session data
              </li>
              <li>
                <span className="font-mono text-[#A4FF00]">2.</span> Upload screenshot(s) here
              </li>
              <li>
                <span className="font-mono text-[#A4FF00]">3.</span> Submit to Google Sheet via Google Form bridge, or copy/download data directly
              </li>
            </ol>
          ) : (
            <p className="text-sm text-[#9AA3B2]">
              {activeTab === 'form'
                ? 'Bind your 13 confirmed headers to Google Form entry IDs without granting spreadsheet permissions.'
                : 'Review locally stored workout sessions and copy or export in your master column order.'}
            </p>
          )}
        </div>

        {/* Stacked Chunky Collections Rail + Bottom Export Dock */}
        {activeTab === 'capture' && (
          <div className="space-y-4">
            {/* Chunky Stacked Collection Containers */}
            {collections.map((col, idx) => {
              const colLabel = col.session?.workoutType || `Collection ${idx + 1}`;
              const isColSubmitted = col.session?.submissionStatus === 'submitted';
              const isColSubmitting = col.session?.submissionStatus === 'submitting';

              return (
                <section
                  key={col.id}
                  onFocus={() => {
                    lastTargetCollectionIdRef.current = col.id;
                  }}
                  className={`w-full rounded-2xl border p-4 sm:p-5 space-y-4 transition-colors ${
                    isColSubmitted
                      ? 'border-[#A855F7]/60 bg-[#14161B]'
                      : isColSubmitting
                      ? 'border-[#A4FF00]/60 bg-[#14161B]'
                      : 'border-white/[0.08] bg-[#14161B]'
                  }`}
                >
                  {/* Collection Container Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <h2 className="font-display text-base sm:text-lg font-semibold text-[#F4F6FA] truncate">
                        {idx + 1}. {colLabel}
                      </h2>
                      <span aria-hidden="true" className="text-[#6B7280]">
                        ·
                      </span>
                      <span className="font-mono text-xs tabular-nums text-[#9AA3B2]">
                        {col.screenshots.length}{' '}
                        {col.screenshots.length === 1 ? 'screenshot' : 'screenshots'}
                      </span>
                      {isColSubmitted && (
                        <>
                          <span aria-hidden="true" className="text-[#6B7280]">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#C084FC]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Submitted
                          </span>
                        </>
                      )}
                      {isColSubmitting && (
                        <>
                          <span aria-hidden="true" className="text-[#6B7280]">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#A4FF00]">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Sending...
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {(collections.length > 1 || col.screenshots.length > 0) && (
                        <button
                          type="button"
                          disabled={isBatchBusy}
                          onClick={() => handleRemoveCollection(col.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#9AA3B2] hover:bg-white/[0.06] hover:text-[#FF453A] transition-colors disabled:opacity-50 whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{collections.length > 1 ? 'Remove' : 'Clear'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Per-Collection Persistent Purple Submitted Confirmation Strip */}
                  {isColSubmitted && col.session && (
                    <div className="flex items-center gap-2 rounded-xl border border-[#A855F7]/50 bg-[#7C3AED]/15 px-3.5 py-2.5 text-xs text-[#E9D5FF]">
                      <CheckCircle2 className="h-4 w-4 text-[#C084FC] shrink-0" />
                      <span>
                        Submitted <strong>{col.session.workoutType}</strong> to Google Form
                        {col.session.submittedAt
                          ? ` at ${new Date(col.session.submittedAt).toLocaleTimeString([], {
                              hour: 'numeric',
                              minute: '2-digit',
                            })}`
                          : ''}
                        .
                      </span>
                    </div>
                  )}

                  {/* Per-Collection Dropzone + Screenshots */}
                  <DropzonePanel
                    activeCollectionId={col.id}
                    activeCollectionLabel={colLabel}
                    collections={collectionOptions}
                    screenshots={col.screenshots}
                    isProcessing={isProcessingQueue}
                    onFilesSelected={(files) => enqueueFiles(files, col.id)}
                    onInspectScreenshot={setInspectedId}
                    onRemoveScreenshot={handleRemoveScreenshot}
                    onMoveScreenshot={handleMoveScreenshot}
                    onSplitByThree={() => handleSplitByThree(col.id)}
                    onClearAll={() => handleClearCollection(col.id)}
                  />

                  {/* Per-Collection Parsed Workout Summary + Expandable 13 Fields */}
                  {col.session && (
                    <SessionCard
                      session={col.session}
                      formConfig={formConfig}
                      copiedSessionId={copiedSessionId}
                      onUpdateField={handleUpdateField}
                      onCopyTsv={handleCopyTsv}
                      onDownloadCsv={handleDownloadCsv}
                      onSubmitForm={async (s) => {
                        const ok = await submitWorkoutSession(s);
                        if (ok) {
                          showToast('success', `Submitted ${s.workoutType} to Google Form.`);
                        }
                      }}
                      onDeleteSession={() => handleClearCollection(col.id)}
                    />
                  )}
                </section>
              );
            })}

            {/* Full-Width Chunky "+ Add Collection" Button Below Collections */}
            <button
              type="button"
              disabled={isBatchBusy}
              onClick={handleAddCollection}
              className="flex w-full min-h-[54px] items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-white/20 bg-[#14161B]/60 px-5 py-3 text-sm font-semibold text-[#F4F6FA] hover:border-[#A4FF00] hover:bg-[#A4FF00]/[0.06] hover:text-[#A4FF00] transition-colors disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Add Collection
            </button>

            {/* Bottom Export & Submission Dock (stays below + Add Collection) */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#14161B] p-4 sm:p-5 space-y-4">
              {/* Persistent Unmistakable Submitted Banner until screenshots are cleared */}
              {allParsedSubmitted && (
                <div
                  role="status"
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border-2 border-[#A855F7]/75 bg-[#7C3AED]/20 p-4 text-[#F3E8FF]"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 text-[#C084FC] shrink-0" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-display text-sm font-semibold text-white">
                        {parsedSessions.length === 1
                          ? `Submitted "${parsedSessions[0].workoutType}" to Google Form`
                          : `Submitted All ${parsedSessions.length} Collections to Google Form`}
                      </p>
                      <p className="text-xs text-[#DDD6FE]">
                        Each collection has been logged as its own row. Clear your screenshots below when you&apos;re ready for a fresh batch.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearAllCollections}
                    className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-white/25 bg-white/[0.1] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-white/[0.18] transition-colors whitespace-nowrap shrink-0"
                  >
                    Clear All Screenshots
                  </button>
                </div>
              )}

              {/* Live Sequential 3-Second Wait Progress */}
              {batchProgress && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#A4FF00]/40 bg-[#A4FF00]/10 px-4 py-3 text-xs text-[#F4F6FA]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {batchProgress.phase === 'sending' ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#A4FF00] shrink-0" />
                    ) : (
                      <Clock className="h-4 w-4 text-[#A4FF00] shrink-0" />
                    )}
                    <span className="truncate">
                      {batchProgress.phase === 'sending'
                        ? `Submitting ${batchProgress.current} of ${batchProgress.total}: ${batchProgress.label}...`
                        : `Submitted ${batchProgress.current} of ${batchProgress.total} · Waiting ${batchProgress.waitSeconds}s before next submission...`}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-[#A4FF00] shrink-0">
                    {batchProgress.current}/{batchProgress.total}
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={isBatchBusy}
                    onClick={handleRunSendToForm}
                    className={`inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-colors disabled:opacity-75 whitespace-nowrap shrink-0 ${
                      allParsedSubmitted
                        ? 'bg-[#7C3AED] text-white hover:bg-[#6D28D9] ring-2 ring-[#C084FC]/50'
                        : 'bg-[#A4FF00] text-[#090A0D] hover:bg-[#B8FF33]'
                    }`}
                  >
                    {batchProgress ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        {batchProgress.phase === 'sending'
                          ? `Sending ${batchProgress.current}/${batchProgress.total}...`
                          : `Wait ${batchProgress.waitSeconds}s (${batchProgress.current}/${batchProgress.total})`}
                      </>
                    ) : allParsedSubmitted ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        {parsedSessions.length === 1
                          ? 'Submitted to Google Form'
                          : `Submitted All (${parsedSessions.length}) to Google Form`}
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4" />
                        {unsubmittedSessions.length > 1
                          ? `Run: Send to Google Form (${unsubmittedSessions.length} collections)`
                          : submittedCount > 0 && unsubmittedSessions.length > 0
                          ? `Run: Send Remaining (${unsubmittedSessions.length})`
                          : 'Run: Send to Google Form'}
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadCsv()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download as .csv
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadTsv}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.1] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download as .tsv
                  </button>
                </div>

                {anyScreenshotsPresent && !allParsedSubmitted && (
                  <button
                    type="button"
                    disabled={isBatchBusy}
                    onClick={handleClearAllCollections}
                    className="min-h-[38px] px-2.5 text-xs font-medium text-[#9AA3B2] hover:text-[#FF453A] transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    Clear All
                  </button>
                )}
              </div>

              {/* One-Click Copyable Text Block */}
              <div className="rounded-xl border border-white/[0.08] bg-[#090A0D] overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-3.5 py-2">
                  <span className="text-xs font-medium text-[#9AA3B2]">
                    {parsedSessions.length > 0
                      ? `Parsed Output (${parsedSessions.length} ${
                          parsedSessions.length === 1 ? 'row' : 'rows'
                        }, tab-separated)`
                      : 'Header Row Preview (tab-separated)'}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyBlock}
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-md bg-white/[0.07] px-2.5 text-xs font-medium text-[#F4F6FA] hover:bg-white/[0.14] transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedOutputBlock ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#A4FF00]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-[#F4F6FA] tabular-nums select-all">
                  {copyableBlockText}
                </pre>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'form' && (
          <FormSetupView
            config={formConfig}
            onSaveConfig={handleSaveFormConfig}
          />
        )}

        {activeTab === 'history' && (
          <HistoryView
            history={history}
            onCopyAllTsv={async () => {
              const tsv = sessionsToTsv(history, 'mmss', false);
              await navigator.clipboard.writeText(tsv);
              showToast('success', `Copied ${history.length} logged rows as TSV.`);
            }}
            onDownloadAllCsv={() => {
              const csv = sessionsToCsv(history, 'mmss');
              triggerFileDownload(
                csv,
                'text/csv;charset=utf-8;',
                `apple_health_bridge_history_${new Date().toISOString().slice(0, 10)}.csv`
              );
              showToast('success', 'Downloaded session history CSV.');
            }}
            onDeleteEntry={(id) => persistHistory(history.filter((h) => h.id !== id))}
            onClearHistory={() => persistHistory([])}
          />
        )}
      </main>

      {/* Mobile Compact Bottom Action Bar (Strictly < 15% mobile viewport height) */}
      {activeTab === 'capture' && parsedSessions.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-30 flex h-14 items-center justify-between gap-3 border-t border-white/[0.1] bg-[#090A0D]/95 px-4 backdrop-blur-md md:hidden">
          <button
            type="button"
            onClick={handleCopyBlock}
            className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] text-xs font-medium text-[#F4F6FA] whitespace-nowrap"
          >
            <Copy className="h-3.5 w-3.5" />
            {parsedSessions.length > 1 ? `Copy ${parsedSessions.length} Rows` : 'Copy Row'}
          </button>
          <button
            type="button"
            disabled={isBatchBusy}
            onClick={hasFormConnected ? handleRunSendToForm : () => handleDownloadCsv()}
            className={`inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              hasFormConnected && allParsedSubmitted
                ? 'bg-[#7C3AED] text-white'
                : 'bg-[#A4FF00] text-[#090A0D]'
            }`}
          >
            {batchProgress ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {batchProgress.phase === 'sending'
                  ? `Sending ${batchProgress.current}/${batchProgress.total}`
                  : `Wait ${batchProgress.waitSeconds}s`}
              </>
            ) : hasFormConnected && allParsedSubmitted ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                Submitted ✓
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5" />
                {hasFormConnected
                  ? unsubmittedSessions.length > 1
                    ? `Send All (${unsubmittedSessions.length})`
                    : 'Send to Form'
                  : 'Download .csv'}
              </>
            )}
          </button>
        </div>
      )}

      {/* OCR Side-by-Side Inspector */}
      <OcrInspectorModal
        screenshot={inspectedScreenshot}
        onClose={() => setInspectedId(null)}
        onReprocess={handleReprocessScreenshot}
      />

      {/* Transient Feedback Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-16 md:bottom-6 right-4 sm:right-6 z-50 flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium shadow-lg backdrop-blur-md ${
            toast.type === 'success'
              ? 'border-[#A4FF00]/35 bg-[#14161B]/95 text-[#A4FF00]'
              : 'border-[#FF453A]/35 bg-[#14161B]/95 text-[#FF453A]'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

export type SessionFormat = 'stationary' | 'movement';

export type ScreenshotKind = 'summary' | 'hr_zones' | 'combined' | 'unknown';

export type MasterFieldKey =
  | 'date'
  | 'startTime'
  | 'workoutType'
  | 'durationMins'
  | 'activeCalories'
  | 'avgHr'
  | 'minHr'
  | 'maxHr'
  | 'zone1'
  | 'zone2'
  | 'zone3'
  | 'zone4'
  | 'zone5';

export type ZoneExportFormat = 'mmss' | 'mins';

export interface MasterFieldDefinition {
  key: MasterFieldKey;
  header: string;
  shortLabel: string;
  unit?: string;
  accentColor: string;
  placeholder: string;
  inputMode: 'text' | 'numeric' | 'decimal';
  defaultEntryId: string;
}

export interface PartialFitnessExtraction {
  kind: ScreenshotKind;
  sessionFormatHint?: SessionFormat;
  date?: string;
  startTime?: string;
  endTime?: string;
  workoutType?: string;
  durationRaw?: string;
  durationMins?: string;
  activeCalories?: string;
  totalCalories?: string;
  avgHr?: string;
  minHr?: string;
  maxHr?: string;
  zone1?: string;
  zone2?: string;
  zone3?: string;
  zone4?: string;
  zone5?: string;
  distanceMi?: string;
  avgSpeedMph?: string;
  elevationGainFt?: string;
  postWorkout1MinBpm?: string;
  postWorkout2MinBpm?: string;
}

export interface UploadedScreenshot {
  id: string;
  fileName: string;
  previewUrl: string;
  preprocessedUrl?: string;
  status: 'queued' | 'preprocessing' | 'ocr' | 'done' | 'error';
  progress: number;
  rawText: string;
  detectedKind: ScreenshotKind;
  extracted: PartialFitnessExtraction;
  errorMessage?: string;
  sessionId: string | null;
}

export interface WorkoutSession {
  id: string;
  date: string;
  startTime: string;
  endTime?: string;
  workoutType: string;
  sessionFormat: SessionFormat;
  durationMins: string;
  durationRaw?: string;
  activeCalories: string;
  totalCalories?: string;
  avgHr: string;
  minHr: string;
  maxHr: string;
  zone1: string;
  zone2: string;
  zone3: string;
  zone4: string;
  zone5: string;
  distanceMi?: string;
  avgSpeedMph?: string;
  elevationGainFt?: string;
  sourceScreenshotIds: string[];
  submissionStatus: 'draft' | 'submitting' | 'submitted' | 'failed';
  submittedAt?: string;
  submissionError?: string;
  createdAt: string;
}

export interface DiscoveredFormField {
  entryId: string;
  title: string;
  typeCode: number;
  required: boolean;
  options?: string[];
}

export interface GoogleFormConfig {
  formUrl: string;
  formResponseUrl: string;
  formTitle: string;
  entryBindings: Record<MasterFieldKey, string>;
  fieldTypes: Record<string, number>;
  discoveredFields: DiscoveredFormField[];
}

export interface WorkoutCollection {
  id: string;
  name: string;
  screenshots: UploadedScreenshot[];
  session: WorkoutSession | null;
}

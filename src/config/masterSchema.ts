import type {GoogleFormConfig, MasterFieldDefinition, MasterFieldKey} from '../types/fitness';

/**
 * Hard-coded Master Spreadsheet Headers confirmed by the user.
 * Edit `defaultEntryId` values here anytime to permanently lock in your Google Form entry IDs.
 */
export const MASTER_SCHEMA: MasterFieldDefinition[] = [
  {
    key: 'date',
    header: 'Date',
    shortLabel: 'Date',
    accentColor: '#F4F6FA',
    placeholder: '2026-12-01',
    inputMode: 'text',
    defaultEntryId: '',
  },
  {
    key: 'startTime',
    header: 'Start Time',
    shortLabel: 'Start Time',
    accentColor: '#F4F6FA',
    placeholder: '4:56 PM',
    inputMode: 'text',
    defaultEntryId: '',
  },
  {
    key: 'workoutType',
    header: 'Workout Type',
    shortLabel: 'Workout',
    accentColor: '#A4FF00',
    placeholder: 'Climbing',
    inputMode: 'text',
    defaultEntryId: '',
  },
  {
    key: 'durationMins',
    header: 'Duration (mins)',
    shortLabel: 'Duration',
    accentColor: '#FFD60A',
    placeholder: '00:22:44',
    inputMode: 'text',
    defaultEntryId: '',
  },
  {
    key: 'activeCalories',
    header: 'Active Calories (kcal)',
    shortLabel: 'Active Cal',
    unit: 'kcal',
    accentColor: '#FF453A',
    placeholder: '208',
    inputMode: 'numeric',
    defaultEntryId: '',
  },
  {
    key: 'avgHr',
    header: 'Avg HR (bpm)',
    shortLabel: 'Avg HR',
    unit: 'bpm',
    accentColor: '#FA114F',
    placeholder: '135',
    inputMode: 'numeric',
    defaultEntryId: '',
  },
  {
    key: 'minHr',
    header: 'Min / Low HR (bpm)',
    shortLabel: 'Min HR',
    unit: 'bpm',
    accentColor: '#00D8FF',
    placeholder: 'Optional',
    inputMode: 'numeric',
    defaultEntryId: '',
  },
  {
    key: 'maxHr',
    header: 'Max / Peak HR (bpm)',
    shortLabel: 'Max HR',
    unit: 'bpm',
    accentColor: '#FA114F',
    placeholder: '177',
    inputMode: 'numeric',
    defaultEntryId: '',
  },
  {
    key: 'zone1',
    header: 'Zone 1 (<115 bpm)',
    shortLabel: 'Zone 1',
    accentColor: '#32ADE6',
    placeholder: '10:55',
    inputMode: 'text',
    defaultEntryId: '',
  },
  {
    key: 'zone2',
    header: 'Zone 2 (115-135 bpm)',
    shortLabel: 'Zone 2',
    accentColor: '#00D8FF',
    placeholder: '06:00',
    inputMode: 'text',
    defaultEntryId: '',
  },
  {
    key: 'zone3',
    header: 'Zone 3 (135-155 bpm)',
    shortLabel: 'Zone 3',
    accentColor: '#A4FF00',
    placeholder: '03:13',
    inputMode: 'text',
    defaultEntryId: '',
  },
  {
    key: 'zone4',
    header: 'Zone 4 (155-175 bpm)',
    shortLabel: 'Zone 4',
    accentColor: '#FF9F0A',
    placeholder: '01:56',
    inputMode: 'text',
    defaultEntryId: '',
  },
  {
    key: 'zone5',
    header: 'Zone 5 (175+ bpm)',
    shortLabel: 'Zone 5',
    accentColor: '#FA114F',
    placeholder: '00:39',
    inputMode: 'text',
    defaultEntryId: '',
  },
];

export const DEFAULT_GOOGLE_FORM_CONFIG: GoogleFormConfig = {
  formUrl: '',
  formResponseUrl: '',
  formTitle: '',
  entryBindings: MASTER_SCHEMA.reduce(
    (acc, field) => {
      acc[field.key] = field.defaultEntryId;
      return acc;
    },
    {} as Record<MasterFieldKey, string>
  ),
  fieldTypes: {},
  discoveredFields: [],
};

import { ProximityAlertEvent } from '../map/geoHotspotStore';
import { SqlStoreStatus } from '../storage/obdSqlStore';
import { ObdReadingDump } from '../types/obd';

export type SarvamLanguageCode =
  | 'en-IN'
  | 'hi-IN'
  | 'ta-IN'
  | 'te-IN'
  | 'kn-IN'
  | 'mr-IN'
  | 'bn-IN'
  | 'od-IN'
  | 'gu-IN'
  | 'ml-IN'
  | 'pa-IN';

export interface LanguageOption {
  code: SarvamLanguageCode;
  label: string;
  nativeLabel: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'en-IN', label: 'English (India)', nativeLabel: 'English' },
  { code: 'hi-IN', label: 'Hindi', nativeLabel: 'हिन्दी' },
  { code: 'ta-IN', label: 'Tamil', nativeLabel: 'தமிழ்' },
  { code: 'te-IN', label: 'Telugu', nativeLabel: 'తెలుగు' },
  { code: 'kn-IN', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ' },
  { code: 'mr-IN', label: 'Marathi', nativeLabel: 'मराठी' },
  { code: 'bn-IN', label: 'Bengali', nativeLabel: 'বাংলা' },
  { code: 'od-IN', label: 'Odia', nativeLabel: 'ଓଡ଼ିଆ' },
  { code: 'gu-IN', label: 'Gujarati', nativeLabel: 'ગુજરાતી' },
  { code: 'ml-IN', label: 'Malayalam', nativeLabel: 'മലയാളം' },
  { code: 'pa-IN', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ' },
];

export const TIP_FREQUENCY_OPTIONS = [
  { sec: 30, label: '30 s' },
  { sec: 60, label: '1 min' },
  { sec: 120, label: '2 min' },
  { sec: 300, label: '5 min' },
] as const;

export type AlertPriority = 'critical' | 'high' | 'medium' | 'low';

export const PRIORITY_WEIGHT: Record<AlertPriority, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export type ConfigurableRuleId =
  | 'high_rpm_late_shift'
  | 'harsh_acceleration'
  | 'excessive_idling'
  | 'engine_overheating'
  | 'rich_fuel_trim';

export type MonitorRuleId =
  | ConfigurableRuleId
  | 'active_dtc_detected'
  | 'cold_engine_revving'
  | 'eco_driving_positive'
  | 'periodic_summary';

export interface MonitorRuleConfig {
  id: ConfigurableRuleId;
  name: string;
  description: string;
  enabled: boolean;
  threshold: number;
  unit: string;
  min: number;
  max: number;
  step: number;
  accentColor: string;
}

export const DEFAULT_MONITOR_RULES: MonitorRuleConfig[] = [
  {
    id: 'high_rpm_late_shift',
    name: 'High RPM / Shift Up',
    description: 'Triggers when engine RPM exceeds this limit at city speeds (15–70 km/h).',
    enabled: true,
    threshold: 2600,
    unit: 'rpm',
    min: 1800,
    max: 4500,
    step: 100,
    accentColor: '#FFC2D4',
  },
  {
    id: 'harsh_acceleration',
    name: 'Harsh Acceleration',
    description: 'Triggers when throttle exceeds this % under load during the past 5 minutes.',
    enabled: true,
    threshold: 48,
    unit: '%',
    min: 25,
    max: 85,
    step: 5,
    accentColor: '#FFD66B',
  },
  {
    id: 'excessive_idling',
    name: 'Excessive Idling',
    description: 'Triggers when stationary idling exceeds this duration in the past 5 minutes.',
    enabled: true,
    threshold: 45,
    unit: 's',
    min: 15,
    max: 240,
    step: 15,
    accentColor: '#BFE0FF',
  },
  {
    id: 'engine_overheating',
    name: 'Engine Overheating',
    description: 'Critical alert when coolant temperature reaches or exceeds this threshold.',
    enabled: true,
    threshold: 105,
    unit: '°C',
    min: 90,
    max: 120,
    step: 2,
    accentColor: '#FEE2E2',
  },
  {
    id: 'rich_fuel_trim',
    name: 'Rich Fuel Burn',
    description: 'Triggers when fuel trim exceeds this % (sign of extra fuel burn or sensor issue).',
    enabled: true,
    threshold: 10,
    unit: '%',
    min: 5,
    max: 25,
    step: 1,
    accentColor: '#BFE8CF',
  },
];

export interface InstantTelemetry {
  epochMs: number;
  rpm: number | null;
  speedKmh: number | null;
  engineLoadPct: number | null;
  throttlePct: number | null;
  coolantTempC: number | null;
  mafGramsPerSec: number | null;
  stftPct: number | null;
  ltftPct: number | null;
  fuelLevelPct: number | null;
  controlVoltageV: number | null;
  activeDtcs: string[];
  pendingDtcs: string[];
  /** Computed instantaneous fuel consumption (L/hr) derived from MAF */
  fuelRateLph: number | null;
  /** Computed instantaneous fuel efficiency (km/L) */
  instantKmpl: number | null;
  /** Computed instantaneous fuel cost (INR/km) */
  costPerKmInr: number | null;
}

export interface TripTelemetrySummary {
  /** Sliding analysis window in seconds (default 300s = 5 min) */
  windowSeconds: number;
  sampleCount: number;
  startedAtMs: number | null;
  lastUpdatedAtMs: number | null;
  avgSpeedKmh: number | null;
  maxSpeedKmh: number | null;
  maxRpm: number | null;
  maxThrottlePct: number | null;
  maxCoolantTempC: number | null;
  avgKmpl: number | null;
  totalIdleSeconds: number;
  continuousIdleSeconds: number;
  harshAccelCount: number;
  highRpmEventCount: number;
  estimatedFuelWastedInr: number;
  ecoScore: number; // 0-100
  latest: InstantTelemetry | null;
}

export interface MonitorAlert {
  id: string;
  ruleId: MonitorRuleId;
  priority: AlertPriority;
  title: string;
  /** Concise English message describing the insight and action to take */
  message: string;
  /** Estimated INR savings or waste associated with this event, if applicable */
  estimatedImpactInr?: number;
  timestampMs: number;
  metricsSnapshot: Partial<InstantTelemetry>;
}

export interface CoachSuggestion {
  id: string;
  source: 'static_rule' | 'sarvam_llm' | 'driver_query';
  ruleId?: MonitorRuleId;
  priority: AlertPriority;
  title: string;
  /** Text in English (source) */
  textEn: string;
  /** Localized text to speak via Sarvam TTS */
  spokenText: string;
  languageCode: SarvamLanguageCode;
  createdAtMs: number;
}

export interface ScheduledAnnouncement {
  suggestion: CoachSuggestion;
  enqueuedAtMs: number;
  status: 'ready' | 'queued' | 'speaking' | 'spoken' | 'failed';
  spokenAtMs?: number;
  error?: string;
}

export interface TtsSynthesisRequest {
  text: string;
  languageCode: SarvamLanguageCode;
  speaker?: string;
  model?: string;
  pace?: number;
}

export interface TtsSynthesisResult {
  audioBase64: string;
  localFileUri: string;
  languageCode: SarvamLanguageCode;
  spokenText: string;
  latencyMs: number;
}

export interface SttTranscriptionRequest {
  audioFileUri: string;
  languageCode?: SarvamLanguageCode | 'unknown';
  mode?: 'transcribe' | 'translate' | 'codemix';
}

export interface SttTranscriptionResult {
  transcript: string;
  detectedLanguageCode?: string;
  latencyMs: number;
}

export interface ReasoningAlertInput {
  alert: MonitorAlert;
  summary: TripTelemetrySummary;
  languageCode: SarvamLanguageCode;
}

export interface ReasoningQueryInput {
  queryText: string;
  summary: TripTelemetrySummary;
  recentReadings: ObdReadingDump[];
  languageCode: SarvamLanguageCode;
}

export interface ReasoningResult {
  textEn: string;
  spokenText: string;
  source: 'static_rule' | 'sarvam_llm';
  toolsUsed?: string[];
  executedSql?: string;
}

export interface VoiceQueryTurn {
  id: string;
  transcript: string;
  answerEn: string;
  spokenAnswer: string;
  languageCode: SarvamLanguageCode;
  toolsUsed: string[];
  executedSql?: string;
  timestampMs: number;
}

export interface CoachConfig {
  enabled: boolean;
  sarvamApiKey: string;
  sarvamChatModel: string;
  languageCode: SarvamLanguageCode;
  speaker: string;
  ttsModel: string;
  /** How often (seconds) to evaluate past 5 min readings locally */
  tipFrequencySec: number;
  /** Lookback window (seconds) of OBD readings analyzed on each evaluation (default 300s = 5 min) */
  analysisWindowSec: number;
  /** Minimum seconds between any two spoken announcements (unless critical) */
  minAnnouncementGapSec: number;
  /** Cooldown seconds before the same monitor rule can fire again */
  perRuleCooldownSec: number;
  /** Fuel price in INR per liter for cost estimates */
  fuelPriceInrPerLiter: number;
  /** Whether to translate/localize alerts via Sarvam when language !== en-IN */
  translateAlertsWithSarvam: boolean;
  /** Whether to automatically speak cached Sarvam voice alerts when approaching a saved hotspot */
  proactiveGeoVoiceEnabled: boolean;
}

export interface CoachStateSnapshot {
  enabled: boolean;
  proactiveGeoVoiceEnabled: boolean;
  /** Global lock: true whenever ANY Sarvam API / audio request is in progress (max 10s cap) */
  sarvamBusy: boolean;
  isSpeaking: boolean;
  isProcessing: boolean;
  isListening: boolean;
  queueLength: number;
  tripSummary: TripTelemetrySummary;
  sqlStatus: SqlStoreStatus;
  monitorRules: MonitorRuleConfig[];
  recentAnnouncements: ScheduledAnnouncement[];
  lastVoiceQuery: VoiceQueryTurn | null;
  activeProximityAlert: ProximityAlertEvent | null;
  proximityAlertHistory: ProximityAlertEvent[];
  lastError: string | null;
  lastSpokenAtMs: number | null;
}

export const DEFAULT_COACH_CONFIG: CoachConfig = {
  enabled: true,
  sarvamApiKey: process.env.EXPO_PUBLIC_SARVAM_API_KEY ?? '',
  sarvamChatModel: 'sarvam-105b-conversations',
  languageCode: 'en-IN',
  speaker: 'shubh',
  ttsModel: 'bulbul:v3',
  tipFrequencySec: 60, // Run rules locally every 1 minute
  analysisWindowSec: 300, // Analyze past 5 minutes of readings
  minAnnouncementGapSec: 20,
  perRuleCooldownSec: 60,
  fuelPriceInrPerLiter: 102,
  translateAlertsWithSarvam: true,
  proactiveGeoVoiceEnabled: false,
};

import { ObdReadingDump } from '../types/obd';

export type SarvamLanguageCode =
  | 'en-IN'
  | 'hi-IN'
  | 'ta-IN'
  | 'te-IN'
  | 'kn-IN'
  | 'mr-IN'
  | 'bn-IN'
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
  { code: 'gu-IN', label: 'Gujarati', nativeLabel: 'ગુજરાતી' },
  { code: 'ml-IN', label: 'Malayalam', nativeLabel: 'മലയാളം' },
  { code: 'pa-IN', label: 'Punjabi', nativeLabel: 'ਪੰਜਾਬੀ' },
];

export type AlertPriority = 'critical' | 'high' | 'medium' | 'low';

export const PRIORITY_WEIGHT: Record<AlertPriority, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

export type MonitorRuleId =
  | 'engine_overheating'
  | 'active_dtc_detected'
  | 'harsh_acceleration'
  | 'high_rpm_late_shift'
  | 'excessive_idling'
  | 'cold_engine_revving'
  | 'rich_fuel_trim'
  | 'eco_driving_positive'
  | 'periodic_summary';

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
  sampleCount: number;
  startedAtMs: number | null;
  lastUpdatedAtMs: number | null;
  avgSpeedKmh: number | null;
  maxSpeedKmh: number | null;
  maxRpm: number | null;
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
  source: 'static_rule' | 'openai_llm' | 'driver_query';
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
  status: 'queued' | 'speaking' | 'spoken' | 'failed';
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
  source: 'static_rule' | 'openai_llm';
}

export interface CoachConfig {
  enabled: boolean;
  sarvamApiKey: string;
  openAiApiKey: string;
  languageCode: SarvamLanguageCode;
  speaker: string;
  ttsModel: string;
  /** Minimum seconds between any two spoken announcements (unless critical) */
  minAnnouncementGapSec: number;
  /** Cooldown seconds before the same monitor rule can fire again */
  perRuleCooldownSec: number;
  /** Periodic eco-summary interval in seconds (0 = disabled) */
  periodicSummarySec: number;
  /** Fuel price in INR per liter for cost estimates */
  fuelPriceInrPerLiter: number;
  /** Whether to translate/localize alerts via Sarvam when language !== en-IN */
  translateAlertsWithSarvam: boolean;
}

export interface CoachStateSnapshot {
  enabled: boolean;
  isSpeaking: boolean;
  isProcessing: boolean;
  queueLength: number;
  tripSummary: TripTelemetrySummary;
  recentAnnouncements: ScheduledAnnouncement[];
  lastError: string | null;
  lastSpokenAtMs: number | null;
}

export const DEFAULT_COACH_CONFIG: CoachConfig = {
  enabled: false,
  sarvamApiKey: process.env.EXPO_PUBLIC_SARVAM_API_KEY ?? '',
  openAiApiKey: process.env.EXPO_PUBLIC_OPENAI_API_KEY ?? '',
  languageCode: 'en-IN',
  speaker: 'shubh',
  ttsModel: 'bulbul:v3',
  minAnnouncementGapSec: 20,
  perRuleCooldownSec: 60,
  periodicSummarySec: 120,
  fuelPriceInrPerLiter: 102,
  translateAlertsWithSarvam: true,
};

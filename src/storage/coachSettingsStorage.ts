import { File, Paths } from 'expo-file-system';
import { SarvamLanguageCode } from '../coach';

export interface PersistedCoachSettings {
  sarvamApiKey?: string;
  languageCode?: SarvamLanguageCode;
  speaker?: string;
  tipFrequencySec?: number;
}

const SETTINGS_FILENAME = 'coach-settings.json';

function getSettingsFile(): File {
  return new File(Paths.document, SETTINGS_FILENAME);
}

export async function loadCoachSettings(): Promise<PersistedCoachSettings> {
  try {
    const file = getSettingsFile();
    if (!file.exists) {
      return {};
    }
    const raw = await file.text();
    if (!raw.trim()) {
      return {};
    }
    return JSON.parse(raw) as PersistedCoachSettings;
  } catch {
    return {};
  }
}

export async function saveCoachSettings(patch: PersistedCoachSettings): Promise<void> {
  try {
    const existing = await loadCoachSettings();
    const merged: PersistedCoachSettings = { ...existing, ...patch };
    const file = getSettingsFile();
    await file.write(JSON.stringify(merged));
  } catch (err) {
    console.warn('Failed to persist coach settings:', err);
  }
}

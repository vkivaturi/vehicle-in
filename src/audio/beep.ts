import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const BEEP_ASSET = require('../../assets/beep.wav');

let audioConfigured = false;
let backgroundAudioEnabled = false;
let beepPlayer: AudioPlayer | null = null;

export async function setBeepBackgroundEnabled(enabled: boolean): Promise<void> {
  backgroundAudioEnabled = enabled;
  audioConfigured = false;
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: enabled,
      interruptionMode: 'mixWithOthers',
    });
    audioConfigured = true;
  } catch (err) {
    console.warn('Failed to update audio mode:', err);
  }
}

async function ensureBeepReady(): Promise<AudioPlayer> {
  if (!audioConfigured) {
    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: backgroundAudioEnabled,
      interruptionMode: 'mixWithOthers',
    });
    audioConfigured = true;
  }

  if (!beepPlayer) {
    beepPlayer = createAudioPlayer(BEEP_ASSET);
  }

  return beepPlayer;
}

export async function playReadingBeep(): Promise<void> {
  try {
    const player = await ensureBeepReady();
    await player.seekTo(0);
    player.play();
  } catch (err) {
    console.warn('Failed to play reading beep:', err);
  }
}

export function releaseBeepPlayer(): void {
  if (beepPlayer) {
    try {
      beepPlayer.remove();
    } catch {
      // ignore
    }
    beepPlayer = null;
  }
}

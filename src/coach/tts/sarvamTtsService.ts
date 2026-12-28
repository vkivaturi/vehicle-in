import { Buffer } from 'buffer';
import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import type { SarvamAI } from 'sarvamai';
import { TextToSpeechClient } from 'sarvamai/textToSpeech';
import { debugLogger } from '../../debug/debugLogger';
import { SARVAM_API_TIMEOUT_MS, withTimeout } from '../timeout';
import { TtsSynthesisRequest, TtsSynthesisResult } from '../types';

export interface TtsService {
  updateConfig(options: { apiKey?: string; backgroundAudioEnabled?: boolean }): void;
  synthesize(request: TtsSynthesisRequest): Promise<TtsSynthesisResult>;
  speak(request: TtsSynthesisRequest): Promise<TtsSynthesisResult>;
  speakCached(cacheKey: string, request: TtsSynthesisRequest): Promise<void>;
  stop(): void;
}

const MAX_PLAYBACK_TIMEOUT_MS = 25000;

/**
 * Text-to-Speech Layer (Official `sarvamai/textToSpeech` SDK + expo-audio playback):
 *
 * Uses `TextToSpeechClient.convert(...)` (Bulbul TTS) directly from the subpath export
 * so Metro never pulls in the Node-only `play.mjs` helper (`child_process`).
 * Writes decoded WAV bytes to Expo's cache directory and plays via `expo-audio`.
 */
export class SarvamTtsService implements TtsService {
  private apiKey: string;
  private client: TextToSpeechClient | null = null;
  private backgroundAudioEnabled = false;
  private activePlayer: AudioPlayer | null = null;
  private activePlaybackCleanup: (() => void) | null = null;
  private fileCounter = 0;

  constructor(apiKey = '') {
    this.apiKey = apiKey;
    this.rebuildClient();
  }

  public updateConfig(options: { apiKey?: string; backgroundAudioEnabled?: boolean }): void {
    if (options.apiKey !== undefined && options.apiKey !== this.apiKey) {
      this.apiKey = options.apiKey;
      this.rebuildClient();
    }
    if (options.backgroundAudioEnabled !== undefined) {
      this.backgroundAudioEnabled = options.backgroundAudioEnabled;
    }
  }

  public async synthesize(request: TtsSynthesisRequest): Promise<TtsSynthesisResult> {
    const client = this.ensureClient();
    const cleanText = request.text.trim();
    if (!cleanText) {
      throw new Error('Cannot synthesize empty text.');
    }

    const startMs = Date.now();
    const model = (request.model ?? 'bulbul:v3') as SarvamAI.TextToSpeechModel;
    const speaker = (request.speaker ?? 'shubh') as SarvamAI.TextToSpeechSpeaker;

    let response: SarvamAI.TextToSpeechResponse;
    try {
      debugLogger.log('info', 'sarvam', `Bulbul TTS request (${request.languageCode}, ${speaker})`, `${cleanText.length} chars`);
      response = await withTimeout(
        client.convert(
          {
            text: cleanText,
            language_code: request.languageCode as SarvamAI.TextToSpeechLanguage,
            speaker,
            model,
            pace: request.pace ?? 1.0,
            speech_sample_rate: 22050,
            enable_preprocessing: true,
          },
          { timeoutInSeconds: SARVAM_API_TIMEOUT_MS / 1000, maxRetries: 0 }
        ),
        SARVAM_API_TIMEOUT_MS,
        'Sarvam TTS'
      );
    } catch (err) {
      const latencyMs = Date.now() - startMs;
      const statusCode =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? (err as { statusCode?: number }).statusCode
          : undefined;
      const message = err instanceof Error ? err.message : 'Unknown error';
      const errMsg = statusCode
        ? `Sarvam TTS failed (HTTP ${statusCode}): ${message}`
        : `Sarvam TTS failed: ${message}`;
      debugLogger.updateHealth('sarvam_tts', {
        status: 'error',
        summary: errMsg,
        latencyMs,
        error: errMsg,
        isError: true,
      });
      debugLogger.log('error', 'sarvam', 'Bulbul TTS failed', `${errMsg} (${latencyMs} ms)`);
      throw new Error(errMsg);
    }

    const audioBase64 = response.audios?.[0];
    if (!audioBase64) {
      const errMsg = 'Sarvam TTS returned an empty audio payload.';
      debugLogger.updateHealth('sarvam_tts', {
        status: 'error',
        summary: errMsg,
        latencyMs: Date.now() - startMs,
        error: errMsg,
        isError: true,
      });
      debugLogger.log('error', 'sarvam', errMsg);
      throw new Error(errMsg);
    }

    const wavBytes = new Uint8Array(Buffer.from(audioBase64, 'base64'));
    this.fileCounter = (this.fileCounter + 1) % 4;
    const outputFile = new File(Paths.cache, `sarvam-coach-tts-${this.fileCounter}.wav`);
    await outputFile.write(wavBytes);

    const latencyMs = Date.now() - startMs;
    debugLogger.updateHealth('sarvam_tts', {
      status: latencyMs > 5000 ? 'degraded' : 'healthy',
      summary: `${request.languageCode} · ${(wavBytes.length / 1024).toFixed(0)} KB in ${latencyMs} ms`,
      latencyMs,
      isSuccess: true,
    });
    debugLogger.log(
      latencyMs > 5000 ? 'warn' : 'info',
      'sarvam',
      `Bulbul TTS OK (${latencyMs} ms)`,
      `${request.languageCode} · ${(wavBytes.length / 1024).toFixed(0)} KB WAV`
    );

    return {
      audioBase64,
      localFileUri: outputFile.uri,
      languageCode: request.languageCode,
      spokenText: cleanText,
      latencyMs,
    };
  }

  public async speak(request: TtsSynthesisRequest): Promise<TtsSynthesisResult> {
    const result = await this.synthesize(request);
    await this.playAudioFile(result.localFileUri);
    return result;
  }

  /**
   * Speaks using a persistent cache file keyed by `cacheKey` (e.g., hotspotId + language).
   * Repeat visits to the same daily-commute hotspot replay cached WAV audio at zero Sarvam API cost.
   */
  public async speakCached(cacheKey: string, request: TtsSynthesisRequest): Promise<void> {
    const safeKey = cacheKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const cacheFile = new File(Paths.cache, `sarvam-geo-${safeKey}.wav`);

    if (cacheFile.exists && cacheFile.size > 100) {
      debugLogger.log('info', 'sarvam', 'Bulbul TTS cache hit (₹0 API cost)', safeKey);
      await this.playAudioFile(cacheFile.uri);
      return;
    }

    const result = await this.synthesize(request);
    const wavBytes = new Uint8Array(Buffer.from(result.audioBase64, 'base64'));
    await cacheFile.write(wavBytes);
    await this.playAudioFile(cacheFile.uri);
  }

  public stop(): void {
    if (this.activePlaybackCleanup) {
      this.activePlaybackCleanup();
      this.activePlaybackCleanup = null;
    }
    if (this.activePlayer) {
      try {
        this.activePlayer.pause();
        this.activePlayer.remove();
      } catch {
        // ignore cleanup errors
      }
      this.activePlayer = null;
    }
  }

  private rebuildClient(): void {
    const trimmed = this.apiKey.trim();
    this.client = trimmed ? new TextToSpeechClient({ apiSubscriptionKey: trimmed }) : null;
  }

  private ensureClient(): TextToSpeechClient {
    if (!this.client) {
      throw new Error('Sarvam API key is not configured. Enter your key in Voice Coach settings.');
    }
    return this.client;
  }

  private async playAudioFile(fileUri: string): Promise<void> {
    this.stop();

    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: this.backgroundAudioEnabled,
      interruptionMode: 'duckOthers',
    });

    await new Promise<void>((resolve) => {
      let settled = false;
      const player = createAudioPlayer({ uri: fileUri }, { updateInterval: 200 });
      this.activePlayer = player;

      let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
          timeoutHandle = null;
        }
        subscription.remove();
        this.activePlaybackCleanup = null;
        if (this.activePlayer === player) {
          try {
            player.remove();
          } catch {
            // ignore
          }
          this.activePlayer = null;
        }
        resolve();
      };

      const subscription = player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) {
          finish();
        }
      });

      this.activePlaybackCleanup = finish;
      timeoutHandle = setTimeout(finish, MAX_PLAYBACK_TIMEOUT_MS);

      player.play();
    });
  }
}

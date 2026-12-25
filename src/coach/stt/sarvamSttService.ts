import { File } from 'expo-file-system';
import type { SarvamAI } from 'sarvamai';
import { SpeechToTextClient } from 'sarvamai/speechToText';
import { SttTranscriptionRequest, SttTranscriptionResult } from '../types';

export interface SttService {
  updateApiKey(apiKey: string): void;
  transcribe(request: SttTranscriptionRequest): Promise<SttTranscriptionResult>;
}

/**
 * Speech-to-Text Layer (Skeleton for Feature 2 — Driver Voice Queries):
 *
 * Uses the official `sarvamai/speechToText` SDK subpath (`SpeechToTextClient.transcribe`)
 * so Metro never pulls in the Node-only `play.mjs` helper (`child_process`).
 */
export class SarvamSttService implements SttService {
  private apiKey: string;
  private client: SpeechToTextClient | null = null;

  constructor(apiKey = '') {
    this.apiKey = apiKey;
    this.rebuildClient();
  }

  public updateApiKey(apiKey: string): void {
    if (apiKey !== this.apiKey) {
      this.apiKey = apiKey;
      this.rebuildClient();
    }
  }

  public async transcribe(request: SttTranscriptionRequest): Promise<SttTranscriptionResult> {
    if (!this.client) {
      throw new Error('Sarvam API key is required for Speech-to-Text.');
    }

    const startMs = Date.now();
    const audioFile = new File(request.audioFileUri);
    const bytes = await audioFile.bytes();

    try {
      const response = await this.client.transcribe({
        file: {
          data: bytes,
          filename: 'driver-query.m4a',
          contentType: 'audio/m4a',
        },
        model: 'saaras:v4',
        mode: (request.mode ?? 'codemix') as SarvamAI.Mode,
        language_code:
          request.languageCode && request.languageCode !== 'unknown'
            ? (request.languageCode as SarvamAI.SpeechToTextLanguage)
            : 'unknown',
      });

      return {
        transcript: response.transcript?.trim() ?? '',
        detectedLanguageCode: response.language_code ?? undefined,
        latencyMs: Date.now() - startMs,
      };
    } catch (err) {
      const statusCode =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? (err as { statusCode?: number }).statusCode
          : undefined;
      const message = err instanceof Error ? err.message : 'Unknown error';
      throw new Error(
        statusCode ? `Sarvam STT failed (HTTP ${statusCode}): ${message}` : `Sarvam STT failed: ${message}`
      );
    }
  }

  private rebuildClient(): void {
    const trimmed = this.apiKey.trim();
    this.client = trimmed ? new SpeechToTextClient({ apiSubscriptionKey: trimmed }) : null;
  }
}

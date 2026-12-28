import { File, UploadType } from 'expo-file-system';
import { debugLogger } from '../../debug/debugLogger';
import { SARVAM_API_TIMEOUT_MS, withTimeout } from '../timeout';
import { SttTranscriptionRequest, SttTranscriptionResult } from '../types';

export interface SttService {
  updateApiKey(apiKey: string): void;
  transcribe(request: SttTranscriptionRequest): Promise<SttTranscriptionResult>;
}

const SARVAM_STT_URL = 'https://api.sarvam.ai/speech-to-text';

interface SarvamSttResponseBody {
  transcript?: string;
  language_code?: string | null;
  error?: { message?: string };
  message?: string;
  detail?: unknown;
}

/**
 * Speech-to-Text Layer (Sarvam AI Saaras v4):
 *
 * Uses `expo-file-system`'s native `File.upload` (`UploadType.MULTIPART`) to stream
 * the recorded `.m4a` file directly via iOS/Android native multipart upload to
 * `POST https://api.sarvam.ai/speech-to-text`, avoiding JS Blob / FormData polyfill issues.
 */
export class SarvamSttService implements SttService {
  private apiKey: string;

  constructor(apiKey = '') {
    this.apiKey = apiKey;
  }

  public updateApiKey(apiKey: string): void {
    this.apiKey = apiKey;
  }

  public async transcribe(request: SttTranscriptionRequest): Promise<SttTranscriptionResult> {
    const trimmedKey = this.apiKey.trim();
    if (!trimmedKey) {
      throw new Error('Sarvam API key is required for Speech-to-Text.');
    }

    const startMs = Date.now();
    const audioFile = new File(request.audioFileUri);
    debugLogger.log('info', 'sarvam', 'Saaras STT upload started', `${(audioFile.size / 1024).toFixed(1)} KB audio/mp4`);

    let uploadResult;
    try {
      uploadResult = await withTimeout(
        audioFile.upload(SARVAM_STT_URL, {
          httpMethod: 'POST',
          uploadType: UploadType.MULTIPART,
          fieldName: 'file',
          mimeType: 'audio/mp4',
          headers: {
            'api-subscription-key': trimmedKey,
          },
          parameters: {
            model: 'saaras:v4',
            mode: request.mode ?? 'codemix',
            language_code:
              request.languageCode && request.languageCode !== 'unknown'
                ? request.languageCode
                : 'unknown',
          },
        }),
        SARVAM_API_TIMEOUT_MS,
        'Sarvam STT'
      );
    } catch (err) {
      const latencyMs = Date.now() - startMs;
      const errMsg = err instanceof Error ? err.message : 'Network upload error';
      debugLogger.updateHealth('sarvam_stt', {
        status: 'error',
        summary: errMsg,
        latencyMs,
        error: errMsg,
        isError: true,
      });
      debugLogger.log('error', 'sarvam', 'Saaras STT network error', `${errMsg} (${latencyMs} ms)`);
      throw err;
    }

    const latencyMs = Date.now() - startMs;
    let data: SarvamSttResponseBody = {};
    if (uploadResult.body?.trim()) {
      try {
        data = JSON.parse(uploadResult.body) as SarvamSttResponseBody;
      } catch {
        data = { message: uploadResult.body };
      }
    }

    if (uploadResult.status < 200 || uploadResult.status >= 300) {
      const detail =
        data.error?.message ||
        data.message ||
        (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail ?? ''));
      const errMsg = `Sarvam STT failed (HTTP ${uploadResult.status}): ${detail || 'Unknown error'}`;
      debugLogger.updateHealth('sarvam_stt', {
        status: 'error',
        summary: errMsg,
        latencyMs,
        error: errMsg,
        isError: true,
      });
      debugLogger.log('error', 'sarvam', `Saaras STT HTTP ${uploadResult.status}`, detail || 'Unknown error');
      throw new Error(errMsg);
    }

    const transcript = data.transcript?.trim() ?? '';
    debugLogger.updateHealth('sarvam_stt', {
      status: latencyMs > 5000 ? 'degraded' : 'healthy',
      summary: `Transcribed (${data.language_code ?? 'auto'}) in ${latencyMs} ms`,
      latencyMs,
      isSuccess: true,
    });
    debugLogger.log(
      latencyMs > 5000 ? 'warn' : 'info',
      'sarvam',
      `Saaras STT OK (${latencyMs} ms)`,
      transcript ? `"${transcript.slice(0, 80)}"` : 'Empty transcript'
    );

    return {
      transcript,
      detectedLanguageCode: data.language_code ?? undefined,
      latencyMs,
    };
  }
}

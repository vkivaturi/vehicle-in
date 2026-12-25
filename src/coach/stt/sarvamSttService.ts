import { File, UploadType } from 'expo-file-system';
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

    const uploadResult = await audioFile.upload(SARVAM_STT_URL, {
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
    });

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
      throw new Error(
        `Sarvam STT failed (HTTP ${uploadResult.status}): ${detail || 'Unknown error'}`
      );
    }

    return {
      transcript: data.transcript?.trim() ?? '',
      detectedLanguageCode: data.language_code ?? undefined,
      latencyMs: Date.now() - startMs,
    };
  }
}

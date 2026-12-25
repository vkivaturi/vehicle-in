import type { SarvamAI } from 'sarvamai';
import { TextClient } from 'sarvamai/text';
import { ReasoningAlertInput, ReasoningQueryInput, ReasoningResult } from '../types';

export interface ReasoningEngine {
  /**
   * Feature 1: Turn a real-time monitor alert into a driver-friendly coaching message.
   */
  generateDrivingSuggestion(input: ReasoningAlertInput): Promise<ReasoningResult>;

  /**
   * Feature 2 (Skeleton): Answer general driver questions about OBD data
   * (pollution/emissions, average speed, fuel efficiency, engine health, etc.).
   */
  answerDriverQuery(input: ReasoningQueryInput): Promise<ReasoningResult>;
}

export interface HybridReasoningOptions {
  openAiApiKey?: string;
  openAiModel?: string;
  sarvamApiKey?: string;
  translateWithSarvam?: boolean;
}

/**
 * Reasoning Layer (Hybrid: Static Rules + OpenAI LLM Skeleton):
 *
 * - Phase 1 (Active): Uses deterministic static monitor insights for instant,
 *   zero-hallucination fuel-saving coaching, and localizes them into the selected
 *   Indian language via `sarvamai/text` (`TextClient.translate`, `mayura:v1`) before Bulbul TTS.
 * - Phase 2 (Skeleton): Integrates OpenAI LLM for richer personalized coaching
 *   and general OBD-II Q&A (pollution, average speed, trip insights).
 */
export class HybridReasoningEngine implements ReasoningEngine {
  private openAiApiKey: string;
  private openAiModel: string;
  private sarvamApiKey: string;
  private textClient: TextClient | null = null;
  private translateWithSarvam: boolean;

  constructor(options: HybridReasoningOptions = {}) {
    this.openAiApiKey = options.openAiApiKey ?? '';
    this.openAiModel = options.openAiModel ?? 'gpt-4o-mini';
    this.sarvamApiKey = options.sarvamApiKey ?? '';
    this.translateWithSarvam = options.translateWithSarvam ?? true;
    this.rebuildSarvamClient();
  }

  public updateOptions(options: Partial<HybridReasoningOptions>): void {
    if (options.openAiApiKey !== undefined) this.openAiApiKey = options.openAiApiKey;
    if (options.openAiModel !== undefined) this.openAiModel = options.openAiModel;
    if (options.sarvamApiKey !== undefined && options.sarvamApiKey !== this.sarvamApiKey) {
      this.sarvamApiKey = options.sarvamApiKey;
      this.rebuildSarvamClient();
    }
    if (options.translateWithSarvam !== undefined) {
      this.translateWithSarvam = options.translateWithSarvam;
    }
  }

  public async generateDrivingSuggestion(input: ReasoningAlertInput): Promise<ReasoningResult> {
    // Phase 1 uses the deterministic static rule message directly (fast & reliable while driving)
    const textEn = input.alert.message;

    // If the user chose an Indian language other than en-IN, localize via Sarvam SDK Translate
    let spokenText = textEn;
    if (input.languageCode !== 'en-IN' && this.translateWithSarvam && this.textClient) {
      spokenText = await this.translateViaSarvam(textEn, input.languageCode);
    }

    return {
      textEn,
      spokenText,
      source: 'static_rule',
    };
  }

  public async answerDriverQuery(input: ReasoningQueryInput): Promise<ReasoningResult> {
    // Phase 2 Skeleton: OpenAI LLM call over summarized OBD metrics (pollution, avg speed, etc.)
    if (!this.openAiApiKey.trim()) {
      const fallbackEn = this.buildLocalFallbackAnswer(input);
      const spokenText =
        input.languageCode !== 'en-IN' && this.translateWithSarvam && this.textClient
          ? await this.translateViaSarvam(fallbackEn, input.languageCode)
          : fallbackEn;

      return {
        textEn: fallbackEn,
        spokenText,
        source: 'static_rule',
      };
    }

    // Placeholder for Phase 2 OpenAI Chat Completions integration
    const stubEn = `OpenAI reasoning (${this.openAiModel}) is wired as a skeleton. ${this.buildLocalFallbackAnswer(input)}`;
    return {
      textEn: stubEn,
      spokenText: stubEn,
      source: 'openai_llm',
    };
  }

  private rebuildSarvamClient(): void {
    const trimmed = this.sarvamApiKey.trim();
    this.textClient = trimmed ? new TextClient({ apiSubscriptionKey: trimmed }) : null;
  }

  private buildLocalFallbackAnswer(input: ReasoningQueryInput): string {
    const { summary } = input;
    const speedPart =
      summary.avgSpeedKmh !== null
        ? `Average speed is ${summary.avgSpeedKmh} kilometers per hour.`
        : 'Speed data is not available yet.';
    const mileagePart =
      summary.avgKmpl !== null
        ? `Estimated mileage is ${summary.avgKmpl} kilometers per liter.`
        : '';
    return `Eco score is ${summary.ecoScore} out of 100. ${speedPart} ${mileagePart}`.trim();
  }

  private async translateViaSarvam(text: string, targetLanguageCode: string): Promise<string> {
    if (!this.textClient) {
      return text;
    }

    try {
      const response = await this.textClient.translate({
        input: text,
        source_language_code: 'en-IN',
        target_language_code: targetLanguageCode as SarvamAI.TranslateTargetLanguage,
        model: 'mayura:v1',
        mode: 'modern-colloquial',
      });
      return response.translated_text?.trim() || text;
    } catch {
      // Gracefully fall back to English text if translation fails
      return text;
    }
  }
}

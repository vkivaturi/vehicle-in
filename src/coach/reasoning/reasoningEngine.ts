import type { SarvamAI } from 'sarvamai';
import { ChatClient } from 'sarvamai/chat';
import { TextClient } from 'sarvamai/text';
import { WindowSample } from '../monitors/telemetryMetrics';
import { defaultObdToolRegistry, ObdToolRegistry } from '../tools/obdToolRegistry';
import { ReasoningAlertInput, ReasoningQueryInput, ReasoningResult } from '../types';

export interface ReasoningQueryWithSamplesInput extends ReasoningQueryInput {
  windowSamples: WindowSample[];
}

export interface ReasoningEngine {
  /**
   * Feature 1: Turn a real-time monitor alert into a driver-friendly coaching message.
   */
  generateDrivingSuggestion(input: ReasoningAlertInput): Promise<ReasoningResult>;

  /**
   * Feature 2: Answer driver voice/text queries using Sarvam Reasoning LLM + modular OBD tools.
   */
  answerDriverQuery(input: ReasoningQueryWithSamplesInput): Promise<ReasoningResult>;
}

export interface HybridReasoningOptions {
  sarvamApiKey?: string;
  sarvamChatModel?: string;
  translateWithSarvam?: boolean;
  toolRegistry?: ObdToolRegistry;
}

const SYSTEM_PROMPT = [
  'You are the in-car Vehicle OBD Voice Coach powered by Sarvam AI.',
  'Always reply in clear, concise, natural English (1 to 2 short spoken sentences, no markdown or bullet points) — your response will be translated and spoken aloud to the driver.',
  'IMPORTANT CAPABILITY SCOPE:',
  '- Currently, the ONLY supported driver query feature is calculating the vehicle average speed based on the past 5 minutes of OBD readings via the `get_average_speed_last_5_min` tool.',
  '- If the user asks about average speed (in English, Hindi, Hinglish, or any Indian language), ALWAYS call `get_average_speed_last_5_min` and report the result concisely.',
  '- If the user asks about ANYTHING ELSE (such as pollution, mileage, fuel efficiency, RPM, coolant, battery, weather, or general questions), do NOT guess or answer it. Politely inform the user that only average speed based on the past 5 minutes of readings is supported currently.',
].join('\n');

/**
 * Reasoning Layer (100% Sarvam AI Stack: Static Rules + Sarvam Chat LLM with Modular Tool Calling):
 *
 * - Feature 1: Static eco-driving monitor insights localized via `sarvamai/text` (`mayura:v1`).
 * - Feature 2: Driver Q&A powered by `sarvamai/chat` (`sarvam-105b-conversations`) with
 *   modular function calling via `ObdToolRegistry` (same Sarvam API key for STT, Reasoning, Translate, TTS).
 */
export class HybridReasoningEngine implements ReasoningEngine {
  private sarvamApiKey: string;
  private sarvamChatModel: string;
  private textClient: TextClient | null = null;
  private chatClient: ChatClient | null = null;
  private translateWithSarvam: boolean;
  private toolRegistry: ObdToolRegistry;

  constructor(options: HybridReasoningOptions = {}) {
    this.sarvamApiKey = options.sarvamApiKey ?? '';
    this.sarvamChatModel = options.sarvamChatModel ?? 'sarvam-105b-conversations';
    this.translateWithSarvam = options.translateWithSarvam ?? true;
    this.toolRegistry = options.toolRegistry ?? defaultObdToolRegistry;
    this.rebuildSarvamClients();
  }

  public updateOptions(options: Partial<HybridReasoningOptions>): void {
    if (options.sarvamChatModel !== undefined) {
      this.sarvamChatModel = options.sarvamChatModel;
    }
    if (options.sarvamApiKey !== undefined && options.sarvamApiKey !== this.sarvamApiKey) {
      this.sarvamApiKey = options.sarvamApiKey;
      this.rebuildSarvamClients();
    }
    if (options.translateWithSarvam !== undefined) {
      this.translateWithSarvam = options.translateWithSarvam;
    }
    if (options.toolRegistry !== undefined) {
      this.toolRegistry = options.toolRegistry;
    }
  }

  public async generateDrivingSuggestion(input: ReasoningAlertInput): Promise<ReasoningResult> {
    const textEn = input.alert.message;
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

  public async answerDriverQuery(input: ReasoningQueryWithSamplesInput): Promise<ReasoningResult> {
    if (!this.chatClient) {
      throw new Error('Sarvam API key is required for Voice Q&A reasoning.');
    }

    const model = this.sarvamChatModel as SarvamAI.SarvamModelIds;
    const tools = this.toolRegistry.toSarvamTools();
    const toolsUsed: string[] = [];

    const messages: SarvamAI.ChatCompletionRequestMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: input.queryText },
    ];

    // Turn 1: Let Sarvam Reasoning LLM decide whether to call a registered OBD tool
    const firstResponse = await this.chatClient.completions({
      model,
      messages,
      tools,
      tool_choice: 'auto',
      temperature: 0.2,
      max_tokens: 180,
    });

    const firstMessage = firstResponse.choices?.[0]?.message;
    const toolCalls = firstMessage?.tool_calls ?? [];

    let finalAnswerEn = firstMessage?.content?.trim() ?? '';

    // Turn 2: Execute requested modular OBD tools locally and return results to Sarvam LLM
    if (toolCalls.length > 0) {
      messages.push({
        role: 'assistant',
        content: firstMessage?.content ?? '',
        tool_calls: toolCalls,
      });

      for (const call of toolCalls) {
        const toolName = call.function.name;
        toolsUsed.push(toolName);
        const result = this.toolRegistry.executeTool(toolName, call.function.arguments, {
          summary: input.summary,
          windowSamples: input.windowSamples,
          recentReadings: input.recentReadings,
        });

        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result.data),
        });
      }

      const secondResponse = await this.chatClient.completions({
        model,
        messages,
        tools,
        tool_choice: 'none',
        temperature: 0.2,
        max_tokens: 180,
      });

      finalAnswerEn = secondResponse.choices?.[0]?.message?.content?.trim() ?? finalAnswerEn;
    }

    if (!finalAnswerEn) {
      finalAnswerEn =
        'Currently, only average speed based on the past 5 minutes of readings is supported.';
    }

    // Localize into the selected Indian language before Bulbul TTS
    const spokenText =
      input.languageCode !== 'en-IN' && this.translateWithSarvam && this.textClient
        ? await this.translateViaSarvam(finalAnswerEn, input.languageCode)
        : finalAnswerEn;

    return {
      textEn: finalAnswerEn,
      spokenText,
      source: 'sarvam_llm',
      toolsUsed,
    };
  }

  private rebuildSarvamClients(): void {
    const trimmed = this.sarvamApiKey.trim();
    if (trimmed) {
      this.textClient = new TextClient({ apiSubscriptionKey: trimmed });
      this.chatClient = new ChatClient({ apiSubscriptionKey: trimmed });
    } else {
      this.textClient = null;
      this.chatClient = null;
    }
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
      return text;
    }
  }
}

import type { SarvamAI } from 'sarvamai';
import { ChatClient } from 'sarvamai/chat';
import { TextClient } from 'sarvamai/text';
import { debugLogger } from '../../debug/debugLogger';
import { ObdColumnMetadata, obdSqlStore } from '../../storage/obdSqlStore';
import { WindowSample } from '../monitors/telemetryMetrics';
import { SARVAM_API_TIMEOUT_MS, withTimeout } from '../timeout';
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
   * Feature 2: Answer any driver voice/text query using ONLY `obd_schema_metadata`
   * + deterministic SQLite execution via `run_obd_sql_query`.
   */
  answerDriverQuery(input: ReasoningQueryWithSamplesInput): Promise<ReasoningResult>;
}

export interface HybridReasoningOptions {
  sarvamApiKey?: string;
  sarvamChatModel?: string;
  translateWithSarvam?: boolean;
  toolRegistry?: ObdToolRegistry;
}

function buildMetadataSystemPrompt(
  metadata: ObdColumnMetadata[],
  rowCount: number,
  nowEpochMs: number
): string {
  const compactSchema = metadata
    .map(
      (m) =>
        `- ${m.column_name} (${m.data_type}${m.unit ? `, ${m.unit}` : ''}): ${m.description}`
    )
    .join('\n');

  return [
    'You are the in-car Vehicle OBD Voice Coach powered by Sarvam AI.',
    'Always reply in clear, concise, natural English (1 to 2 short spoken sentences, no markdown or bullet points) — your reply will be translated and spoken aloud to the driver.',
    '',
    `Current Unix time (now_epoch_ms): ${nowEpochMs}`,
    `Total rows stored in SQLite table \`obd_readings\`: ${rowCount}`,
    'Available columns in `obd_readings` (from `obd_schema_metadata`):',
    compactSchema,
    '',
    'RULES:',
    '1. NEVER invent numbers. To answer any question about the vehicle or trip, write a single read-only SQLite SELECT query against `obd_readings` using ONLY the columns listed above, and call `run_obd_sql_query`.',
    '2. For time-windowed questions (e.g., "past 5 minutes", "last 10 minutes"), filter using `epoch_ms >= <now_epoch_ms - N*60000>`. If no time window is specified, query all rows or recent rows as appropriate.',
    '3. Round numeric answers cleanly (e.g., 1 decimal place) and include units (km/h, rpm, °C, V, %, km/l).',
    '4. If the driver asks about a parameter NOT present in `obd_schema_metadata` (for example tire pressure or oil life when no such column exists), do NOT call the tool or guess — politely tell the driver that their vehicle OBD sensors do not report that parameter.',
  ].join('\n');
}

/**
 * Reasoning Layer (100% Sarvam AI Stack: Static Rules + Token-Optimized Text-to-SQL):
 *
 * - Feature 1: Static eco-driving monitor insights localized via `sarvamai/text` (`mayura:v1`).
 * - Feature 2: Exposes ONLY `obd_schema_metadata` (never raw rows) to `sarvamai/chat`
 *   (`sarvam-105b-conversations`), which writes a deterministic SQLite SELECT query executed
 *   by `run_obd_sql_query`, then speaks the concise result via Bulbul TTS.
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

    const sqlStatus = await obdSqlStore.init();
    if (!sqlStatus.ready) {
      const calibratingEn = `I am still calibrating your vehicle sensors. I have ${sqlStatus.bufferedCount} of ${sqlStatus.requiredCount} readings so far. Please ask again in a moment.`;
      const spokenText =
        input.languageCode !== 'en-IN' && this.translateWithSarvam && this.textClient
          ? await this.translateViaSarvam(calibratingEn, input.languageCode)
          : calibratingEn;

      return {
        textEn: calibratingEn,
        spokenText,
        source: 'static_rule',
        toolsUsed: [],
      };
    }

    const metadata = await obdSqlStore.getMetadata();
    const systemPrompt = buildMetadataSystemPrompt(metadata, sqlStatus.rowCount, Date.now());
    const model = this.sarvamChatModel as SarvamAI.SarvamModelIds;
    const tools = this.toolRegistry.toSarvamTools();
    const toolsUsed: string[] = [];
    let executedSql: string | undefined;

    const messages: SarvamAI.ChatCompletionRequestMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: input.queryText },
    ];

    const reasoningStartMs = Date.now();
    debugLogger.log('info', 'sarvam', `Sarvam LLM query (${model})`, `"${input.queryText.slice(0, 80)}"`);

    let firstResponse;
    try {
      // Turn 1: Sarvam LLM sees ONLY `obd_schema_metadata` and forms a SQLite SELECT query (5s timeout)
      firstResponse = await withTimeout(
        this.chatClient.completions(
          {
            model,
            messages,
            tools,
            tool_choice: 'auto',
            temperature: 0.1,
            max_tokens: 240,
          },
          { timeoutInSeconds: SARVAM_API_TIMEOUT_MS / 1000, maxRetries: 0 }
        ),
        SARVAM_API_TIMEOUT_MS,
        'Sarvam Reasoning'
      );
    } catch (err) {
      const latencyMs = Date.now() - reasoningStartMs;
      const errMsg = err instanceof Error ? err.message : 'Sarvam Chat LLM failed';
      debugLogger.updateHealth('sarvam_reasoning', {
        status: 'error',
        summary: errMsg,
        latencyMs,
        error: errMsg,
        isError: true,
      });
      debugLogger.log('error', 'sarvam', 'Sarvam Reasoning Turn 1 failed', `${errMsg} (${latencyMs} ms)`);
      throw err;
    }

    const firstMessage = firstResponse.choices?.[0]?.message;
    const toolCalls = firstMessage?.tool_calls ?? [];

    let finalAnswerEn = firstMessage?.content?.trim() ?? '';

    // Turn 2: Execute deterministic SQLite query locally and pass compact result back to Sarvam LLM
    if (toolCalls.length > 0) {
      messages.push({
        role: 'assistant',
        content: firstMessage?.content ?? '',
        tool_calls: toolCalls,
      });

      for (const call of toolCalls) {
        const toolName = call.function.name;
        toolsUsed.push(toolName);
        const result = await this.toolRegistry.executeTool(toolName, call.function.arguments, {
          summary: input.summary,
          windowSamples: input.windowSamples,
          recentReadings: input.recentReadings,
        });

        if (typeof result.data.executedSql === 'string') {
          executedSql = result.data.executedSql;
        }

        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result.data),
        });
      }

      try {
        const secondResponse = await withTimeout(
          this.chatClient.completions(
            {
              model,
              messages,
              tools,
              tool_choice: 'none',
              temperature: 0.2,
              max_tokens: 180,
            },
            { timeoutInSeconds: SARVAM_API_TIMEOUT_MS / 1000, maxRetries: 0 }
          ),
          SARVAM_API_TIMEOUT_MS,
          'Sarvam Reasoning'
        );

        finalAnswerEn = secondResponse.choices?.[0]?.message?.content?.trim() ?? finalAnswerEn;
      } catch (err) {
        const latencyMs = Date.now() - reasoningStartMs;
        const errMsg = err instanceof Error ? err.message : 'Sarvam Chat LLM Turn 2 failed';
        debugLogger.updateHealth('sarvam_reasoning', {
          status: 'error',
          summary: errMsg,
          latencyMs,
          error: errMsg,
          isError: true,
        });
        debugLogger.log('error', 'sarvam', 'Sarvam Reasoning Turn 2 failed', `${errMsg} (${latencyMs} ms)`);
        throw err;
      }
    }

    const reasoningLatencyMs = Date.now() - reasoningStartMs;
    debugLogger.updateHealth('sarvam_reasoning', {
      status: reasoningLatencyMs > 8000 ? 'degraded' : 'healthy',
      summary: `${toolsUsed.length > 0 ? 'SQL tool used' : 'Direct reply'} · ${reasoningLatencyMs} ms`,
      latencyMs: reasoningLatencyMs,
      isSuccess: true,
    });
    debugLogger.log(
      reasoningLatencyMs > 8000 ? 'warn' : 'info',
      'sarvam',
      `Sarvam Reasoning OK (${reasoningLatencyMs} ms)`,
      executedSql ? `SQL: ${executedSql}` : 'No SQL tool needed'
    );

    if (!finalAnswerEn) {
      finalAnswerEn = 'Sorry, I could not find matching vehicle data for that question.';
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
      executedSql,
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

    const startMs = Date.now();
    try {
      const response = await withTimeout(
        this.textClient.translate(
          {
            input: text,
            source_language_code: 'en-IN',
            target_language_code: targetLanguageCode as SarvamAI.TranslateTargetLanguage,
            model: 'mayura:v1',
            mode: 'modern-colloquial',
          },
          { timeoutInSeconds: SARVAM_API_TIMEOUT_MS / 1000, maxRetries: 0 }
        ),
        SARVAM_API_TIMEOUT_MS,
        'Sarvam Translate'
      );
      const latencyMs = Date.now() - startMs;
      debugLogger.updateHealth('sarvam_translate', {
        status: latencyMs > 4000 ? 'degraded' : 'healthy',
        summary: `en-IN → ${targetLanguageCode} in ${latencyMs} ms`,
        latencyMs,
        isSuccess: true,
      });
      debugLogger.log(
        latencyMs > 4000 ? 'warn' : 'info',
        'sarvam',
        `Mayura Translate OK (${latencyMs} ms)`,
        `en-IN → ${targetLanguageCode}`
      );
      return response.translated_text?.trim() || text;
    } catch (err) {
      const latencyMs = Date.now() - startMs;
      const errMsg = err instanceof Error ? err.message : 'Translation failed';
      debugLogger.updateHealth('sarvam_translate', {
        status: 'error',
        summary: `Fallback to EN (${errMsg})`,
        latencyMs,
        error: errMsg,
        isError: true,
      });
      debugLogger.log('error', 'sarvam', 'Mayura Translate failed (falling back to EN)', errMsg);
      return text;
    }
  }
}

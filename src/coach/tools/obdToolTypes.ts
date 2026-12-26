import type { SarvamAI } from 'sarvamai';
import { ObdReadingDump } from '../../types/obd';
import { WindowSample } from '../monitors/telemetryMetrics';
import { TripTelemetrySummary } from '../types';

export interface ObdToolContext {
  summary: TripTelemetrySummary;
  windowSamples: WindowSample[];
  recentReadings: ObdReadingDump[];
}

export interface ObdToolExecutionResult {
  toolName: string;
  ok: boolean;
  data: Record<string, unknown>;
}

/**
 * Modular OBD Tool contract (supports sync or async tools, such as SQLite queries).
 * Add new driver Q&A capabilities by implementing this interface and registering it
 * in `ObdToolRegistry`.
 */
export interface ObdToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (
    args: Record<string, unknown>,
    context: ObdToolContext
  ) => Promise<ObdToolExecutionResult> | ObdToolExecutionResult;
}

export type SarvamToolSchema = SarvamAI.ChatCompletionTool;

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
 * Modular OBD Tool contract.
 * Add new driver Q&A capabilities (e.g., pollution/fuel trims, mileage, DTCs, idling)
 * by implementing this interface and registering it in `ObdToolRegistry`.
 */
export interface ObdToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (args: Record<string, unknown>, context: ObdToolContext) => ObdToolExecutionResult;
}

export type SarvamToolSchema = SarvamAI.ChatCompletionTool;

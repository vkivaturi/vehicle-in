import { ObdToolDefinition } from './obdToolTypes';

/**
 * Modular Tool #1: Average Speed over the past 5 minutes of OBD-II readings.
 * Uses PID `0D` (Vehicle Speed) samples collected inside the rolling 5-minute window.
 */
export const averageSpeedTool: ObdToolDefinition = {
  name: 'get_average_speed_last_5_min',
  description:
    'Calculates the vehicle average speed, minimum speed, and maximum speed (in km/h) from OBD-II readings collected during the past 5 minutes.',
  parameters: {
    type: 'object',
    properties: {},
    additionalProperties: false,
  },
  execute: (_args, context) => {
    const windowMinutes = Math.max(1, Math.round(context.summary.windowSeconds / 60));
    const speedValues = context.windowSamples
      .map((s) => s.instant.speedKmh)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    if (speedValues.length === 0) {
      return {
        toolName: 'get_average_speed_last_5_min',
        ok: true,
        data: {
          hasData: false,
          windowMinutes,
          sampleCount: 0,
          message: `No vehicle speed readings were recorded in the past ${windowMinutes} minutes.`,
        },
      };
    }

    const sum = speedValues.reduce((acc, v) => acc + v, 0);
    const averageSpeedKmh = Math.round((sum / speedValues.length) * 10) / 10;
    const minSpeedKmh = Math.round(Math.min(...speedValues) * 10) / 10;
    const maxSpeedKmh = Math.round(Math.max(...speedValues) * 10) / 10;

    return {
      toolName: 'get_average_speed_last_5_min',
      ok: true,
      data: {
        hasData: true,
        windowMinutes,
        sampleCount: speedValues.length,
        averageSpeedKmh,
        minSpeedKmh,
        maxSpeedKmh,
        unit: 'km/h',
      },
    };
  },
};

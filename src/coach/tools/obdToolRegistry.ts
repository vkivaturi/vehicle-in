import { ObdToolContext, ObdToolDefinition, ObdToolExecutionResult, SarvamToolSchema } from './obdToolTypes';
import { sqlQueryTool } from './sqlQueryTool';

/**
 * Central modular registry for OBD-II voice Q&A tools exposed to Sarvam Reasoning LLM.
 * Primary tool: `run_obd_sql_query` (deterministic SQLite execution over dynamically
 * discovered vehicle columns). Additional tools can be registered cleanly via `register(...)`.
 */
export class ObdToolRegistry {
  private tools = new Map<string, ObdToolDefinition>();

  constructor(initialTools: ObdToolDefinition[] = [sqlQueryTool]) {
    for (const tool of initialTools) {
      this.register(tool);
    }
  }

  public register(tool: ObdToolDefinition): void {
    this.tools.set(tool.name, tool);
  }

  public listTools(): ObdToolDefinition[] {
    return Array.from(this.tools.values());
  }

  public toSarvamTools(): SarvamToolSchema[] {
    return this.listTools().map((tool) => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    }));
  }

  public async executeTool(
    toolName: string,
    rawArguments: string | undefined,
    context: ObdToolContext
  ): Promise<ObdToolExecutionResult> {
    const tool = this.tools.get(toolName);
    if (!tool) {
      return {
        toolName,
        ok: false,
        data: { error: `Unknown tool: ${toolName}` },
      };
    }

    let parsedArgs: Record<string, unknown> = {};
    if (rawArguments && rawArguments.trim()) {
      try {
        const parsed = JSON.parse(rawArguments) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          parsedArgs = parsed as Record<string, unknown>;
        }
      } catch {
        parsedArgs = {};
      }
    }

    return tool.execute(parsedArgs, context);
  }
}

export const defaultObdToolRegistry = new ObdToolRegistry();

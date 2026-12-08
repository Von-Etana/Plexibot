import type { HermesToolCall } from '../types/index.js';

const TOOL_CALL_REGEX = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g;
const THINK_REGEX = /<think>[\s\S]*?<\/think>/g;

/**
 * Checks whether a Hermes completion contains at least one <tool_call> block.
 */
export function hasToolCalls(content: string): boolean {
  return /<tool_call>\s*[\s\S]*?\s*<\/tool_call>/.test(content);
}

/**
 * Removes <tool_call>...</tool_call> and Hermes 4 <think>...</think> blocks for clean text output.
 */
export function stripToolCalls(content: string): string {
  return content
    .replace(TOOL_CALL_REGEX, '')
    .replace(THINK_REGEX, '')
    .trim();
}

/**
 * Parses all <tool_call>...</tool_call> blocks from a Hermes 3/4 assistant completion.
 * Malformed JSON blocks are skipped gracefully so valid calls in the same turn still run.
 */
export function parseToolCalls(
  content: string,
  onParseError?: (raw: string, err: unknown) => void,
): HermesToolCall[] {
  const calls: HermesToolCall[] = [];
  const matches = content.matchAll(TOOL_CALL_REGEX);
  for (const match of matches) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        parsed &&
        typeof parsed === 'object' &&
        'name' in parsed &&
        typeof (parsed as { name: unknown }).name === 'string'
      ) {
        const record = parsed as { name: string; arguments?: unknown };
        const args =
          record.arguments &&
          typeof record.arguments === 'object' &&
          !Array.isArray(record.arguments)
            ? (record.arguments as Record<string, unknown>)
            : {};
        calls.push({ name: record.name, arguments: args });
      }
    } catch (err) {
      onParseError?.(raw, err);
    }
  }
  return calls;
}

/**
 * Formats a tool execution result into Hermes <tool_response> XML for the next user turn.
 */
export function buildToolResponseMessage(
  toolName: string,
  result: unknown,
): string {
  return `<tool_response>\n${JSON.stringify({ name: toolName, content: result })}\n</tool_response>`;
}

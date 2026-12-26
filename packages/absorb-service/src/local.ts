/**
 * HoloAbsorb's local door (`@holoscript/absorb-service/local`): absorb a project, search it and
 * ask about its structure. Nothing here opens a network connection, whatever addresses and keys
 * the environment holds. `@holoscript/absorb-service/mcp` adds the online tools.
 */
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { codebaseTools, handleCodebaseTool } from './mcp/codebase-tools';
import { graphSearchTools, handleGraphSearchTool } from './mcp/graph-search-tools';

export { handleCodebaseTool };

export const localTools: Tool[] = [...codebaseTools, ...graphSearchTools];

export async function handleLocalTool(
  name: string,
  args: Record<string, unknown>
): Promise<unknown | null> {
  return graphSearchTools.some((tool) => tool.name === name)
    ? handleGraphSearchTool(name, args)
    : handleCodebaseTool(name, args);
}

/**
 * What HoloMesh needs from the server it runs in.
 *
 * HoloMesh imports nothing from the rest of the server. The server hands these
 * in once, through `connectHoloMesh`; src/holomesh-door.ts does it here. A part
 * that needs a connection nobody made refuses, so a missing rule never reads as
 * permission.
 */
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { SigningContext } from './identity/signing-middleware';

export type ToolRiskLevel = 'low' | 'medium' | 'high' | 'critical';

/** Who may call which tool. */
export interface ToolRules {
  /** Throws when the caller may not run this tool. */
  assertAuthorized(toolName: string, caller: SigningContext | undefined, via: string): void;
  riskLevel(toolName: string): ToolRiskLevel;
  scopes(toolName: string): string[];
}

/** Starting checks on a pushed commit, and reporting them to GitHub. */
export interface CheckRunner {
  build(push: { repo: string; sha: string; profile: 'quick' }): {
    workload: unknown;
    contexts: string[];
  };
  submit(workload: unknown): Promise<{
    ok: boolean;
    workloadId?: string;
    jobIdToGate?: Record<string, string>;
    error?: string;
  }>;
  postStatuses(
    repo: string,
    sha: string,
    contexts: string[],
    state: 'pending' | 'success' | 'failure' | 'error',
    description: string
  ): Promise<void>;
  pollAndReport(run: {
    repo: string;
    sha: string;
    workloadId: string;
    jobIdToGate: Record<string, string>;
    timeoutMs?: number;
  }): Promise<void>;
}

export interface HoloMeshConnections {
  toolRules: ToolRules;
  /** Runs one of the server's own tools and returns the tool's own result. */
  runTool(
    toolName: string,
    args: Record<string, unknown>,
    caller?: SigningContext
  ): Promise<unknown>;
  /** Writes a refused sign-in to the server's audit log. */
  recordRefusal(refusal: { agentId: string; ip?: string; reason: string }): void;
  checkRunner: CheckRunner;
  /** The server's robot tools, which HoloMesh publishes to other agents. */
  robotTools: { tools: Tool[]; clear(): void };
  /** True only for a caller on this machine, when the operator allowed that. */
  isTrustedLocalPeer(remoteAddress: string | undefined): boolean;
}

let connections: Partial<HoloMeshConnections> = {};

/** Adds or replaces connections. Returns a function that puts the old ones back. */
export function connectHoloMesh(made: Partial<HoloMeshConnections>): () => void {
  const before = connections;
  connections = { ...before, ...made };
  return () => {
    connections = before;
  };
}

export function connection<K extends keyof HoloMeshConnections>(name: K): HoloMeshConnections[K] {
  const made = connections[name];
  if (!made) throw new Error(`HoloMesh is not connected to a server: ${name}`);
  return made as HoloMeshConnections[K];
}

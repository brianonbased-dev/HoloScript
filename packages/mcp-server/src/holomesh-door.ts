/**
 * The one door between this server and HoloMesh.
 *
 * Server code uses HoloMesh through this file and never reaches into
 * ./holomesh/. Loading it also hands HoloMesh what it needs from the server, so
 * nothing in the server can use HoloMesh unconnected. index.ts also re-exports
 * ./holomesh/index as part of the package's public API.
 */
import { buildWorkload, pollWorkloadAndReport, postGithubStatuses } from './holo-ci-tools';
import { submitWorkload, type HoloCiWorkload } from './holo-ci-tools';
import { connectHoloMesh } from './holomesh/host';
import { isTrustedLoopbackMcpPeer, resolveMcpBindHost } from './http-bind-host';
import { clearRobotAiRegistries, robotAiMcpTools } from './robot-ai-mcp-tools';
import { getAuditLogger } from './security/audit-log';
import {
  assertReentrantToolAuthorized,
  getToolRiskLevel,
  getToolScopes,
} from './security/tool-scopes';

connectHoloMesh({
  toolRules: {
    assertAuthorized: assertReentrantToolAuthorized,
    riskLevel: getToolRiskLevel,
    scopes: getToolScopes,
  },
  // Loaded when used: index.ts itself loads this file.
  runTool: async (toolName, args, caller) =>
    (await import('./index')).executeReentrantTool(toolName, args, caller),
  recordRefusal: (refusal) => getAuditLogger().logAuthEvent({ event: 'auth_failure', ...refusal }),
  checkRunner: {
    build: buildWorkload,
    submit: (workload) => submitWorkload(workload as HoloCiWorkload['workload']),
    postStatuses: postGithubStatuses,
    pollAndReport: pollWorkloadAndReport,
  },
  robotTools: { tools: robotAiMcpTools, clear: clearRobotAiRegistries },
  isTrustedLocalPeer: (remoteAddress) =>
    isTrustedLoopbackMcpPeer({
      enabled: process.env.MCP_TRUST_LOOPBACK === 'true',
      bindHost: resolveMcpBindHost(),
      remoteAddress,
    }),
});

export * from './holomesh/host';

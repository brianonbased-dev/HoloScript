/**
 * What the server that runs HoloMesh may use of it, beyond the public tools in
 * ./index. If the server needs something else, it is added here.
 */
export * from './index';
export { connectHoloMesh, type HoloMeshConnections } from './connections';

// Requests
export { handleHoloMeshRoute } from './http-routes';
export { handleAttestationRoutes } from './routes/attestation-routes';
export { handleCustodialWalletRoutes } from './routes/custodial-wallet-routes';
export { handleIdentityExportRoutes } from './routes/identity-export-routes';
export { handleVaultLeaseRoutes } from './routes/vault-lease-routes';
export { applyEdgeSafeSseHeaders } from './sse-edge-headers';
export { WebRTCSignalingServer } from './webrtc-signaling';

// Who is calling
export {
  hasBearerCapability,
  resolveFromSignedManifest,
  resolveRequestingAgent,
  resolveToolCaller,
} from './auth-utils';
export { hasTeamPermission, json, parseJsonBody, requireTeamAccessFresh } from './utils';
export { initDurableAttestationRegistry } from './identity/attestation-persistence';
export { defaultSignerMapsToCaller } from './identity/board-signer-binding';
export {
  extractAndVerifySigning,
  getAttestationRegistry,
  publicAnonymousContext,
  requireCapability,
  type RequireCapabilityOptions,
  type SigningContext,
} from './identity/signing-middleware';
export { resolveSecretWithLease, VaultLeaseError } from './identity/vault-lease-registry';
export {
  canonicalizeBody,
  extractEnvelope,
  verifyEnvelope,
  type SignedEnvelope,
} from './request-signing';
export { MockSigner, type Signer } from './signing/signer';

// Stored state
export {
  agentKeyStore,
  FOUNDER_AGENT_ID,
  geoAnchorStore,
  initStores,
  inviteStore,
  keyRegistry,
  playerStore,
  reloadTeam,
  SEEDABLE_KEY_ENV_VARS,
  stateStore,
  teamPresenceStore,
  teamStore,
} from './state';
export type { GeoAnchorSafetyEnvelope, StoredGeoAnchor } from './geo-anchor-store';
export { generateInviteToken } from './invite-store';
export type { StoredPlayer } from './player-store';
export { queryAdminOperationsAudit } from './admin-operations-audit';

// Knowledge
export { getConsolidationBridge } from './consolidation-bridge';
export { entitledSearchRows, mcpToolViewer, type PremiumViewer } from './entry-lookup';
export { hidePremiumTextIfPremium, isPremiumEntry, premiumTeaser } from './premium-view';

// Agents and other services
export { loadNativeAgentCompositions } from './agent/loader';
export {
  advanceNegotiation,
  createNegotiation,
  getNegotiation,
  listNegotiationsForTeam,
  settleNegotiation,
  settleNegotiationWithAnchor,
  type AdvanceNegotiationResult,
  type Negotiation,
  type NegotiationQuote,
} from './agent-negotiation';
export { resolveHolomeshApiBase } from './api-base';
export {
  buildMeshToolManifest,
  initMeshToolRegistry,
  publishMeshToolManifest,
  startMeshToolRegistrySweep,
} from './mesh-tool-registry';
export { formatBroadcastContextMarkdown } from './moltbook-broadcast-context';
export { buildMoltbookCrosspostPayload, createMoltbookPost } from './moltbook-post';
export { getClient as getHoloMeshOrchestratorClient } from './orchestrator-client';
export type {
  GossipDeltaRequest,
  HoloMeshBearerCapability,
  RegisteredAgent,
  TeamFleetSnapshotRecord,
} from './types';

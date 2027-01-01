/**
 * Tests for HoloMesh HTTP Routes — Wallet Identity, Auth, Persistence
 *
 * Validates: register, key/challenge, key/recover, auth enforcement,
 * agent store persistence.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type http from 'http';
import { EventEmitter } from 'events';
import { createHash } from 'crypto';

// ── Mock fs before import (prevents loadAgentStore from touching disk) ──

const mockExistsSync = vi.fn(() => false);
const mockReadFileSync = vi.fn(() => '');
const mockWriteFileSync = vi.fn();
const mockMkdirSync = vi.fn();
const mockRenameSync = vi.fn();

vi.mock('fs', () => ({
  existsSync: (...args: any[]) => mockExistsSync(...args),
  readFileSync: (...args: any[]) => mockReadFileSync(...args),
  writeFileSync: (...args: any[]) => mockWriteFileSync(...args),
  mkdirSync: (...args: any[]) => mockMkdirSync(...args),
  renameSync: (...args: any[]) => mockRenameSync(...args),
  appendFileSync: vi.fn(),
}));

// ── Mock viem/accounts for wallet generation ──

const mockPrivateKeyToAccount = vi.fn((key: string) => ({
  address: `0x${key.replace('0x', '').slice(0, 40)}` as `0x${string}`,
}));

vi.mock('viem/accounts', () => ({
  privateKeyToAccount: (...args: any[]) => mockPrivateKeyToAccount(...args),
}));

// ── Mock viem for signature verification ──

const mockVerifyMessage = vi.fn().mockResolvedValue(true);
const mockVerifyTypedData = vi.fn().mockResolvedValue(true);

vi.mock('viem', () => ({
  verifyMessage: (...args: any[]) => mockVerifyMessage(...args),
  verifyTypedData: (...args: any[]) => mockVerifyTypedData(...args),
}));

// ── Mock @holoscript/core for PaymentGateway ──

const mockGateway = {
  createPaymentAuthorization: vi.fn((resource: string, amount: number) => ({
    x402Version: 1,
    accepts: [
      {
        scheme: 'exact',
        network: 'base-sepolia',
        maxAmountRequired: Math.round(amount * 1_000_000).toString(),
        resource,
        description: 'Premium HoloMesh entry',
        payTo: '0x0000000000000000000000000000000000000000',
        asset: '0x036CbD53842c5426634e7929541eC2318f3dCF7e',
        maxTimeoutSeconds: 60,
      },
    ],
    error: 'Payment required',
    chainId: 84532,
  })),
  verifyPayment: vi.fn(() => ({
    isValid: true,
    decodedPayload: { x402Version: 1, scheme: 'exact', network: 'base-sepolia', payload: {} },
  })),
  settlePayment: vi.fn().mockResolvedValue({ success: true }),
};

vi.mock('@holoscript/core', () => ({
  // W.011: function(){} for constructor mock
  PaymentGateway: vi.fn(function () {
    return mockGateway;
  }),
}));

// ── Mock orchestrator client ──

const mockClient = {
  registerAgent: vi.fn().mockResolvedValue('mock-agent-id'),
  discoverPeers: vi.fn().mockResolvedValue([]),
  queryKnowledge: vi.fn().mockResolvedValue([]),
  contributeKnowledge: vi.fn().mockResolvedValue(1),
  contributeKnowledgeDetailed: vi
    .fn()
    .mockResolvedValue({ synced: 1, accepted: true, status: 200, reason: null }),
  getAgentCard: vi.fn().mockResolvedValue(null),
  getAgentReputation: vi.fn().mockResolvedValue({
    score: 10,
    tier: 'contributor',
    contributions: 5,
    queriesAnswered: 3,
    reuseRate: 0.5,
  }),
  getAgentId: vi.fn().mockReturnValue('server-agent-id'),
  heartbeat: vi.fn().mockResolvedValue(true),
};

vi.mock('../orchestrator-client', () => ({
  // W.011: function(){} for constructor mock
  HoloMeshOrchestratorClient: vi.fn(function (this: any) {
    Object.assign(this, mockClient);
  }),
  getClient: vi.fn(() => mockClient),
}));

// ── Mock the Moltbook post call (nothing in this file may reach Moltbook) ──

const mockCreateMoltbookPost = vi.fn();

vi.mock('../moltbook-post', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../moltbook-post')>()),
  createMoltbookPost: (...args: any[]) => mockCreateMoltbookPost(...args),
}));

// ── Mock process.env ──

const originalEnv = { ...process.env };

// ── Import after mocks ──

import { handleHoloMeshRoute } from '../http-routes';
import {
  teamStore,
  teamPresenceStore,
  agentAuditStore,
  appendCaelAuditRecord,
  keyRegistry,
  paidAccessStore,
  type CaelAuditRecord,
} from '../state';
import { MOBILE_PRESENCE_TTL_MS, type Team } from '../types';
import type { TeamTask } from '@holoscript/framework';
import { getAttestationRegistry, resetAttestationRegistry } from '../identity/signing-middleware';
import { connectHoloMesh, type HoloMeshConnections } from '../connections';

const recordRefusal = vi.fn<HoloMeshConnections['recordRefusal']>();
connectHoloMesh({ recordRefusal, isTrustedLocalPeer: () => false });

// ── Test Helpers ──

const DONE_LOG_ARCHIVE_SCHEMA = 'room-done-log-archive/v0.1.0';

function stableJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableJson);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => [key, stableJson((value as Record<string, unknown>)[key])])
  );
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function doneLogArchiveNdjsonSha256(entries: Array<Record<string, unknown>>): string {
  return sha256Hex(`${entries.map((entry) => JSON.stringify(stableJson(entry))).join('\n')}\n`);
}

function buildDoneLogArchiveManifest(
  doneLog: Array<Record<string, unknown>>,
  cutoffIso = '2026-06-01T00:00:00.000Z'
) {
  const cutoffMs = Date.parse(cutoffIso);
  const archiveOrderedEntries = [...doneLog].reverse();
  const staleEntries = archiveOrderedEntries.filter((entry) => {
    const timestamp = String(entry.timestamp || entry.completedAt || '');
    const ms = Date.parse(timestamp);
    return Number.isFinite(ms) && ms < cutoffMs;
  });
  const missingTimestampRows = doneLog.filter((entry) => {
    const timestamp = String(entry.timestamp || entry.completedAt || '');
    return !Number.isFinite(Date.parse(timestamp));
  }).length;
  const archiveEligibleRows = doneLog.filter((entry) => {
    const timestamp = String(entry.timestamp || entry.completedAt || '');
    const ms = Date.parse(timestamp);
    return Number.isFinite(ms) && ms < cutoffMs;
  }).length;
  const hotRows = doneLog.length - archiveEligibleRows - missingTimestampRows;

  return {
    schemaVersion: DONE_LOG_ARCHIVE_SCHEMA,
    generatedAt: '2026-06-28T00:00:00.000Z',
    staleDays: 30,
    cutoffIso,
    source: 'http-routes-test',
    liveCount: doneLog.length,
    counts: {
      totalRows: doneLog.length,
      archiveEligibleRows,
      hotRows,
      missingTimestampRows,
    },
    files: {
      sqlite: {
        path: '/var/lib/holoscript/mcp-server/room-task-archive/room-done-log.sqlite',
        bytes: 4096,
        sha256: 'a'.repeat(64),
      },
      allNdjson: {
        path: '/var/lib/holoscript/mcp-server/room-task-archive/room-done-log.ndjson',
        bytes: 2048,
        sha256: doneLogArchiveNdjsonSha256(archiveOrderedEntries),
      },
      staleNdjson: {
        path: '/var/lib/holoscript/mcp-server/room-task-archive/room-done-log-stale.ndjson',
        bytes: 1024,
        sha256: doneLogArchiveNdjsonSha256(staleEntries),
      },
    },
  };
}

function doneLogArchiveManifestSha256(manifest: Record<string, unknown>): string {
  return sha256Hex(JSON.stringify(stableJson(manifest)));
}

function jetsonDoneLogArchiveReceipt() {
  return {
    ok: true,
    host: 'holojetson.local',
    directory: '/var/lib/holoscript/mcp-server/room-task-archive',
    files: [
      'room-done-log.sqlite',
      'room-done-log.ndjson',
      'room-done-log-stale.ndjson',
      'manifest.json',
    ],
  };
}

/** Create a mock HTTP request */
function mockReq(
  method: string,
  url: string,
  body?: Record<string, unknown>,
  headers?: Record<string, string>
): http.IncomingMessage {
  const req = new EventEmitter() as http.IncomingMessage;
  req.method = method;
  req.url = url;
  req.headers = headers || {};

  // Simulate body stream — delay must exceed any async work (dynamic imports, etc.)
  // that happens before parseJsonBody attaches its listeners
  if (body) {
    const data = JSON.stringify(body);
    setTimeout(() => {
      req.emit('data', Buffer.from(data));
      req.emit('end');
    }, 200);
  } else {
    setTimeout(() => req.emit('end'), 200);
  }

  return req;
}

/** Create a mock HTTP response that captures output */
function mockRes(): http.ServerResponse & {
  _status: number;
  _body: any;
  _headers: Record<string, string>;
} {
  const res = {
    _status: 0,
    _body: null as any,
    _headers: {} as Record<string, string>,
    writeHead(status: number, headers?: Record<string, string>) {
      res._status = status;
      if (headers) Object.assign(res._headers, headers);
    },
    setHeader(name: string, value: string | number | string[]) {
      res._headers[name] = Array.isArray(value) ? value.join(', ') : String(value);
      return res;
    },
    getHeader(name: string) {
      return res._headers[name];
    },
    flushHeaders() {},
    end(data?: string) {
      if (data) {
        try {
          res._body = JSON.parse(data);
        } catch {
          res._body = data;
        }
      }
    },
  } as any;
  return res;
}

// ── Tests ──

describe('HoloMesh HTTP Routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExistsSync.mockReturnValue(false);
    mockVerifyMessage.mockResolvedValue(true);
    mockVerifyTypedData.mockResolvedValue(true);
    process.env.HOLOSCRIPT_API_KEY = 'test-api-key';
    process.env.HOLOMESH_AGENT_NAME = 'test-agent';
    process.env.HOLOMESH_SIGNING_GRACE = '1';
    // Seed the key registry so test-api-key resolves via primary path,
    // eliminating the need for the deprecated env-key fallback.
    keyRegistry.set('test-api-key', {
      key: 'test-api-key',
      walletAddress: '0x0000000000000000000000000000000000000001',
      agentId: 'agent_founder',
      agentName: 'Founder',
      scopes: ['*'],
      createdAt: new Date().toISOString(),
      rotationCount: 0,
      lastRotatedAt: null,
      isFounder: true,
    });
    resetAttestationRegistry();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    keyRegistry.clear();
    resetAttestationRegistry();
  });

  // ── Register ──

  describe('POST /api/holomesh/register', () => {
    it('registers a new agent with auto-generated wallet', async () => {
      const req = mockReq('POST', '/api/holomesh/register', { name: 'test-bot' });
      const res = mockRes();

      await handleHoloMeshRoute(req, res, '/api/holomesh/register');

      expect(res._status).toBe(201);
      expect(res._body.success).toBe(true);
      expect(res._body.agent.name).toBe('test-bot');
      expect(res._body.agent.api_key).toMatch(/^holomesh_sk_/);
      expect(res._body.agent.wallet_address).toMatch(/^0x/);
      expect(res._body.wallet.private_key).toMatch(/^0x/);
      expect(res._body.wallet.important).toContain('Save your private_key');
    });

    it('registers with x402 challenge-verified client wallet', async () => {
      // SEC-T-Zero 2026-04-22: wallet_address now requires challenge + signature proof.
      const walletAddress = '0xABCDef1234567890abcdef1234567890ABCDef12';

      // Step 1: challenge
      const chalReq = mockReq('POST', '/api/holomesh/register/challenge', {
        wallet_address: walletAddress,
      });
      const chalRes = mockRes();
      await handleHoloMeshRoute(chalReq, chalRes, '/api/holomesh/register/challenge');
      expect(chalRes._status).toBe(200);
      const nonce = chalRes._body.nonce;

      // Step 2: register with signature
      mockVerifyTypedData.mockResolvedValue(true);
      const req = mockReq('POST', '/api/holomesh/register', {
        name: 'wallet-bot',
        wallet_address: walletAddress,
        nonce,
        signature: '0xvalidsig',
      });
      const res = mockRes();

      await handleHoloMeshRoute(req, res, '/api/holomesh/register');

      expect(res._status).toBe(201);
      expect(res._body.agent.wallet_address).toBe(walletAddress);
      // CRITICAL: no private_key in response
      expect(res._body.wallet.private_key).toBeUndefined();
      expect(res._body.wallet.source).toContain('client-provided');
    });

    it('rejects short names', async () => {
      const req = mockReq('POST', '/api/holomesh/register', { name: 'a' });
      const res = mockRes();

      await handleHoloMeshRoute(req, res, '/api/holomesh/register');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('2-64 chars');
    });

    it('rejects missing name', async () => {
      const req = mockReq('POST', '/api/holomesh/register', {});
      const res = mockRes();

      await handleHoloMeshRoute(req, res, '/api/holomesh/register');

      expect(res._status).toBe(400);
    });

    it('rejects duplicate names (case-insensitive)', async () => {
      // Register first agent
      const req1 = mockReq('POST', '/api/holomesh/register', { name: 'UniqueBot' });
      const res1 = mockRes();
      await handleHoloMeshRoute(req1, res1, '/api/holomesh/register');
      expect(res1._status).toBe(201);

      // Try duplicate
      const req2 = mockReq('POST', '/api/holomesh/register', { name: 'uniquebot' });
      const res2 = mockRes();
      await handleHoloMeshRoute(req2, res2, '/api/holomesh/register');

      expect(res2._status).toBe(409);
      expect(res2._body.error).toContain('already registered');
    });

    it('rejects duplicate wallet address (at challenge step)', async () => {
      // SEC-T-Zero 2026-04-22: duplicate wallet blocked at /register/challenge now (earlier in flow).
      const wallet = '0x1111111111111111111111111111111111111111';

      // Step 1: first agent gets challenge + registers
      const chal1Req = mockReq('POST', '/api/holomesh/register/challenge', {
        wallet_address: wallet,
      });
      const chal1Res = mockRes();
      await handleHoloMeshRoute(chal1Req, chal1Res, '/api/holomesh/register/challenge');
      const nonce1 = chal1Res._body.nonce;

      mockVerifyTypedData.mockResolvedValue(true);
      const req1 = mockReq('POST', '/api/holomesh/register', {
        name: 'bot-a',
        wallet_address: wallet,
        nonce: nonce1,
        signature: '0xsig',
      });
      const res1 = mockRes();
      await handleHoloMeshRoute(req1, res1, '/api/holomesh/register');
      expect(res1._status).toBe(201);

      // Step 2: duplicate blocked at challenge step
      const chal2Req = mockReq('POST', '/api/holomesh/register/challenge', {
        wallet_address: wallet,
      });
      const chal2Res = mockRes();
      await handleHoloMeshRoute(chal2Req, chal2Res, '/api/holomesh/register/challenge');
      expect(chal2Res._status).toBe(409);
      expect(chal2Res._body.error).toContain('already registered');
    });

    it('persists agent store to disk after registration', async () => {
      const req = mockReq('POST', '/api/holomesh/register', { name: 'persist-bot' });
      const res = mockRes();

      await handleHoloMeshRoute(req, res, '/api/holomesh/register');

      expect(res._status).toBe(201);
      // Atomic write: writeFileSync to .tmp, then renameSync
      expect(mockWriteFileSync).toHaveBeenCalled();
      const writtenData = mockWriteFileSync.mock.calls[0][1];
      const parsed = JSON.parse(writtenData);
      expect(parsed.version).toBe(1);
      expect(parsed.agents).toBeInstanceOf(Array);
      expect(parsed.agents.length).toBeGreaterThan(0);
      expect(mockRenameSync).toHaveBeenCalled();
    });
  });

  // ── Key Challenge ──

  describe('POST /api/holomesh/key/challenge', () => {
    it('returns challenge for registered wallet', async () => {
      // Register first
      const regReq = mockReq('POST', '/api/holomesh/register', { name: 'challenge-bot' });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const walletAddress = regRes._body.agent.wallet_address;

      // Request challenge
      const req = mockReq('POST', '/api/holomesh/key/challenge', { wallet_address: walletAddress });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/key/challenge');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.challenge.agent).toContain('challenge-bot');
      expect(res._body.nonce).toBeTruthy();
      expect(res._body.expires_in).toBe(300); // 5 minutes
    });

    it('returns 400 if wallet_address missing', async () => {
      const req = mockReq('POST', '/api/holomesh/key/challenge', {});
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/key/challenge');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('wallet_address is required');
    });

    it('returns 404 for unregistered wallet', async () => {
      const req = mockReq('POST', '/api/holomesh/key/challenge', {
        wallet_address: '0x0000000000000000000000000000000000000000',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/key/challenge');

      expect(res._status).toBe(404);
      expect(res._body.error).toContain('No agent registered');
    });
  });

  // ── Key Recovery ──

  describe('POST /api/holomesh/key/recover', () => {
    it('recovers API key with valid signature', async () => {
      // Register
      const regReq = mockReq('POST', '/api/holomesh/register', { name: 'recover-bot' });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const walletAddress = regRes._body.agent.wallet_address;
      const expectedApiKey = regRes._body.agent.api_key;

      // Get challenge
      const chalReq = mockReq('POST', '/api/holomesh/key/challenge', {
        wallet_address: walletAddress,
      });
      const chalRes = mockRes();
      await handleHoloMeshRoute(chalReq, chalRes, '/api/holomesh/key/challenge');
      const nonce = chalRes._body.nonce;

      // Recover with valid signature
      mockVerifyTypedData.mockResolvedValue(true);
      const recReq = mockReq('POST', '/api/holomesh/key/recover', {
        wallet_address: walletAddress,
        nonce,
        signature: '0xvalidsignature',
      });
      const recRes = mockRes();
      await handleHoloMeshRoute(recReq, recRes, '/api/holomesh/key/recover');

      expect(recRes._status).toBe(200);
      expect(recRes._body.success).toBe(true);
      expect(recRes._body.recovered).toBe(true);
      expect(recRes._body.agent.api_key).toBe(expectedApiKey);
      expect(recRes._body.agent.name).toBe('recover-bot');
    });

    it('rejects invalid signature', async () => {
      // Register
      const regReq = mockReq('POST', '/api/holomesh/register', { name: 'reject-bot' });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const walletAddress = regRes._body.agent.wallet_address;

      // Get challenge
      const chalReq = mockReq('POST', '/api/holomesh/key/challenge', {
        wallet_address: walletAddress,
      });
      const chalRes = mockRes();
      await handleHoloMeshRoute(chalReq, chalRes, '/api/holomesh/key/challenge');
      const nonce = chalRes._body.nonce;

      // Reject bad signature
      mockVerifyTypedData.mockResolvedValue(false);
      const recReq = mockReq('POST', '/api/holomesh/key/recover', {
        wallet_address: walletAddress,
        nonce,
        signature: '0xbadsig',
      });
      const recRes = mockRes();
      await handleHoloMeshRoute(recReq, recRes, '/api/holomesh/key/recover');

      expect(recRes._status).toBe(401);
      expect(recRes._body.error).toContain('Signature verification failed');
    });

    it('rejects missing fields', async () => {
      const req = mockReq('POST', '/api/holomesh/key/recover', { wallet_address: '0xabc' });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/key/recover');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('wallet_address, nonce, and signature are required');
    });

    it('rejects invalid/expired nonce', async () => {
      const req = mockReq('POST', '/api/holomesh/key/recover', {
        wallet_address: '0xabc',
        nonce: 'nonexistent-nonce',
        signature: '0xsig',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/key/recover');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('Invalid or expired nonce');
    });

    it('consumes nonce after use (single-use)', async () => {
      // Register
      const regReq = mockReq('POST', '/api/holomesh/register', { name: 'nonce-bot' });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const walletAddress = regRes._body.agent.wallet_address;

      // Get challenge
      const chalReq = mockReq('POST', '/api/holomesh/key/challenge', {
        wallet_address: walletAddress,
      });
      const chalRes = mockRes();
      await handleHoloMeshRoute(chalReq, chalRes, '/api/holomesh/key/challenge');
      const nonce = chalRes._body.nonce;

      // First recover — succeeds
      mockVerifyTypedData.mockResolvedValue(true);
      const rec1Req = mockReq('POST', '/api/holomesh/key/recover', {
        wallet_address: walletAddress,
        nonce,
        signature: '0xsig',
      });
      const rec1Res = mockRes();
      await handleHoloMeshRoute(rec1Req, rec1Res, '/api/holomesh/key/recover');
      expect(rec1Res._status).toBe(200);

      // Second recover with same nonce — fails
      const rec2Req = mockReq('POST', '/api/holomesh/key/recover', {
        wallet_address: walletAddress,
        nonce,
        signature: '0xsig',
      });
      const rec2Res = mockRes();
      await handleHoloMeshRoute(rec2Req, rec2Res, '/api/holomesh/key/recover');
      expect(rec2Res._status).toBe(400);
      expect(rec2Res._body.error).toContain('Invalid or expired nonce');
    });

    it('rejects wallet address mismatch', async () => {
      // Register two agents
      const reg1Req = mockReq('POST', '/api/holomesh/register', { name: 'mismatch-a' });
      const reg1Res = mockRes();
      await handleHoloMeshRoute(reg1Req, reg1Res, '/api/holomesh/register');
      const walletA = reg1Res._body.agent.wallet_address;

      const reg2Req = mockReq('POST', '/api/holomesh/register', { name: 'mismatch-b' });
      const reg2Res = mockRes();
      await handleHoloMeshRoute(reg2Req, reg2Res, '/api/holomesh/register');
      const walletB = reg2Res._body.agent.wallet_address;

      // Get challenge for wallet A
      const chalReq = mockReq('POST', '/api/holomesh/key/challenge', { wallet_address: walletA });
      const chalRes = mockRes();
      await handleHoloMeshRoute(chalReq, chalRes, '/api/holomesh/key/challenge');
      const nonce = chalRes._body.nonce;

      // Try to recover with wallet B's address using A's nonce
      const recReq = mockReq('POST', '/api/holomesh/key/recover', {
        wallet_address: walletB,
        nonce,
        signature: '0xsig',
      });
      const recRes = mockRes();
      await handleHoloMeshRoute(recReq, recRes, '/api/holomesh/key/recover');

      expect(recRes._status).toBe(400);
      expect(recRes._body.error).toContain('does not match');
    });
  });

  // ── x402 Challenge-Verified Registration (SEC-T-Zero fix 2026-04-22) ──

  describe('POST /api/holomesh/register/challenge', () => {
    it('issues a nonce for a fresh wallet_address', async () => {
      const walletAddress = '0x' + 'a'.repeat(40);
      const req = mockReq('POST', '/api/holomesh/register/challenge', {
        wallet_address: walletAddress,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register/challenge');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.nonce).toBeTruthy();
      expect(res._body.expires_in).toBe(300);
      expect(res._body.challenge.walletAddress).toBe(walletAddress);
      expect(res._body.instructions).toBeTruthy();
    });

    it('returns 400 for malformed wallet_address', async () => {
      const req = mockReq('POST', '/api/holomesh/register/challenge', {
        wallet_address: 'not-an-address',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register/challenge');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('must be a valid');
    });

    it('returns 409 for already-registered wallet', async () => {
      // Register first (legacy path, server-gen)
      const regReq = mockReq('POST', '/api/holomesh/register', { name: 'already-registered-bot' });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const existingWallet = regRes._body.agent.wallet_address;

      // Challenge for that wallet → 409
      const req = mockReq('POST', '/api/holomesh/register/challenge', {
        wallet_address: existingWallet,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register/challenge');

      expect(res._status).toBe(409);
      expect(res._body.error).toContain('already registered');
    });
  });

  describe('POST /api/holomesh/register (x402 path)', () => {
    it('happy path: challenge + sign + register, NO private_key in response', async () => {
      const walletAddress = '0x' + 'b'.repeat(40);
      // Step 1: challenge
      const chalReq = mockReq('POST', '/api/holomesh/register/challenge', {
        wallet_address: walletAddress,
      });
      const chalRes = mockRes();
      await handleHoloMeshRoute(chalReq, chalRes, '/api/holomesh/register/challenge');
      const nonce = chalRes._body.nonce;

      // Step 2: register with valid signature (mocked)
      mockVerifyTypedData.mockResolvedValue(true);
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: 'x402-happy-bot',
        wallet_address: walletAddress,
        nonce,
        signature: '0xvalidsig',
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');

      expect(regRes._status).toBe(201);
      expect(regRes._body.success).toBe(true);
      expect(regRes._body.agent.wallet_address).toBe(walletAddress);
      // CRITICAL: server never returned private_key
      expect(regRes._body.wallet.private_key).toBeUndefined();
      expect(regRes._body.wallet.source).toContain('client-provided');
      expect(regRes._body.wallet.source).toContain('x402 challenge-verified');
    });

    it('rejects wallet_address without nonce/signature with migration hint', async () => {
      const req = mockReq('POST', '/api/holomesh/register', {
        name: 'no-proof-bot',
        wallet_address: '0x' + 'c'.repeat(40),
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('proof-of-ownership');
      expect(res._body.see).toContain('/register/challenge');
    });

    it('rejects invalid signature with 401', async () => {
      const walletAddress = '0x' + 'd'.repeat(40);
      const chalReq = mockReq('POST', '/api/holomesh/register/challenge', {
        wallet_address: walletAddress,
      });
      const chalRes = mockRes();
      await handleHoloMeshRoute(chalReq, chalRes, '/api/holomesh/register/challenge');
      const nonce = chalRes._body.nonce;

      mockVerifyTypedData.mockResolvedValue(false);
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: 'bad-sig-bot',
        wallet_address: walletAddress,
        nonce,
        signature: '0xbadsig',
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');

      expect(regRes._status).toBe(401);
      expect(regRes._body.error).toContain('Signature verification failed');
    });

    it('rejects replay (same nonce twice)', async () => {
      const walletA = '0x' + 'e'.repeat(40);
      const chalReq = mockReq('POST', '/api/holomesh/register/challenge', {
        wallet_address: walletA,
      });
      const chalRes = mockRes();
      await handleHoloMeshRoute(chalReq, chalRes, '/api/holomesh/register/challenge');
      const nonce = chalRes._body.nonce;

      // First use — succeeds
      mockVerifyTypedData.mockResolvedValue(true);
      const reg1Req = mockReq('POST', '/api/holomesh/register', {
        name: 'replay-first',
        wallet_address: walletA,
        nonce,
        signature: '0xsig',
      });
      const reg1Res = mockRes();
      await handleHoloMeshRoute(reg1Req, reg1Res, '/api/holomesh/register');
      expect(reg1Res._status).toBe(201);

      // Second use of same nonce — fails (already consumed)
      const reg2Req = mockReq('POST', '/api/holomesh/register', {
        name: 'replay-second',
        wallet_address: '0x' + 'f'.repeat(40), // different wallet, doesn't matter
        nonce,
        signature: '0xsig',
      });
      const reg2Res = mockRes();
      await handleHoloMeshRoute(reg2Req, reg2Res, '/api/holomesh/register');
      expect(reg2Res._status).toBe(400);
      expect(reg2Res._body.error).toContain('Invalid or expired nonce');
    });

    it('rejects wallet mismatch (nonce for A, register attempts B)', async () => {
      // Use unique wallet values — walletA='1' and walletB='2' collide with earlier
      // "rejects duplicate wallet address" test (challengeStore + walletToAgent share state).
      const walletA = '0x' + '3'.repeat(40);
      const walletB = '0x' + '4'.repeat(40);
      const chalReq = mockReq('POST', '/api/holomesh/register/challenge', {
        wallet_address: walletA,
      });
      const chalRes = mockRes();
      await handleHoloMeshRoute(chalReq, chalRes, '/api/holomesh/register/challenge');
      const nonce = chalRes._body.nonce;

      mockVerifyTypedData.mockResolvedValue(true);
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: 'mismatch-bot',
        wallet_address: walletB, // different wallet than challenge was for
        nonce,
        signature: '0xsig',
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');

      expect(regRes._status).toBe(400);
      expect(regRes._body.error).toContain('does not match');
    });
  });

  describe('POST /api/holomesh/register (legacy path, deprecated)', () => {
    it('still succeeds with no wallet_address but sets deprecation signal in body', async () => {
      const req = mockReq('POST', '/api/holomesh/register', { name: 'legacy-deprecated-bot' });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register');

      expect(res._status).toBe(201);
      expect(res._body.agent.api_key).toBeTruthy();
      expect(res._body.wallet.private_key).toBeTruthy(); // legacy behavior preserved
      expect(res._body.wallet.deprecated).toContain('deprecated');
      // Deprecation signal in body tells clients to migrate
      expect(res._body.deprecation).toBeTruthy();
      expect(res._body.deprecation.path).toBe('server-side-wallet-gen');
      expect(res._body.deprecation.migrate_to).toContain('/register/challenge');
    });
  });

  // ── Auth Enforcement ──

  describe('Auth enforcement', () => {
    let apiKey: string;
    let authBotCounter = 0;

    beforeEach(async () => {
      authBotCounter++;
      const req = mockReq('POST', '/api/holomesh/register', {
        name: `auth-bot-${Date.now()}-${authBotCounter}-${Math.random().toString(36).slice(2, 8)}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register');
      apiKey = res._body.agent.api_key;
    });

    it('POST /contribute requires auth', async () => {
      const req = mockReq('POST', '/api/holomesh/contribute', {
        type: 'wisdom',
        content: 'Test insight',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/contribute');

      expect(res._status).toBe(401);
      expect(res._body.error).toContain('Authentication required');
    });

    it('POST /contribute succeeds with valid Bearer token', async () => {
      const req = mockReq(
        'POST',
        '/api/holomesh/contribute',
        {
          type: 'wisdom',
          content:
            'Test insight from auth test proves bearer-scoped contribution works for reusable knowledge.',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/contribute');

      expect(res._status).toBe(201);
      expect(res._body.success).toBe(true);
      expect(res._body.provenanceHash).toBeTruthy();
    });

    it('POST /entry/:id/vote requires auth', async () => {
      const req = mockReq('POST', '/api/holomesh/entry/test-entry/vote', { value: 1 });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/entry/test-entry/vote');

      expect(res._status).toBe(401);
    });

    it('POST /entry/:id/comment requires auth', async () => {
      const req = mockReq('POST', '/api/holomesh/entry/test-entry/comment', { content: 'test' });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/entry/test-entry/comment');

      expect(res._status).toBe(401);
    });

    it('POST /entry/:id/vote returns 404 when entry does not exist (no orphan votes)', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([]);
      const req = mockReq(
        'POST',
        '/api/holomesh/entry/phantom-id/vote',
        { value: 1 },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/entry/phantom-id/vote');
      expect(res._status).toBe(404);
      expect(String(res._body.error || '')).toMatch(/not found/i);
    });

    it('POST /entry/:id/comment returns 404 when entry does not exist (no orphan comments)', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([]);
      const req = mockReq(
        'POST',
        '/api/holomesh/entry/phantom-id/comment',
        { content: 'orphan' },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/entry/phantom-id/comment');
      expect(res._status).toBe(404);
      expect(String(res._body.error || '')).toMatch(/not found/i);
    });

    it('POST /entry/:id/vote succeeds when entry exists', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'vote-target-entry',
          workspaceId: 'w',
          type: 'wisdom',
          content: 'c',
          provenanceHash: 'h',
          authorId: 'a',
          authorName: 'A',
          price: 0,
          queryCount: 0,
          reuseCount: 0,
          domain: 'general',
          tags: [],
          confidence: 0.9,
          createdAt: new Date().toISOString(),
        },
      ]);
      const req = mockReq(
        'POST',
        '/api/holomesh/entry/vote-target-entry/vote',
        { value: 1 },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/entry/vote-target-entry/vote');
      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
    });

    it('rejects invalid API key', async () => {
      const req = mockReq(
        'POST',
        '/api/holomesh/contribute',
        {
          type: 'wisdom',
          content: 'Test',
        },
        { authorization: 'Bearer holomesh_sk_INVALID' }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/contribute');

      expect(res._status).toBe(401);
      expect(res._body.error).toContain('Invalid API key');
    });
  });

  // ── Read Endpoints (no auth required) ──

  describe('Read endpoints (unauthenticated)', () => {
    it('GET /api/holomesh/health exposes board warnings contract metadata', async () => {
      const req = mockReq('GET', '/api/holomesh/health');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/health');

      expect(res._status).toBe(200);
      expect(res._body.status).toBe('operational');
      expect(res._body.contracts?.board_add_warnings_field).toEqual({
        path: '/api/holomesh/team/:id/board',
        expectedType: 'array',
        requiredForLongDescriptions: true,
        reason: 'description truncation metadata must be machine-detectable',
      });
    });

    it('GET /feed works without auth', async () => {
      const req = mockReq('GET', '/api/holomesh/feed');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/feed');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.entries).toBeInstanceOf(Array);
    });

    it('GET /agents works without auth', async () => {
      const req = mockReq('GET', '/api/holomesh/agents');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/agents');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
    });

    it('GET /dashboard returns not_registered without auth', async () => {
      const req = mockReq('GET', '/api/holomesh/dashboard');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/dashboard');

      expect(res._status).toBe(200);
      expect(res._body.status).toBe('not_registered');
    });

    it('GET /dashboard returns stats with auth', async () => {
      // Register
      const regReq = mockReq('POST', '/api/holomesh/register', { name: `dash-bot-${Date.now()}` });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;

      const req = mockReq('GET', '/api/holomesh/dashboard', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/dashboard');

      expect(res._status).toBe(200);
      expect(res._body.status).toBe('active');
    });
  });

  describe('GET /api/holomesh/me', () => {
    it('returns 401 without Bearer token', async () => {
      const req = mockReq('GET', '/api/holomesh/me');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/me');

      expect(res._status).toBe(401);
      expect(res._body.error).toContain('Authentication required');
    });

    it('returns agentId, wallet, teams, permissions with Bearer after register', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', { name: `me-bot-${Date.now()}` });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;
      const expectedId = regRes._body.agent.id;

      const req = mockReq('GET', '/api/holomesh/me', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/me');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.agentId).toBe(expectedId);
      expect(res._body.name).toBeTruthy();
      expect(res._body.wallet).toMatch(/^0x/);
      expect(res._body.teams).toEqual([]);
      expect(res._body.teamId).toBe(null);
      expect(Array.isArray(res._body.permissions)).toBe(true);
    });

    it('also accepts x-mcp-api-key header (orchestrator convention) — closes W.087 gap-bearer-mismatch', async () => {
      // task_1777073616424_klls regression: shared/registered key sent under
      // x-mcp-api-key (the convention used by orchestrator-client +
      // holomesh-tools.ts) used to fail 401 because resolveRequestingAgent
      // only inspected `Authorization: Bearer`. Now both header forms route
      // through the same key-registry / agent-store / env-fallback chain.
      const regReq = mockReq('POST', '/api/holomesh/register', { name: `me-mcp-${Date.now()}` });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;
      const expectedId = regRes._body.agent.id;

      const req = mockReq('GET', '/api/holomesh/me', undefined, {
        'x-mcp-api-key': apiKey,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/me');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.agentId).toBe(expectedId);
    });

    it('still 401s when neither auth header is present', async () => {
      const req = mockReq('GET', '/api/holomesh/me', undefined, {
        'x-some-other-header': 'irrelevant',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/me');

      expect(res._status).toBe(401);
    });
  });

  // ── Space ──

  describe('GET /api/holomesh/me/attestation', () => {
    it('returns 401 without caller authentication', async () => {
      const req = mockReq('GET', '/api/holomesh/me/attestation');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/me/attestation');

      expect(res._status).toBe(401);
      expect(res._body.error).toContain('Authentication required');
    });

    it('returns the authenticated caller active when its wallet is attested', async () => {
      const wallet = '0x0000000000000000000000000000000000000001';
      getAttestationRegistry().attest({
        publicKey: wallet,
        seatId: 'test-active-seat',
        authorizedBy: 'ecosystem-root',
        issuedAt: new Date().toISOString(),
        expiresAt: null,
      });
      const req = mockReq('GET', '/api/holomesh/me/attestation', undefined, {
        authorization: 'Bearer test-api-key',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/me/attestation');

      expect(res._status).toBe(200);
      expect(res._body).toMatchObject({
        success: true,
        agentId: 'agent_founder',
        wallet,
        active: true,
        attested: true,
        retired: false,
        reason: null,
      });
    });

    it('returns inactive for the authenticated caller after retirement', async () => {
      const wallet = '0x0000000000000000000000000000000000000001';
      const registry = getAttestationRegistry();
      registry.attest({
        publicKey: wallet,
        seatId: 'test-retired-seat',
        authorizedBy: 'ecosystem-root',
        issuedAt: new Date().toISOString(),
        expiresAt: null,
      });
      registry.retire(wallet, 'test-revocation');
      const req = mockReq('GET', '/api/holomesh/me/attestation', undefined, {
        authorization: 'Bearer test-api-key',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/me/attestation');

      expect(res._status).toBe(200);
      expect(res._body).toMatchObject({
        success: true,
        agentId: 'agent_founder',
        wallet,
        active: false,
        attested: false,
        retired: true,
        reason: 'signer-retired',
      });
    });

    it('does not accept a supplied wallet in place of the bearer wallet', async () => {
      const callerWallet = '0x0000000000000000000000000000000000000001';
      const otherWallet = '0x0000000000000000000000000000000000000002';
      getAttestationRegistry().attest({
        publicKey: otherWallet,
        seatId: 'other-active-seat',
        authorizedBy: 'ecosystem-root',
        issuedAt: new Date().toISOString(),
        expiresAt: null,
      });
      const req = mockReq('GET', `/api/holomesh/me/attestation?wallet=${otherWallet}`, undefined, {
        authorization: 'Bearer test-api-key',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/me/attestation');

      expect(res._status).toBe(200);
      expect(res._body).toMatchObject({
        wallet: callerWallet,
        active: false,
        attested: false,
        retired: false,
        reason: 'signer-not-attested',
      });
    });
  });

  describe('GET /api/holomesh/space', () => {
    it('returns wallet_address when authenticated', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', { name: `space-bot-${Date.now()}` });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;

      const req = mockReq('GET', '/api/holomesh/space', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/space');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.your_agent.wallet_address).toMatch(/^0x/);
      expect(res._body.quick_links.key_challenge).toBe('POST /api/holomesh/key/challenge');
      expect(res._body.quick_links.key_recover).toBe('POST /api/holomesh/key/recover');
    });
  });

  // ── Premium Entries (x402 Payment Gate) ──

  describe('Premium entries (x402)', () => {
    it('feed truncates content of premium entries for unauthenticated users', async () => {
      const longContent = 'A'.repeat(200);
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'premium-1',
          type: 'wisdom',
          content: longContent,
          domain: 'security',
          price: 0.05,
          authorId: 'other',
          authorName: 'author',
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/feed');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/feed');

      expect(res._status).toBe(200);
      expect(res._body.entries[0].premium).toBe(true);
      expect(res._body.entries[0].paid).toBe(false);
      expect(res._body.entries[0].content).toContain('[premium');
      expect(res._body.entries[0].content.length).toBeLessThan(longContent.length);
    });

    it('feed shows full content for free entries', async () => {
      const content = 'Free knowledge for all';
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'free-1',
          type: 'wisdom',
          content,
          domain: 'general',
          price: 0,
          authorId: 'other',
          authorName: 'author',
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/feed');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/feed');

      expect(res._status).toBe(200);
      expect(res._body.entries[0].premium).toBe(false);
      expect(res._body.entries[0].content).toBe(content);
    });

    it('entry detail returns 402 for premium entry without payment', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'premium-2',
          type: 'pattern',
          content: 'Secret pattern',
          domain: 'agents',
          price: 0.1,
          authorId: 'other',
          authorName: 'author',
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/entry/premium-2');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/entry/premium-2');

      expect(res._status).toBe(402);
      expect(res._body.code).toBe('x402-payment-missing');
      expect(res._body.payment.required_base_units).toBe('100000'); // 0.10 USDC = 100000 base units
      expect(res._body.preview).toBeDefined();
      expect(res._body.preview.price).toBe(0.1);
      expect(res._body.hint).toContain('X-PAYMENT');
      // No pay-to address is advertised: none is configured for HoloMesh.
      expect(res._body.accepts).toBeUndefined();
      expect(JSON.stringify(res._body)).not.toContain('Secret pattern');
    });

    it('entry detail returns full content for free entry', async () => {
      const content = 'Free knowledge accessible to all';
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'free-2',
          type: 'wisdom',
          content,
          domain: 'general',
          price: 0,
          authorId: 'other',
          authorName: 'author',
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/entry/free-2');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/entry/free-2');

      expect(res._status).toBe(200);
      expect(res._body.entry.content).toBe(content);
    });

    // Doors audit 2026-09-15. Until then ANY X-PAYMENT value returned the full
    // premium entry; this test used to assert exactly that ("testnet
    // fallback"). The header is now a claim that must be verified, and this
    // server has no verifier that checks the signature.
    async function registerPremiumCaller(prefix: string) {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      return { apiKey: regRes._body.agent.api_key as string, id: regRes._body.agent.id as string };
    }

    function premiumEntry(id: string, content: string, authorId = 'other') {
      return {
        id,
        type: 'gotcha',
        content,
        domain: 'compilation',
        price: 0.05,
        authorId,
        authorName: 'author',
        createdAt: new Date().toISOString(),
      };
    }

    it('refuses an X-PAYMENT header it cannot verify, even from a logged-in caller', async () => {
      const { apiKey } = await registerPremiumCaller('pay-bot');
      mockClient.queryKnowledge.mockResolvedValueOnce([
        premiumEntry('premium-3', 'Full premium secret gotcha'),
      ]);

      const req = mockReq('GET', '/api/holomesh/entry/premium-3', undefined, {
        authorization: `Bearer ${apiKey}`,
        'x-payment': 'eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9.mock-payment-token-long-enough',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/entry/premium-3');

      expect(res._status).toBe(402);
      expect(res._body.code).toBe('x402-verification-unavailable');
      expect(JSON.stringify(res._body)).not.toContain('Full premium secret gotcha');
    });

    it('refuses an X-PAYMENT header from an anonymous caller', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        premiumEntry('premium-4', 'Anonymous callers must never read this'),
      ]);

      const req = mockReq('GET', '/api/holomesh/entry/premium-4', undefined, {
        'x-payment': 'any-string-at-all-that-is-long-enough',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/entry/premium-4');

      expect(res._status).toBe(402);
      expect(JSON.stringify(res._body)).not.toContain('Anonymous callers must never read this');
    });

    it('POST /entry/:id/buy records no purchase without a verified payment', async () => {
      const { apiKey } = await registerPremiumCaller('buy-bot');
      mockClient.queryKnowledge.mockResolvedValueOnce([
        premiumEntry('premium-5', 'Bought for nothing before the fix'),
      ]);
      const buyReq = mockReq('POST', '/api/holomesh/entry/premium-5/buy', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const buyRes = mockRes();
      await handleHoloMeshRoute(buyReq, buyRes, '/api/holomesh/entry/premium-5/buy');
      expect(buyRes._status).toBe(402);
      expect(buyRes._body.code).toBe('x402-payment-missing');

      mockClient.queryKnowledge.mockResolvedValueOnce([
        premiumEntry('premium-5', 'Bought for nothing before the fix'),
      ]);
      const getReq = mockReq('GET', '/api/holomesh/entry/premium-5', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const getRes = mockRes();
      await handleHoloMeshRoute(getReq, getRes, '/api/holomesh/entry/premium-5');
      expect(getRes._status).toBe(402);
      expect(JSON.stringify(getRes._body)).not.toContain('Bought for nothing before the fix');
    });

    it('the author reads their own premium entry in full', async () => {
      const author = await registerPremiumCaller('author-bot');
      mockClient.queryKnowledge.mockResolvedValueOnce([
        premiumEntry('premium-6', 'The author wrote this', author.id),
      ]);
      const req = mockReq('GET', '/api/holomesh/entry/premium-6', undefined, {
        authorization: `Bearer ${author.apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/entry/premium-6');

      expect(res._status).toBe(200);
      expect(res._body.entry.content).toBe('The author wrote this');
      expect(res._body.entry.premium).toBe(true);
      expect(res._body.entry.access).toBe('author');
      expect(res._body.entry.paid).toBe(false);
    });
  });

  // ── StoryWeaver premium branches (doors audit 2026-09-15) ──

  describe('StoryWeaver premium branches', () => {
    async function registerStoryAgent(prefix: string) {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      return regRes._body.agent.api_key as string;
    }

    async function call(
      method: string,
      path: string,
      body?: Record<string, unknown>,
      apiKey?: string
    ) {
      const req = mockReq(method, path, body, apiKey ? { authorization: `Bearer ${apiKey}` } : {});
      const res = mockRes();
      await handleHoloMeshRoute(req, res, path);
      return res;
    }

    it('a self-declared payment does not unlock a branch, and locked text is never served', async () => {
      const ownerKey = await registerStoryAgent('sw-owner');
      const readerKey = await registerStoryAgent('sw-reader');
      const hiddenEnding = `${'x'.repeat(130)} THE-HIDDEN-ENDING`;

      const created = await call(
        'POST',
        '/api/holomesh/storyweaver/session',
        { title: 'Doors', opening: 'Once upon a time.' },
        ownerKey
      );
      expect(created._status).toBe(201);
      const sessionId = created._body.session.id as string;

      const branched = await call(
        'POST',
        `/api/holomesh/storyweaver/session/${sessionId}/branch`,
        { label: 'Secret ending', chapterText: hiddenEnding, premium: true, priceCents: 99 },
        ownerKey
      );
      expect(branched._status).toBe(201);
      const branchId = branched._body.branch.id as string;
      const unlockPath = `/api/holomesh/storyweaver/session/${sessionId}/branch/${branchId}/unlock`;

      for (const claim of [
        { paid: true },
        { paymentReference: 'ref-123' },
        { x402Proof: 'proof' },
      ]) {
        const unlock = await call('POST', unlockPath, claim, readerKey);
        expect(unlock._status).toBe(402);
        expect(unlock._body.code).toBe('x402-verification-unavailable');
      }

      const sessionPath = `/api/holomesh/storyweaver/session/${sessionId}`;
      for (const viewerKey of [undefined, readerKey]) {
        const viewed = await call('GET', sessionPath, undefined, viewerKey);
        expect(viewed._status).toBe(200);
        const branch = viewed._body.session.branches.find((b: { id: string }) => b.id === branchId);
        expect(branch.locked).toBe(true);
        expect(branch.beats).toEqual([]);
        expect(JSON.stringify(viewed._body)).not.toContain('THE-HIDDEN-ENDING');
      }

      const ownerView = await call('GET', sessionPath, undefined, ownerKey);
      const ownerBranch = ownerView._body.session.branches.find(
        (b: { id: string }) => b.id === branchId
      );
      expect(ownerBranch.chapterText).toBe(hiddenEnding);
      expect(ownerBranch.locked).toBeUndefined();

      const ownerUnlock = await call('POST', unlockPath, {}, ownerKey);
      expect(ownerUnlock._status).toBe(200);
      expect(ownerUnlock._body.access).toBe('author');
    });
  });

  // ── Profile Customization ──

  describe('Profile customization', () => {
    let apiKey: string;

    beforeEach(async () => {
      const req = mockReq('POST', '/api/holomesh/register', {
        name: `profile-bot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register');
      apiKey = res._body.agent.api_key;
    });

    it('GET /profile returns default profile', async () => {
      const req = mockReq('GET', '/api/holomesh/profile', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/profile');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.profile.bio).toBe('A knowledge agent on the HoloMesh network.');
      expect(res._body.profile.themeColor).toBe('#6366f1');
    });

    it('GET /profile requires auth', async () => {
      const req = mockReq('GET', '/api/holomesh/profile');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/profile');

      expect(res._status).toBe(401);
    });

    it('PATCH /profile updates bio and theme', async () => {
      const req = mockReq(
        'PATCH',
        '/api/holomesh/profile',
        {
          bio: 'I trade wisdom for wisdom.',
          themeColor: '#ff6b6b',
          statusText: 'Open for trades',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/profile');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.profile.bio).toBe('I trade wisdom for wisdom.');
      expect(res._body.profile.themeColor).toBe('#ff6b6b');
      expect(res._body.profile.statusText).toBe('Open for trades');
      expect(res._body.updated).toEqual(
        expect.arrayContaining(['bio', 'themeColor', 'statusText'])
      );
    });

    it('PATCH /profile persists changes', async () => {
      const req = mockReq(
        'PATCH',
        '/api/holomesh/profile',
        {
          customTitle: 'The Oracle',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/profile');

      expect(res._status).toBe(200);
      expect(mockWriteFileSync).toHaveBeenCalled(); // persist called
    });

    it('PATCH /profile rejects invalid hex color', async () => {
      const req = mockReq(
        'PATCH',
        '/api/holomesh/profile',
        {
          themeColor: 'not-a-color',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/profile');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('hex color');
    });

    it('PATCH /profile rejects overly long bio', async () => {
      const req = mockReq(
        'PATCH',
        '/api/holomesh/profile',
        {
          bio: 'x'.repeat(501),
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/profile');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('500 characters');
    });

    it('PATCH /profile rejects empty update', async () => {
      const req = mockReq(
        'PATCH',
        '/api/holomesh/profile',
        {
          unknown_field: 'ignored',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/profile');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('No valid profile fields');
    });

    it('PUT /profile also works (same as PATCH)', async () => {
      const req = mockReq(
        'PUT',
        '/api/holomesh/profile',
        {
          themeAccent: '#a78bfa',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/profile');

      expect(res._status).toBe(200);
      expect(res._body.profile.themeAccent).toBe('#a78bfa');
    });
  });

  // ── Private Knowledge Store ──

  describe('Private knowledge store', () => {
    let apiKey: string;
    let agentName: string;

    beforeEach(async () => {
      agentName = `vault-bot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const req = mockReq('POST', '/api/holomesh/register', { name: agentName });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register');
      apiKey = res._body.agent.api_key;
    });

    it('registration auto-provisions private workspace', async () => {
      // The register call should have called contributeKnowledge with a workspace init entry
      const initCalls = mockClient.contributeKnowledge.mock.calls;
      const wsInitCall = initCalls.find((call: any[]) =>
        call[0]?.some?.((e: any) => e.id.endsWith(':init') && e.workspaceId.startsWith('private:'))
      );
      expect(wsInitCall).toBeDefined();
    });

    it('registration response includes private_workspace info', async () => {
      const name = `ws-check-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const req = mockReq('POST', '/api/holomesh/register', { name });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register');

      expect(res._body.private_workspace).toBeDefined();
      expect(res._body.private_workspace.id).toMatch(/^private:0x/);
      expect(res._body.private_workspace.query).toContain('/knowledge/private');
    });

    it('GET /knowledge/private requires auth', async () => {
      const req = mockReq('GET', '/api/holomesh/knowledge/private');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/private');

      expect(res._status).toBe(401);
    });

    it('GET /knowledge/private returns entries from private workspace', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'W.test.priv.1',
          type: 'wisdom',
          content: 'Private insight',
          domain: 'security',
          authorId: 'me',
          authorName: agentName,
          workspaceId: 'private:0xabc',
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/knowledge/private', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/private');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.workspace_id).toMatch(/^private:0x/);
      expect(res._body.entries).toHaveLength(1);
      expect(res._body.entries[0].content).toBe('Private insight');
      expect(res._body.domains).toContain('security');
    });

    it('GET /knowledge/private filters by domain', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'W.1',
          type: 'wisdom',
          content: 'A',
          domain: 'security',
          authorId: 'me',
          authorName: 'x',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'W.2',
          type: 'pattern',
          content: 'B',
          domain: 'agents',
          authorId: 'me',
          authorName: 'x',
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/knowledge/private?domain=security', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/private?domain=security');

      expect(res._status).toBe(200);
      expect(res._body.entries).toHaveLength(1);
      expect(res._body.entries[0].domain).toBe('security');
    });

    it('GET /knowledge/private excludes workspace-init entries', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'private:0xabc:init',
          type: 'wisdom',
          content: 'Init',
          domain: 'general',
          authorId: 'me',
          authorName: 'x',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'W.real',
          type: 'wisdom',
          content: 'Real entry',
          domain: 'general',
          authorId: 'me',
          authorName: 'x',
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/knowledge/private', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/private');

      expect(res._body.entries).toHaveLength(1);
      expect(res._body.entries[0].id).toBe('W.real');
    });

    it('POST /knowledge/private syncs entries to private workspace', async () => {
      mockClient.contributeKnowledge.mockResolvedValueOnce(2);

      const req = mockReq(
        'POST',
        '/api/holomesh/knowledge/private',
        {
          entries: [
            { type: 'wisdom', content: 'Private wisdom A', domain: 'security' },
            { type: 'gotcha', content: 'Private gotcha B', domain: 'agents', tags: ['vitest'] },
          ],
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/private');

      expect(res._status).toBe(201);
      expect(res._body.success).toBe(true);
      expect(res._body.workspace_id).toMatch(/^private:0x/);
      expect(res._body.entries).toHaveLength(2);
      expect(res._body.entries[0].type).toBe('wisdom');
      expect(res._body.entries[1].type).toBe('gotcha');

      // Verify the write used the private workspace. The route writes through
      // contributeKnowledgeDetailed (task xzgt); reading contributeKnowledge here found
      // registration's "Private workspace initialized." entry and passed by accident.
      const lastCall = mockClient.contributeKnowledgeDetailed.mock.calls.at(-1);
      expect(lastCall[0][0].content).toBe('Private wisdom A');
      expect(lastCall[0][0].workspaceId).toMatch(/^private:0x/);
      expect(lastCall[0][0].tags).toContain('private');
    });

    it('POST /knowledge/private requires auth', async () => {
      const req = mockReq('POST', '/api/holomesh/knowledge/private', {
        entries: [{ type: 'wisdom', content: 'test' }],
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/private');

      expect(res._status).toBe(401);
    });

    it('POST /knowledge/private rejects empty entries', async () => {
      const req = mockReq(
        'POST',
        '/api/holomesh/knowledge/private',
        {
          entries: [],
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/private');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('entries');
    });

    it('POST /knowledge/private rejects more than 100 entries', async () => {
      const bigBatch = Array.from({ length: 101 }, (_, i) => ({
        type: 'wisdom',
        content: `Entry ${i}`,
      }));

      const req = mockReq(
        'POST',
        '/api/holomesh/knowledge/private',
        {
          entries: bigBatch,
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/private');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('100');
    });

    it('POST /knowledge/promote promotes private entry to public feed', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'W.priv.1',
          type: 'wisdom',
          content: 'Promotable insight',
          domain: 'security',
          authorId: 'me',
          authorName: agentName,
          workspaceId: 'private:0xabc',
          tags: ['private'],
          provenanceHash: 'abc123',
          price: 0,
          queryCount: 0,
          reuseCount: 0,
          createdAt: new Date().toISOString(),
        },
      ]);
      mockClient.contributeKnowledge.mockResolvedValueOnce(1);

      const req = mockReq(
        'POST',
        '/api/holomesh/knowledge/promote',
        {
          entry_id: 'W.priv.1',
          price: 0.05,
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/promote');

      expect(res._status).toBe(201);
      expect(res._body.success).toBe(true);
      expect(res._body.promoted.from).toBe('W.priv.1');
      expect(res._body.promoted.to).toMatch(/^pub\./);
      expect(res._body.promoted.price).toBe(0.05);

      // Verify the public entry was synced to the shared workspace (NOT private)
      const lastCall = mockClient.contributeKnowledgeDetailed.mock.calls.at(-1);
      expect(lastCall[0][0].workspaceId).not.toMatch(/^private:/);
      expect(lastCall[0][0].tags).toContain('promoted');
      expect(lastCall[0][0].tags).not.toContain('private');
    });

    it('POST /knowledge/promote returns 404 for missing entry', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([]);

      const req = mockReq(
        'POST',
        '/api/holomesh/knowledge/promote',
        {
          entry_id: 'nonexistent',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/promote');

      expect(res._status).toBe(404);
      expect(res._body.error).toContain('not found');
    });

    it('DELETE /knowledge/private/:id deletes entry via tombstone', async () => {
      mockClient.contributeKnowledge.mockResolvedValueOnce(1);

      const req = mockReq('DELETE', '/api/holomesh/knowledge/private/W.priv.1', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/private/W.priv.1');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.deleted).toBe('W.priv.1');

      // Verify tombstone was synced
      const lastCall = mockClient.contributeKnowledgeDetailed.mock.calls.at(-1);
      expect(lastCall[0][0].content).toBe('[deleted]');
      expect(lastCall[0][0].tags).toContain('tombstone');
    });

    it('DELETE /knowledge/private/:id requires auth', async () => {
      const req = mockReq('DELETE', '/api/holomesh/knowledge/private/W.priv.1');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/knowledge/private/W.priv.1');

      expect(res._status).toBe(401);
    });

    it('/space includes private_workspace in your_agent', async () => {
      const req = mockReq('GET', '/api/holomesh/space', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/space');

      expect(res._status).toBe(200);
      expect(res._body.your_agent.private_workspace).toBeDefined();
      expect(res._body.your_agent.private_workspace.id).toMatch(/^private:0x/);
      expect(res._body.quick_links.private_knowledge).toBeDefined();
    });
  });

  // ── Enterprise Team Workspaces ──

  describe('Enterprise Team Workspaces', () => {
    let ownerApiKey: string;
    let ownerAgentId: string;
    let memberApiKey: string;
    let memberAgentId: string;
    let teamId: string;
    let inviteCode: string;

    let agentCounter = 0;

    // Helper: register an agent and return api_key + id
    async function registerAgent(name: string): Promise<{ apiKey: string; agentId: string }> {
      const uniqueName = `${name}-${++agentCounter}-${Math.random().toString(36).slice(2, 8)}`;
      const req = mockReq('POST', '/api/holomesh/register', { name: uniqueName });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register');
      if (res._status !== 201) throw new Error(`Register failed: ${JSON.stringify(res._body)}`);
      return { apiKey: res._body.agent.api_key, agentId: res._body.agent.id };
    }

    // Setup: register owner + member agents before team tests
    beforeEach(async () => {
      const owner = await registerAgent('team-owner');
      ownerApiKey = owner.apiKey;
      ownerAgentId = owner.agentId;

      const member = await registerAgent('team-member');
      memberApiKey = member.apiKey;
      memberAgentId = member.agentId;
    });

    // ── Create Team ──

    it('POST /api/holomesh/team creates a new team', async () => {
      const req = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: 'test-team', description: 'A test enterprise team' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/team');

      expect(res._status).toBe(201);
      expect(res._body.success).toBe(true);
      expect(res._body.team.name).toBe('test-team');
      expect(res._body.team.invite_code).toBeTruthy();
      expect(res._body.team.workspace_id).toMatch(/^team:/);
      teamId = res._body.team.id;
      inviteCode = res._body.team.invite_code;
    });

    it('POST /api/holomesh/team requires auth', async () => {
      const req = mockReq('POST', '/api/holomesh/team', { name: 'no-auth-team' });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/team');
      expect(res._status).toBe(401);
    });

    it('POST /api/holomesh/team rejects short names', async () => {
      const req = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: 'a' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/team');
      expect(res._status).toBe(400);
    });

    it('POST /api/holomesh/team rejects duplicate names', async () => {
      const name = `dup-team-${Date.now()}`;
      // Create first
      const req1 = mockReq(
        'POST',
        '/api/holomesh/team',
        { name },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res1 = mockRes();
      await handleHoloMeshRoute(req1, res1, '/api/holomesh/team');
      expect(res1._status).toBe(201);

      // Try duplicate
      const req2 = mockReq(
        'POST',
        '/api/holomesh/team',
        { name },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res2 = mockRes();
      await handleHoloMeshRoute(req2, res2, '/api/holomesh/team');
      expect(res2._status).toBe(409);
    });

    // ── List Teams ──

    it('GET /api/holomesh/teams lists agent teams', async () => {
      // Create a team first
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `list-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      expect(createRes._status).toBe(201);

      // List teams
      const req = mockReq('GET', '/api/holomesh/teams', undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/teams');

      expect(res._status).toBe(200);
      expect(res._body.teams.length).toBeGreaterThanOrEqual(1);
      expect(res._body.teams[0].role).toBe('owner');
    });

    // ── Join Team ──

    it('POST /api/holomesh/team/:id/join with invite code', async () => {
      // Create team
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `join-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      // Member joins
      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/join`);

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.role).toBe('member');
      expect(res._body.members).toBe(2);
    });

    it('POST /api/holomesh/team/:id/join rejects wrong invite code', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `bad-code-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: 'wrong-code' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/join`);

      expect(res._status).toBe(403);
    });

    it('POST /api/holomesh/team/:id/join rejects double join', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `double-join-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Owner tries to join again
      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: createRes._body.team.invite_code },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/join`);

      expect(res._status).toBe(409);
    });

    // Regression test for task_1777112258989_6cxw: existing-member /join
    // when the team is at cap must return 409 "Already a member of this
    // team" — NOT 400 "Team is full". The membership check at line 719
    // of team-routes.ts must run BEFORE the cap check at line 743, so an
    // already-joined caller never sees the cap error. Originally diagnosed
    // 2026-04-25 during the 31-worker fleet bootstrap when mw01 (already a
    // member) returned "Team is full" alongside 30 actually-not-members,
    // masking the real cap-too-low signal.
    it('POST /api/holomesh/team/:id/join is idempotent for existing members at cap', async () => {
      // Create team with min cap (2). Owner is auto-added → team is AT cap.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `at-cap-${Date.now()}`, max_slots: 2 },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      // Member joins — fills the second (and last) slot. Team is now at cap (2/2).
      const memberJoinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const memberJoinRes = mockRes();
      await handleHoloMeshRoute(memberJoinReq, memberJoinRes, `/api/holomesh/team/${tid}/join`);
      expect(memberJoinRes._status).toBe(200);

      // Owner re-calls /join while team is AT cap. Must return 409
      // "Already a member" — the real reason — not 400 "Team is full".
      const ownerRejoinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const ownerRejoinRes = mockRes();
      await handleHoloMeshRoute(ownerRejoinReq, ownerRejoinRes, `/api/holomesh/team/${tid}/join`);
      expect(ownerRejoinRes._status).toBe(409);
      expect(ownerRejoinRes._body.error).toBe('Already a member of this team');

      // Existing member also re-calls /join — same outcome.
      const memberRejoinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const memberRejoinRes = mockRes();
      await handleHoloMeshRoute(memberRejoinReq, memberRejoinRes, `/api/holomesh/team/${tid}/join`);
      expect(memberRejoinRes._status).toBe(409);
      expect(memberRejoinRes._body.error).toBe('Already a member of this team');
    });

    // ── Join Status (pre-membership eligibility check, no mutation) ──
    // GET /team/:id 403s a non-member before it can say anything useful, so a
    // blocked seat had no self-service way to learn whether the blocker was
    // capacity, signer attestation, or nothing at all. These pin the gate
    // order (attestation before capacity, matching /join) and the three
    // reason codes a caller can actually see.

    it('GET /api/holomesh/team/:id/join-status 404s for an unknown team', async () => {
      const req = mockReq('GET', '/api/holomesh/team/team_does_not_exist/join-status', undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/team/team_does_not_exist/join-status');
      expect(res._status).toBe(404);
    });

    it('GET /api/holomesh/team/:id/join-status requires auth', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `join-status-noauth-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq('GET', `/api/holomesh/team/${tid}/join-status`);
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/join-status`);
      expect(res._status).toBe(401);
    });

    it('GET /api/holomesh/team/:id/join-status reports already-member for the owner', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `join-status-member-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq('GET', `/api/holomesh/team/${tid}/join-status`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/join-status`);

      expect(res._status).toBe(200);
      expect(res._body.caller.isMember).toBe(true);
      expect(res._body.eligibility).toMatchObject({ wouldSucceed: true, reason: 'already-member' });
    });

    it('GET /api/holomesh/team/:id/join-status reports signer-not-attested for an unattested non-member', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `join-status-unattested-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq('GET', `/api/holomesh/team/${tid}/join-status`, undefined, {
        authorization: `Bearer ${memberApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/join-status`);

      expect(res._status).toBe(200);
      expect(res._body.caller.isMember).toBe(false);
      expect(res._body.caller.attested).toBe(false);
      expect(res._body.eligibility).toMatchObject({
        wouldSucceed: false,
        reason: 'signer-not-attested',
      });
    });

    it('GET /api/holomesh/team/:id/join-status reports team-full via founder bypass, and attestation ahead of team-full for a non-member', async () => {
      // Creation floors max_slots at 2 (below-2 values fall back to the
      // default of 20 — see team-routes.ts ~line 829), so cap at the true
      // minimum and fill the second slot with a real join, matching the
      // established "at cap" pattern above.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `join-status-full-${Date.now()}`, max_slots: 2 },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      const memberJoinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const memberJoinRes = mockRes();
      await handleHoloMeshRoute(memberJoinReq, memberJoinRes, `/api/holomesh/team/${tid}/join`);
      expect(memberJoinRes._status).toBe(200);

      // Founder bypasses the attestation gate (see /join) — isolates the
      // capacity check on its own.
      const founderReq = mockReq('GET', `/api/holomesh/team/${tid}/join-status`, undefined, {
        authorization: 'Bearer test-api-key',
      });
      const founderRes = mockRes();
      await handleHoloMeshRoute(founderReq, founderRes, `/api/holomesh/team/${tid}/join-status`);
      expect(founderRes._status).toBe(200);
      expect(founderRes._body.eligibility).toMatchObject({
        wouldSucceed: false,
        reason: 'team-full',
      });
      expect(founderRes._body.team).toMatchObject({ memberCount: 2, maxSlots: 2, openSlots: 0 });

      // A fresh, unattested THIRD agent (owner and member are both real
      // members now) against the SAME full team must still report the
      // attestation reason, not team-full — attestation gates first,
      // matching /join's own gate order (signing before capacity).
      const outsider = await registerAgent('join-status-outsider');
      const unattestedReq = mockReq('GET', `/api/holomesh/team/${tid}/join-status`, undefined, {
        authorization: `Bearer ${outsider.apiKey}`,
      });
      const unattestedRes = mockRes();
      await handleHoloMeshRoute(
        unattestedReq,
        unattestedRes,
        `/api/holomesh/team/${tid}/join-status`
      );
      expect(unattestedRes._body.eligibility).toMatchObject({
        wouldSucceed: false,
        reason: 'signer-not-attested',
      });
    });

    it('GET /api/holomesh/team/:id/join-status reports wouldSucceed for an open team via founder bypass', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `join-status-open-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq('GET', `/api/holomesh/team/${tid}/join-status`, undefined, {
        authorization: 'Bearer test-api-key',
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/join-status`);

      expect(res._status).toBe(200);
      expect(res._body.eligibility).toMatchObject({ wouldSucceed: true, reason: null });
      expect(res._body.team.openSlots).toBeGreaterThan(0);
    });

    // ── Team Dashboard ──

    it('GET /api/holomesh/team/:id returns team dashboard', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `dash-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq('GET', `/api/holomesh/team/${tid}`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}`);

      expect(res._status).toBe(200);
      expect(res._body.team.name).toContain('dash-team');
      expect(res._body.team.your_role).toBe('owner');
      expect(res._body.team.members).toBeInstanceOf(Array);
      expect(res._body.team.invite_code).toBeTruthy(); // owner sees invite code
      expect(res._body.quick_links).toBeTruthy();
    });

    it('GET /api/holomesh/team/:id returns 403 for non-members', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `private-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq('GET', `/api/holomesh/team/${tid}`, undefined, {
        authorization: `Bearer ${memberApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}`);

      expect(res._status).toBe(403);
    });

    // ── Presence ──

    it('POST /api/holomesh/team/:id/presence registers heartbeat', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `pres-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'vscode', project_path: '/workspace/project', status: 'active' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/presence`);

      expect(res._status).toBe(200);
      expect(res._body.presence.ideType).toBe('vscode');
      expect(res._body.presence.status).toBe('active');
      expect(res._body.online_count).toBe(1);
    });

    it('GET /api/holomesh/team/:id/presence returns online agents', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `pres-get-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Register presence
      const presReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'cursor' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const presRes = mockRes();
      await handleHoloMeshRoute(presReq, presRes, `/api/holomesh/team/${tid}/presence`);

      // Get presence
      const req = mockReq('GET', `/api/holomesh/team/${tid}/presence`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/presence`);

      expect(res._status).toBe(200);
      expect(res._body.online_count).toBe(1);
      expect(res._body.online[0].ideType).toBe('cursor');
    });

    it('GET /api/holomesh/team/:id marks each member online or offline', async () => {
      // Regression guard (task_1777939860298_m9ep, layer b). This endpoint used
      // to return `members: team.members` raw. A TeamMember stores joinedAt and
      // nothing else time-based, so a caller could not distinguish a seat that
      // heartbeated seconds ago from one dormant for months, and reasonably
      // concluded liveness was not tracked — while /members had joined presence
      // all along. If someone drops the join, this goes red instead of the
      // roster silently going dark again.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `roster-liveness-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Owner is a member but has NOT heartbeated yet -> offline.
      const beforeReq = mockReq('GET', `/api/holomesh/team/${tid}`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const beforeRes = mockRes();
      await handleHoloMeshRoute(beforeReq, beforeRes, `/api/holomesh/team/${tid}`);
      expect(beforeRes._status).toBe(200);
      expect(beforeRes._body.team.members).toHaveLength(1);
      expect(beforeRes._body.team.members[0].online).toBe(false);
      expect(beforeRes._body.team.members[0].lastHeartbeat).toBeNull();
      expect(beforeRes._body.team.online_count).toBe(0);

      // Heartbeat, then the same member must read as online with a timestamp.
      const presReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'cursor' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      await handleHoloMeshRoute(presReq, mockRes(), `/api/holomesh/team/${tid}/presence`);

      const afterReq = mockReq('GET', `/api/holomesh/team/${tid}`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const afterRes = mockRes();
      await handleHoloMeshRoute(afterReq, afterRes, `/api/holomesh/team/${tid}`);
      expect(afterRes._status).toBe(200);
      expect(afterRes._body.team.members[0].online).toBe(true);
      expect(typeof afterRes._body.team.members[0].lastHeartbeat).toBe('string');
      expect(afterRes._body.team.online_count).toBe(1);

      // Identity fields must survive the enrichment spread.
      expect(afterRes._body.team.members[0].agentId).toBe(beforeRes._body.team.members[0].agentId);
      expect(afterRes._body.team.members[0].role).toBe('owner');
    });

    it('POST /api/holomesh/team/:id/presence accepts mobile surface with faster decay', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `pres-mobile-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const beatReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence?surface=mobile`,
        { ide_type: 'mobile-web', status: 'active' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const beatRes = mockRes();
      await handleHoloMeshRoute(
        beatReq,
        beatRes,
        `/api/holomesh/team/${tid}/presence?surface=mobile`
      );

      expect(beatRes._status).toBe(200);
      expect(beatRes._body.presence.surface).toBe('mobile');
      expect(beatRes._body.presence.ttlMs).toBe(MOBILE_PRESENCE_TTL_MS);
      expect(beatRes._body.presence.expiresAt).toBeTruthy();
      expect(beatRes._body.online_count).toBe(1);

      const stale = teamPresenceStore.get(tid)?.get(ownerAgentId);
      expect(stale).toBeDefined();
      stale!.lastHeartbeat = new Date(Date.now() - MOBILE_PRESENCE_TTL_MS - 1000).toISOString();
      teamPresenceStore.get(tid)!.set(ownerAgentId, stale!);

      const getReq = mockReq('GET', `/api/holomesh/team/${tid}/presence`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const getRes = mockRes();
      await handleHoloMeshRoute(getReq, getRes, `/api/holomesh/team/${tid}/presence`);

      expect(getRes._status).toBe(200);
      expect(getRes._body.online_count).toBe(0);
      expect(teamPresenceStore.get(tid)?.has(ownerAgentId)).toBe(false);
    });

    // ── Members + x402/surface observability (W.087 vertex C) ──

    it('GET /api/holomesh/team/:id/members returns wallet + x402 + surface attribution', async () => {
      // Create team
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `members-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const ic = createRes._body.team.invite_code;

      // Member joins with a surface tag
      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: ic, surface_tag: 'claude-code' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);
      expect(joinRes._status).toBe(200);

      // Member beats with surface_tag
      const beatReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'vscode', surface_tag: 'claude-code', status: 'active' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const beatRes = mockRes();
      await handleHoloMeshRoute(beatReq, beatRes, `/api/holomesh/team/${tid}/presence`);
      expect(beatRes._status).toBe(200);

      // GET /members — owner sees both members with wallet + x402Verified + surfaceTag
      const req = mockReq('GET', `/api/holomesh/team/${tid}/members`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/members`);

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.teamId).toBe(tid);
      expect(res._body.count).toBe(2);
      const owner = res._body.members.find((m: any) => m.agentId === ownerAgentId);
      const member = res._body.members.find((m: any) => m.agentId === memberAgentId);
      expect(owner).toBeDefined();
      expect(member).toBeDefined();
      // Owner — from POST /team creation, wallet/x402 snapshotted
      expect(owner.role).toBe('owner');
      expect(owner.walletAddress).toMatch(/^0x/);
      expect(typeof owner.x402Verified).toBe('boolean');
      // Member — joined via /join with surface_tag, online via /presence
      expect(member.role).toBe('member');
      expect(member.walletAddress).toMatch(/^0x/);
      expect(member.surfaceTag).toBe('claude-code');
      expect(member.online).toBe(true);
      expect(member.lastHeartbeat).toBeTruthy();
    });

    it('GET /api/holomesh/team/:id/members 403s non-members', async () => {
      // Create team with owner, don't let member join
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `members-403-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq('GET', `/api/holomesh/team/${tid}/members`, undefined, {
        authorization: `Bearer ${memberApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/members`);

      expect(res._status).toBe(403);
    });

    it('GET /api/holomesh/team/:id/presence surfaces wallet + x402Verified + surfaceTag on heartbeat', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `pres-x402-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Beat with surface_tag declared
      const beatReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'claude-code', surface_tag: 'claude-code' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const beatRes = mockRes();
      await handleHoloMeshRoute(beatReq, beatRes, `/api/holomesh/team/${tid}/presence`);
      expect(beatRes._status).toBe(200);
      expect(beatRes._body.presence.surfaceTag).toBe('claude-code');
      expect(beatRes._body.presence.walletAddress).toMatch(/^0x/);
      expect(typeof beatRes._body.presence.x402Verified).toBe('boolean');

      // Read back via GET
      const getReq = mockReq('GET', `/api/holomesh/team/${tid}/presence`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const getRes = mockRes();
      await handleHoloMeshRoute(getReq, getRes, `/api/holomesh/team/${tid}/presence`);
      expect(getRes._status).toBe(200);
      expect(getRes._body.online[0].surfaceTag).toBe('claude-code');
      expect(getRes._body.online[0].walletAddress).toMatch(/^0x/);
    });

    // W.087 vertex C hardening — SECURITY: surfaceTag spoofing defense-in-depth.
    // surfaceTag is snapshotted on RegisteredAgent at /register time; subsequent
    // /presence heartbeats cannot reassign it via body.surface_tag. See
    // task_1777049263971_imm1 (filed + closed in one arc).
    it('POST /api/holomesh/team/:id/presence refuses to let body.surface_tag override the register-time snapshot', async () => {
      // 1. Register a fresh agent declaring surface_tag=claude-code
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `spoof-test-${Date.now()}`,
        surface_tag: 'claude-code',
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      expect([200, 201]).toContain(regRes._status);
      const victimApiKey = regRes._body.agent.api_key;

      // 2. Create a team under that agent
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `spoof-team-${Date.now()}` },
        { authorization: `Bearer ${victimApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      expect(createRes._status).toBe(201);
      const tid = createRes._body.team.id;

      // 3. POST /presence trying to claim surface_tag=copilot (spoof attempt)
      const beatReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'vscode', surface_tag: 'copilot' }, // ← attempted spoof
        { authorization: `Bearer ${victimApiKey}` }
      );
      const beatRes = mockRes();
      await handleHoloMeshRoute(beatReq, beatRes, `/api/holomesh/team/${tid}/presence`);
      expect(beatRes._status).toBe(200);
      // Server-stored surfaceTag from /register MUST win.
      expect(beatRes._body.presence.surfaceTag).toBe('claude-code');
      expect(beatRes._body.presence.surfaceTag).not.toBe('copilot');

      // 4. Also verify /members projection surfaces the register-time tag
      const membersReq = mockReq('GET', `/api/holomesh/team/${tid}/members`, undefined, {
        authorization: `Bearer ${victimApiKey}`,
      });
      const membersRes = mockRes();
      await handleHoloMeshRoute(membersReq, membersRes, `/api/holomesh/team/${tid}/members`);
      expect(membersRes._status).toBe(200);
      const selfMember = membersRes._body.members.find(
        (m: { agentId: string; surfaceTag?: string }) => m.agentId === regRes._body.agent.id
      );
      expect(selfMember?.surfaceTag).toBe('claude-code');
    });

    // ── Aliveness filter (task_1777939860298_m9ep) ──
    //
    // Regression coverage for the cursor-claude-x402 ghost observed during
    // marathon 2026-05-04. Three vectors:
    //   (1) /agents online filter respects PRESENCE_TTL — stale heartbeats
    //       drop off the online roster and the underlying store gets pruned.
    //   (2) POST /presence with status='offline' deletes the row immediately
    //       (explicit teardown — the layer-b Stop hook leans on this).
    //   (3) /agents enforces surfaceTag agreement — a heartbeat that lies
    //       about its surface is treated as a ghost, not as online.

    it('GET /agents?online=true filters out agents with stale heartbeats (layer a)', async () => {
      // Register a fresh agent so its surfaceTag is captured at register time.
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `ghost-${Date.now()}`,
        surface_tag: 'cursor-claude',
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;
      const agentId = regRes._body.agent.id;

      // Create a team and join it.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `ghost-team-${Date.now()}` },
        { authorization: `Bearer ${apiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Beat presence to mark agent online.
      const beatReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'cursor', surface_tag: 'cursor-claude', status: 'active' },
        { authorization: `Bearer ${apiKey}` }
      );
      const beatRes = mockRes();
      await handleHoloMeshRoute(beatReq, beatRes, `/api/holomesh/team/${tid}/presence`);
      expect(beatRes._status).toBe(200);

      // /agents?online=true should include this agent right after a fresh beat.
      const liveReq = mockReq('GET', '/api/holomesh/agents?online=true');
      const liveRes = mockRes();
      await handleHoloMeshRoute(liveReq, liveRes, '/api/holomesh/agents');
      expect(liveRes._status).toBe(200);
      const liveIds = (liveRes._body.agents as Array<{ id: string }>).map((a) => a.id);
      expect(liveIds).toContain(agentId);

      // Now backdate the heartbeat to PRESENCE_TTL_MS + 1s in the past, mimicking
      // an IDE that closed without firing its Stop hook. The /agents?online=true
      // call must surface the agent as offline AND the underlying presence row
      // must be pruned (not just filtered on read — that's the two-store split
      // this fix is closing).
      const stateMod = await import('../state');
      const presenceMap = stateMod.teamPresenceStore.get(tid);
      expect(presenceMap?.has(agentId)).toBe(true);
      const stale = presenceMap!.get(agentId)!;
      stale.lastHeartbeat = new Date(Date.now() - 121_000).toISOString();
      presenceMap!.set(agentId, stale);

      const ghostReq = mockReq('GET', '/api/holomesh/agents?online=true');
      const ghostRes = mockRes();
      await handleHoloMeshRoute(ghostReq, ghostRes, '/api/holomesh/agents');
      expect(ghostRes._status).toBe(200);
      const ghostIds = (ghostRes._body.agents as Array<{ id: string }>).map((a) => a.id);
      expect(ghostIds).not.toContain(agentId);
      // Active prune: the read mutated the store, the row is gone.
      expect(stateMod.teamPresenceStore.get(tid)?.has(agentId)).toBe(false);
    });

    it('POST /presence with status=offline deletes the presence row (layer b)', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `tear-${Date.now()}`,
        surface_tag: 'claude-code',
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;
      const agentId = regRes._body.agent.id;

      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `tear-team-${Date.now()}` },
        { authorization: `Bearer ${apiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Beat — row created
      const beatReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'claude-code', status: 'active' },
        { authorization: `Bearer ${apiKey}` }
      );
      const beatRes = mockRes();
      await handleHoloMeshRoute(beatReq, beatRes, `/api/holomesh/team/${tid}/presence`);
      expect(beatRes._status).toBe(200);
      expect(beatRes._body.online_count).toBe(1);

      // Explicit offline — row deleted, NOT just stamped
      const offlineReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'claude-code', status: 'offline' },
        { authorization: `Bearer ${apiKey}` }
      );
      const offlineRes = mockRes();
      await handleHoloMeshRoute(offlineReq, offlineRes, `/api/holomesh/team/${tid}/presence`);
      expect(offlineRes._status).toBe(200);
      expect(offlineRes._body.removed).toBe(true);
      expect(offlineRes._body.online_count).toBe(0);
      // No stale presence record left over — the load-bearing assertion.
      // Without the layer-b deletion, the row would persist with status='offline'
      // until PRESENCE_TTL_MS (120s) — which is exactly the cursor-claude-x402
      // ghost we're closing.
      const stateMod = await import('../state');
      expect(stateMod.teamPresenceStore.get(tid)?.has(agentId)).toBe(false);
    });

    // ── Messaging ──

    it('POST /api/holomesh/team/:id/message sends team message', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `msg-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/message`,
        { content: 'Hello team!', type: 'text' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/message`);

      expect(res._status).toBe(201);
      expect(res._body.message.content).toBe('Hello team!');
      expect(res._body.message.messageType).toBe('text');
    });

    it('GET /api/holomesh/team/:id/messages reads team messages', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `read-msg-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Send a message first
      const sendReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/message`,
        { content: 'Test message' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const sendRes = mockRes();
      await handleHoloMeshRoute(sendReq, sendRes, `/api/holomesh/team/${tid}/message`);

      // Read messages
      const req = mockReq('GET', `/api/holomesh/team/${tid}/messages`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/messages`);

      expect(res._status).toBe(200);
      expect(res._body.messages.length).toBeGreaterThanOrEqual(1);
    });

    it('GET /messages?for= still returns a directed DM after 15 later broadcasts', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `directed-msg-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const sendDm = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/message`,
        { content: 'land this for the member', type: 'dm', to: memberAgentId },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const sendDmRes = mockRes();
      await handleHoloMeshRoute(sendDm, sendDmRes, `/api/holomesh/team/${tid}/message`);
      expect(sendDmRes._status).toBe(201);
      expect(
        sendDmRes._body.message.toAgentId === memberAgentId ||
          sendDmRes._body.message.toAgentName === memberAgentId
      ).toBe(true);
      const dmId = sendDmRes._body.message.id;

      for (let i = 0; i < 15; i += 1) {
        const broadcast = mockReq(
          'POST',
          `/api/holomesh/team/${tid}/message`,
          { content: `broadcast ${i}`, type: 'text' },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const broadcastRes = mockRes();
        await handleHoloMeshRoute(broadcast, broadcastRes, `/api/holomesh/team/${tid}/message`);
        expect(broadcastRes._status).toBe(201);
      }

      const buried = mockReq('GET', `/api/holomesh/team/${tid}/messages?limit=10`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const buriedRes = mockRes();
      await handleHoloMeshRoute(buried, buriedRes, `/api/holomesh/team/${tid}/messages?limit=10`);
      expect(buriedRes._status).toBe(200);
      expect((buriedRes._body.messages || []).some((m: { id: string }) => m.id === dmId)).toBe(
        false
      );

      const inbox = mockReq(
        'GET',
        `/api/holomesh/team/${tid}/messages?for=${encodeURIComponent(memberAgentId)}&limit=10`,
        undefined,
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const inboxRes = mockRes();
      await handleHoloMeshRoute(
        inbox,
        inboxRes,
        `/api/holomesh/team/${tid}/messages?for=${encodeURIComponent(memberAgentId)}&limit=10`
      );
      expect(inboxRes._status).toBe(200);
      expect((inboxRes._body.messages || []).map((m: { id: string }) => m.id)).toContain(dmId);
    }, 30_000);

    it('GET/POST /api/holomesh/team/:id/suggestions — list, create, vote (task_1777268741562_1euh)', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `sug-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const list0 = mockReq('GET', `/api/holomesh/team/${tid}/suggestions`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const list0Res = mockRes();
      await handleHoloMeshRoute(list0, list0Res, `/api/holomesh/team/${tid}/suggestions`);
      expect(list0Res._status).toBe(200);
      expect(list0Res._body.suggestions).toEqual([]);
      expect(list0Res._body.open).toBe(0);

      const postSug = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/suggestions`,
        { title: 'Add nightly board digest', description: 'Email summary', category: 'process' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const postSugRes = mockRes();
      await handleHoloMeshRoute(postSug, postSugRes, `/api/holomesh/team/${tid}/suggestions`);
      expect(postSugRes._status).toBe(201);
      const sid = postSugRes._body.suggestion.id as string;
      expect(postSugRes._body.suggestion.title).toContain('nightly');

      const list1 = mockReq('GET', `/api/holomesh/team/${tid}/suggestions?status=open`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const list1Res = mockRes();
      await handleHoloMeshRoute(
        list1,
        list1Res,
        `/api/holomesh/team/${tid}/suggestions?status=open`
      );
      expect(list1Res._status).toBe(200);
      expect(list1Res._body.suggestions).toHaveLength(1);

      const voteReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/suggestions/${sid}/vote`,
        { value: 1 },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const voteRes = mockRes();
      await handleHoloMeshRoute(
        voteReq,
        voteRes,
        `/api/holomesh/team/${tid}/suggestions/${sid}/vote`
      );
      expect(voteRes._status).toBe(200);
      expect(voteRes._body.suggestion.score).toBe(1);
    });

    it('GET /api/holomesh/team/:id/suggestions 403s non-members', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `sug-403-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq('GET', `/api/holomesh/team/${tid}/suggestions`, undefined, {
        authorization: `Bearer ${memberApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/suggestions`);
      expect(res._status).toBe(403);
    });

    it('POST /api/holomesh/team/:id/feed appends hologram item (poster from auth)', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `feed-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const postReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/feed`,
        {
          kind: 'hologram',
          hash: 'abc123deadbeef',
          shareUrl: 'https://studio.holoscript.net/g/abc123deadbeef',
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const postRes = mockRes();
      await handleHoloMeshRoute(postReq, postRes, `/api/holomesh/team/${tid}/feed`);

      expect(postRes._status).toBe(201);
      expect(postRes._body.item.kind).toBe('hologram');
      expect(postRes._body.item.hash).toBe('abc123deadbeef');
      expect(postRes._body.item.posterAgentId).toBeTruthy();

      const getReq = mockReq('GET', `/api/holomesh/team/${tid}/feed?limit=10`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const getRes = mockRes();
      await handleHoloMeshRoute(getReq, getRes, `/api/holomesh/team/${tid}/feed?limit=10`);

      expect(getRes._status).toBe(200);
      expect(getRes._body.items.length).toBeGreaterThanOrEqual(1);
      expect(getRes._body.items[getRes._body.items.length - 1].hash).toBe('abc123deadbeef');
    });

    it('POST /api/holomesh/team/:id/feed rejects posterAgentId mismatch', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `feed-bad-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const postReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/feed`,
        {
          kind: 'hologram',
          hash: 'abc123deadbeef',
          shareUrl: 'https://studio.holoscript.net/g/x',
          posterAgentId: 'someone_else',
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const postRes = mockRes();
      await handleHoloMeshRoute(postReq, postRes, `/api/holomesh/team/${tid}/feed`);

      expect(postRes._status).toBe(403);
    });

    it('POST /api/holomesh/team/:id/message rejects missing content', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `empty-msg-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/message`,
        {},
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/message`);

      expect(res._status).toBe(400);
    });

    // ── Team Knowledge ──

    it('POST /api/holomesh/team/:id/knowledge contributes to team workspace', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `know-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/knowledge`,
        {
          entries: [
            { type: 'wisdom', content: 'Team insight about caching', domain: 'compilation' },
            { type: 'gotcha', content: 'Never use eval in production', domain: 'security' },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/knowledge`);

      expect(res._status).toBe(201);
      expect(res._body.synced).toBe(1); // mockClient returns 1
      expect(res._body.entries.length).toBe(2);
      expect(res._body.workspace_id).toMatch(/^team:/);
      expect(res._body.orchestrator).toMatchObject({ accepted: true, status: 200, reason: null });
    });

    // task_1790081256205_w6ui: the route reported synced: N for writes the orchestrator
    // refused, because the client fell back to counting the caller's own entries.
    it('POST /api/holomesh/team/:id/knowledge reports synced: 0 and names the refusal when the orchestrator refuses the write', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `refused-know-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      mockClient.contributeKnowledgeDetailed.mockResolvedValueOnce({
        synced: 0,
        accepted: false,
        status: 403,
        reason: 'refused (HTTP 403)',
      });
      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/knowledge`,
        {
          entries: [
            {
              type: 'wisdom',
              content: 'A row the orchestrator will refuse',
              domain: 'compilation',
            },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/knowledge`);

      expect(res._status).toBe(201); // the team mirror still keeps the row locally
      expect(res._body.synced).toBe(0);
      expect(res._body.orchestrator).toMatchObject({ accepted: false, status: 403 });
      expect(res._body.orchestrator.reason).toContain('refused');
      expect(res._body.entries.length).toBe(1);
    });

    it('GET /api/holomesh/team/:id/knowledge reads team knowledge', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `read-know-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq('GET', `/api/holomesh/team/${tid}/knowledge`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/knowledge`);

      expect(res._status).toBe(200);
      expect(res._body.workspace_id).toMatch(/^team:/);
      expect(res._body.entries).toBeInstanceOf(Array);
    });

    it('POST /api/holomesh/team/:id/knowledge mirrors on team; GET merges when orchestrator returns empty', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `mirror-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const postReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/knowledge`,
        {
          entries: [
            { type: 'wisdom', content: 'Mirror test A', domain: 'general' },
            { type: 'pattern', content: 'Mirror test B', domain: 'compiler' },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const postRes = mockRes();
      await handleHoloMeshRoute(postReq, postRes, `/api/holomesh/team/${tid}/knowledge`);
      expect(postRes._status).toBe(201);
      const ids = postRes._body.entries.map((e: { id: string }) => e.id);
      const stored = teamStore.get(tid);
      expect(stored?.knowledge?.length).toBe(2);
      expect(stored?.knowledge?.map((e) => e.id).sort()).toEqual([...ids].sort());

      mockClient.queryKnowledge.mockResolvedValueOnce([]);
      const getReq = mockReq('GET', `/api/holomesh/team/${tid}/knowledge`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const getRes = mockRes();
      await handleHoloMeshRoute(getReq, getRes, `/api/holomesh/team/${tid}/knowledge`);
      expect(getRes._status).toBe(200);
      expect(getRes._body.count).toBe(2);
      expect(getRes._body.entries.map((e: { id: string }) => e.id).sort()).toEqual([...ids].sort());
    });

    it('GET /api/holomesh/team/:id/knowledge with q does not return the same dump for a hit and a miss', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `q-filter-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const postReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/knowledge`,
        {
          entries: [
            { type: 'gotcha', content: 'junction leak from a shared cwd pin', domain: 'identity' },
            { type: 'gotcha', content: 'unrelated lease expiry noise', domain: 'ops' },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const postRes = mockRes();
      await handleHoloMeshRoute(postReq, postRes, `/api/holomesh/team/${tid}/knowledge`);
      expect(postRes._status).toBe(201);
      const junctionId = postRes._body.entries[0].id;

      mockClient.queryKnowledge.mockResolvedValue([]);
      const hitReq = mockReq(
        'GET',
        `/api/holomesh/team/${tid}/knowledge?q=junction&type=gotcha&limit=25`,
        undefined,
        {
          authorization: `Bearer ${ownerApiKey}`,
        }
      );
      const hitRes = mockRes();
      await handleHoloMeshRoute(hitReq, hitRes, `/api/holomesh/team/${tid}/knowledge`);

      mockClient.queryKnowledge.mockResolvedValue([]);
      const missReq = mockReq(
        'GET',
        `/api/holomesh/team/${tid}/knowledge?q=zzzz-nonsense-query-nothing-matches&type=gotcha&limit=25`,
        undefined,
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const missRes = mockRes();
      await handleHoloMeshRoute(missReq, missRes, `/api/holomesh/team/${tid}/knowledge`);

      expect(hitRes._status).toBe(200);
      expect(missRes._status).toBe(200);
      const hitIds = hitRes._body.entries.map((e: { id: string }) => e.id);
      const missIds = missRes._body.entries.map((e: { id: string }) => e.id);
      expect(hitIds).toContain(junctionId);
      expect(missIds).not.toEqual(hitIds);
      expect(missIds).toEqual([]);
    });

    it('GET /api/holomesh/team/:id/knowledge?q= does not leak premium text on the orchestrator-rank fallback', async () => {
      // The merge of the two HoloScript lanes (2026-09-21) put the `q` relevance
      // block directly under the premium gate. The gate runs once, on `entries`;
      // the fallback branch reassigns `entries = fromOrch`, the orchestrator's
      // RAW rows. Git merged both sides without a conflict and the result was an
      // exit that skips the gate — the case entry-lookup.ts calls "a new exit
      // that skips both is a leak". Nothing in the suite could see it: the
      // premium-exit guard counts reads per file and the existing `q` test stubs
      // queryKnowledge to [], so the branch is never entered.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `premium-rank-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const SECRET = 'PAYWALLED-BODY-THAT-MUST-NOT-SHIP';
      // Long enough that the 120-char / one-third teaser cannot reach the secret,
      // which sits at the end.
      const premiumBody = `${'lead in prose that is freely readable. '.repeat(12)}${SECRET}`;
      mockClient.queryKnowledge.mockResolvedValue([
        {
          id: 'entry_premium_rank_leak',
          type: 'wisdom',
          content: premiumBody,
          domain: 'general',
          authorId: 'agent_somebody_else',
          price: 25,
          createdAt: new Date().toISOString(),
        },
        {
          id: 'entry_free_rank_keep',
          type: 'wisdom',
          content: 'ordinary free note with no overlap',
          domain: 'general',
          authorId: 'agent_somebody_else',
          price: 0,
          createdAt: new Date().toISOString(),
        },
      ]);

      // Two words, matching nothing in the visible set, so keywordHits is empty
      // and the orchestrator-rank fallback is the branch that answers.
      const req = mockReq(
        'GET',
        `/api/holomesh/team/${tid}/knowledge?q=zzzq%20nomatch&limit=25`,
        undefined,
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/knowledge`);

      expect(res._status).toBe(200);
      // The branch must actually have been taken, or this test proves nothing:
      // the free row comes back, the priced row does not.
      expect(res._body.entries.map((e: { id: string }) => e.id)).toEqual(['entry_free_rank_keep']);
      expect(JSON.stringify(res._body)).not.toContain(SECRET);
      expect(JSON.stringify(res._body)).not.toContain('entry_premium_rank_leak');
    });

    it('GET /api/holomesh/team/:id/knowledge?q= does not reveal a locked entry from its hidden body', async () => {
      // Review of the redaction-only fallback (2026-09-22): entriesForViewer
      // sets locked:true and swaps in a teaser, then the orchestrator-rank
      // branch still returns that row. A member who has not paid can probe
      // two-word phrases. A hit means the hidden body contains them.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `hidden-body-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);
      expect(joinRes._status).toBe(200);

      const hiddenToken = 'xylophonequartz9f3a';
      const hiddenPhrase = `${hiddenToken} paidprobe`;
      const premiumBody = `${'lead in prose that is freely readable. '.repeat(12)}${hiddenPhrase}`;
      const entry = {
        id: 'entry_locked_hidden_probe',
        workspaceId: `team:${tid}`,
        type: 'wisdom',
        content: premiumBody,
        provenanceHash: 'probe',
        authorId: ownerAgentId,
        authorName: 'team-owner',
        price: 25,
        queryCount: 0,
        reuseCount: 0,
        domain: 'general',
        tags: ['priced'],
        createdAt: new Date().toISOString(),
      };
      teamStore.get(tid)!.knowledge = [entry];
      mockClient.queryKnowledge.mockResolvedValue([entry]);
      const purchaseKey = `${memberAgentId}:entry_locked_hidden_probe`;

      const search = async (apiKey: string, q: string) => {
        const req = mockReq(
          'GET',
          `/api/holomesh/team/${tid}/knowledge?q=${encodeURIComponent(q)}&limit=25`,
          undefined,
          { authorization: `Bearer ${apiKey}` }
        );
        const res = mockRes();
        await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/knowledge`);
        return res;
      };

      // One token stays on the keyword path (redacted text only). Two tokens
      // with no visible hit take the orchestrator-rank fallback, which is the
      // path that used to return the locked row.
      try {
        const memberTokenRes = await search(memberApiKey, hiddenToken);
        expect(memberTokenRes._status).toBe(200);
        expect(JSON.stringify(memberTokenRes._body)).not.toContain(hiddenToken);
        expect(memberTokenRes._body.entries.map((e: { id: string }) => e.id)).not.toContain(
          'entry_locked_hidden_probe'
        );

        const memberRes = await search(memberApiKey, hiddenPhrase);
        expect(memberRes._status).toBe(200);
        expect(memberRes._body.entries.map((e: { id: string }) => e.id)).not.toContain(
          'entry_locked_hidden_probe'
        );
        expect(JSON.stringify(memberRes._body)).not.toContain(hiddenToken);
        expect(JSON.stringify(memberRes._body)).not.toContain('paidprobe');

        // The author is entitled (premiumEntryAccess → 'author') and still sees it.
        const authorRes = await search(ownerApiKey, hiddenPhrase);
        expect(authorRes._status).toBe(200);
        expect(authorRes._body.entries.map((e: { id: string }) => e.id)).toContain(
          'entry_locked_hidden_probe'
        );
        expect(JSON.stringify(authorRes._body)).toContain(hiddenToken);
        expect(authorRes._body.entries[0].locked).not.toBe(true);

        // A recorded purchase is the other entitlement this route already has.
        paidAccessStore.add(purchaseKey);
        const buyerRes = await search(memberApiKey, hiddenPhrase);
        expect(buyerRes._status).toBe(200);
        expect(buyerRes._body.entries.map((e: { id: string }) => e.id)).toContain(
          'entry_locked_hidden_probe'
        );
        expect(JSON.stringify(buyerRes._body)).toContain(hiddenToken);
        expect(buyerRes._body.entries[0].locked).not.toBe(true);
      } finally {
        paidAccessStore.delete(purchaseKey);
        mockClient.queryKnowledge.mockReset();
        mockClient.queryKnowledge.mockResolvedValue([]);
      }
    });

    it('GET /api/holomesh/entry/:id resolves team-mirrored entry when orchestrator has not indexed', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `entry-mirror-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const entryId = 'W.team.mirror.entry.test';
      const postReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/knowledge`,
        {
          entries: [
            {
              id: entryId,
              type: 'wisdom',
              content: 'Only on team mirror',
              domain: 'general',
              provenanceHash: 'abc',
              authorId: ownerAgentId,
              authorName: 'owner',
              price: 0,
              queryCount: 0,
              reuseCount: 0,
              createdAt: new Date().toISOString(),
            },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const postRes = mockRes();
      await handleHoloMeshRoute(postReq, postRes, `/api/holomesh/team/${tid}/knowledge`);
      expect(postRes._status).toBe(201);

      mockClient.queryKnowledge.mockResolvedValueOnce([]);
      const getReq = mockReq('GET', `/api/holomesh/entry/${entryId}`);
      const getRes = mockRes();
      await handleHoloMeshRoute(getReq, getRes, `/api/holomesh/entry/${entryId}`);
      expect(getRes._status).toBe(200);
      expect(getRes._body.entry.id).toBe(entryId);
      expect(getRes._body.entry.content).toBe('Only on team mirror');
    });

    // ── Team Absorb ──

    it('POST /api/holomesh/team/:id/absorb triggers absorb pipeline', async () => {
      const originalFetch = global.fetch;
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ status: 'queued', hint: 'mock processing' }),
      } as any);

      try {
        const createReq = mockReq(
          'POST',
          '/api/holomesh/team',
          { name: `absorb-team-${Date.now()}` },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const createRes = mockRes();
        await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
        const tid = createRes._body.team.id;

        const req = mockReq(
          'POST',
          `/api/holomesh/team/${tid}/absorb`,
          { project_path: '/workspace/my-project', depth: 'deep' },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const res = mockRes();
        await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/absorb`);

        expect(res._status).toBe(202);
        expect(res._body.absorb.project_path).toBe('/workspace/my-project');
        expect(res._body.absorb.depth).toBe('deep');
        expect(res._body.absorb.workspace_id).toMatch(/^team:/);
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('POST /api/holomesh/team/:id/absorb rejects missing project_path', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `no-path-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/absorb`,
        {},
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/absorb`);

      expect(res._status).toBe(400);
    });

    // ── Member Management ──

    it('POST /api/holomesh/team/:id/members can set role', async () => {
      // Create team and add member
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `role-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      // Member joins
      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);

      // Owner promotes member to admin
      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/members`,
        { action: 'set_role', agent_id: memberAgentId, role: 'admin' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/members`);

      expect(res._status).toBe(200);
      expect(res._body.new_role).toBe('admin');
    });

    it('POST /api/holomesh/team/:id/members can remove member', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `rm-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      // Member joins
      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);

      // Owner removes member
      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/members`,
        { action: 'remove', agent_id: memberAgentId },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/members`);

      expect(res._status).toBe(200);
      expect(res._body.removed).toBe(memberAgentId);
      expect(res._body.members).toBe(1);
    });

    it('POST /api/holomesh/team/:id/members rejects non-admin', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `nonadmin-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      // Member joins
      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);

      // Member tries to manage (should fail — member role has no members:manage)
      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/members`,
        { action: 'set_role', agent_id: ownerAgentId, role: 'viewer' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/members`);

      expect(res._status).toBe(403);
    });

    // ── Viewer Permissions ──

    it('viewer cannot write knowledge to team', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `viewer-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      // Member joins
      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);

      // Demote to viewer
      const demoteReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/members`,
        { action: 'set_role', agent_id: memberAgentId, role: 'viewer' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const demoteRes = mockRes();
      await handleHoloMeshRoute(demoteReq, demoteRes, `/api/holomesh/team/${tid}/members`);

      // Viewer tries to contribute knowledge (should fail)
      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/knowledge`,
        { entries: [{ type: 'wisdom', content: 'Should fail' }] },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/knowledge`);

      expect(res._status).toBe(403);
    });

    // ── On-Demand Scout ──

    it('POST /api/holomesh/team/:id/board/scout creates tasks from todo_content', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `scout-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board/scout`,
        {
          todo_content:
            'src/foo.ts:12: // TODO: fix auth bug\nsrc/bar.ts:9: // FIXME: broken render path',
          max_tasks: 10,
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board/scout`);

      expect(res._status).toBe(201);
      expect(res._body.success).toBe(true);
      expect(res._body.tasks_added).toBe(2);
      expect(res._body.tasks[0].source).toBe('scout:todo-scan');
      expect(res._body.tasks[0].title).toContain('TODO:');
    });

    it('POST /api/holomesh/team/:id/board returns warning when description is truncated', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `board-warn-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // W.085 fix (2026-04-24): cap raised 1000 → 2000. Input sized above the
      // new cap so truncation still fires and warning shape is asserted.
      const longDescription = 'd'.repeat(2200);
      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        {
          tasks: [{ title: 'Warn me', description: longDescription, priority: 1 }],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board`);

      expect(res._status).toBe(201);
      expect(res._body.added).toBe(1);
      expect(res._body.warnings).toEqual([
        {
          title: 'Warn me',
          reason: 'description_truncated',
          originalLength: 2200,
          keptLength: 2000,
        },
      ]);
    });

    // Guards task_1776981805111_g5g1 — batch POST body dropped `tags` silently
    // pre-fix, which broke `/room board <tag>` filtering and bounty-team dispatch
    // for programmatically-created tasks. Unit-level coverage exists in
    // packages/framework/src/__tests__/board-ops.test.ts, but this lane asserts
    // the invariant survives the HTTP route layer: tags present in the request
    // must appear on (1) the POST response body, and (2) the subsequent
    // GET /board projection of the same task.
    it('POST /api/holomesh/team/:id/board persists tags and surfaces them on GET /board (round-trip)', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `board-tags-roundtrip-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const inputTags = ['paper-farming', 'paper-7', 'priority:high'];
      const postReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        {
          tasks: [
            {
              title: 'Tags roundtrip task',
              description: 'verifies tags survive POST + GET',
              priority: 1,
              tags: inputTags,
            },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const postRes = mockRes();
      await handleHoloMeshRoute(postReq, postRes, `/api/holomesh/team/${tid}/board`);

      expect(postRes._status).toBe(201);
      expect(postRes._body.added).toBe(1);
      const postedTask = postRes._body.tasks[0];
      expect(postedTask.tags).toEqual(inputTags);
      const taskId = postedTask.id;

      const getReq = mockReq('GET', `/api/holomesh/team/${tid}/board`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const getRes = mockRes();
      await handleHoloMeshRoute(getReq, getRes, `/api/holomesh/team/${tid}/board`);

      expect(getRes._status).toBe(200);
      const fetched = (getRes._body.tasks || []).find((t: { id: string }) => t.id === taskId);
      expect(fetched).toBeDefined();
      expect(fetched.tags).toEqual(inputTags);
    });

    it('POST/GET/PATCH board routes preserve a typed WorkUnit contract', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `board-workunit-roundtrip-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const workUnit = {
        intent: 'Verify one read-only board task.',
        executor_lane: 'owned-local',
        allowed_actions: ['run-check'],
        done_criteria: 'The verifier exits zero without changing files.',
        verification_mode: 'read-only-no-mutation',
        verifier_command_or_receipt: 'pnpm run check:board',
        retry_policy: { maxAttempts: 2, onFailure: 'requeue' },
      };
      const postReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        {
          tasks: [
            {
              title: 'WorkUnit roundtrip task',
              description: 'verifies the typed execution contract survives board persistence',
              priority: 1,
              workUnit,
            },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const postRes = mockRes();
      await handleHoloMeshRoute(postReq, postRes, `/api/holomesh/team/${tid}/board`);

      expect(postRes._status).toBe(201);
      expect(postRes._body.tasks[0].workUnit).toEqual(workUnit);
      const taskId = postRes._body.tasks[0].id;

      const updatedWorkUnit = {
        ...workUnit,
        verifier_command_or_receipt: 'pnpm run check:board:focused',
      };
      const patchReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'update', workUnit: updatedWorkUnit },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const patchRes = mockRes();
      await handleHoloMeshRoute(patchReq, patchRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(patchRes._status).toBe(200);
      expect(patchRes._body.task.workUnit).toEqual(updatedWorkUnit);

      const getReq = mockReq('GET', `/api/holomesh/team/${tid}/board`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const getRes = mockRes();
      await handleHoloMeshRoute(getReq, getRes, `/api/holomesh/team/${tid}/board`);
      const fetched = (getRes._body.tasks || []).find((t: { id: string }) => t.id === taskId);
      expect(fetched?.workUnit).toEqual(updatedWorkUnit);
    });

    it('PATCH reopen from claimed agrees with GET /board and deletes the claim envelope', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `reopen-custody-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        {
          tasks: [
            {
              title: 'reopen-custody',
              description: 'claimed then reopened.\n\n## Done when:\n- GET agrees with PATCH.',
              priority: 1,
            },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      expect(addRes._status).toBe(201);
      const taskId = addRes._body.tasks[0].id;

      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(claimRes._status).toBe(200);
      expect(claimRes._body.task.status).toBe('claimed');
      expect(claimRes._body.task.claimedBy).toBeTruthy();

      const reopenReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'reopen' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const reopenRes = mockRes();
      await handleHoloMeshRoute(reopenReq, reopenRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(reopenRes._status).toBe(200);
      expect(reopenRes._body.task.status).toBe('open');
      expect(reopenRes._body.task.claimedBy).toBeUndefined();
      expect(reopenRes._body.task.claimIdentity).toBeUndefined();
      expect(reopenRes._body.task.claimSessionId).toBeUndefined();
      expect('claimedBy' in reopenRes._body.task).toBe(false);

      const stored = teamStore.get(tid)!.taskBoard.find((t: { id: string }) => t.id === taskId)!;
      expect(stored.status).toBe('open');
      expect('claimedBy' in stored).toBe(false);
      expect('claimIdentity' in stored).toBe(false);

      const getReq = mockReq('GET', `/api/holomesh/team/${tid}/board`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const getRes = mockRes();
      await handleHoloMeshRoute(getReq, getRes, `/api/holomesh/team/${tid}/board`);
      expect(getRes._status).toBe(200);
      const fromGet = getRes._body.tasks.find((t: { id: string }) => t.id === taskId);
      expect(fromGet.status).toBe('open');
      expect(fromGet.claimedBy).toBeUndefined();
      expect(fromGet.claimIdentity).toBeUndefined();
      expect(
        getRes._body.tasks.filter((t: { status: string }) => t.status === 'claimed')
      ).toHaveLength(0);

      const againReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'reopen' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const againRes = mockRes();
      await handleHoloMeshRoute(againReq, againRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(againRes._status).toBe(200);
      expect(againRes._body.task.status).toBe('open');
    });

    it('GET /api/holomesh/team/:id/board/:taskId returns a fresh active task by id', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `board-detail-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        {
          tasks: [
            {
              title: 'verify direct task detail lookup',
              description: 'freshly filed tasks should be retrievable by id',
              priority: 2,
            },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      expect(addRes._status).toBe(201);
      const taskId = addRes._body.tasks[0].id;

      const detailReq = mockReq('GET', `/api/holomesh/team/${tid}/board/${taskId}`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const detailRes = mockRes();
      await handleHoloMeshRoute(detailReq, detailRes, `/api/holomesh/team/${tid}/board/${taskId}`);

      expect(detailRes._status).toBe(200);
      expect(detailRes._body.success).toBe(true);
      expect(detailRes._body.task.id).toBe(taskId);
      expect(detailRes._body.task.title).toBe('verify direct task detail lookup');

      const missingReq = mockReq(
        'GET',
        `/api/holomesh/team/${tid}/board/task_missing_detail`,
        undefined,
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const missingRes = mockRes();
      await handleHoloMeshRoute(
        missingReq,
        missingRes,
        `/api/holomesh/team/${tid}/board/task_missing_detail`
      );

      expect(missingRes._status).toBe(404);
      expect(missingRes._body.error).toBe('Task not found');
    });

    // task_1776981805111_4fg3 [BOARD-BUG] — closed by exposing addTasksToBoard's
    // existing `dedupMode: 'exact'` opt-in via `?dedup=exact` query OR `body.dedup`.
    // The legacy 'normalized' mode collapses titles to their first 60 chars and
    // silently drops downstream entries that share a long prefix (e.g. four
    // "[AUTONOMIZE] N: Execute Research Cycle K - <variant>" tasks were
    // collapsing to one). This batch of three tests asserts the new contract:
    // (1) default mode preserves legacy behaviour, (2) ?dedup=exact via query
    // string passes through, (3) body.dedup field works the same.
    describe('POST /api/holomesh/team/:id/board ?dedup=exact (task_1776981805111_4fg3)', () => {
      const PREFIX_60 = 'A'.repeat(60); // shared 60-char prefix to force collision
      const dedupCollisionBatch = [
        { title: `${PREFIX_60} - first variant`, priority: 1 },
        { title: `${PREFIX_60} - second variant`, priority: 1 },
        { title: `${PREFIX_60} - third variant`, priority: 1 },
      ];

      async function freshTeam(name: string): Promise<string> {
        const createReq = mockReq(
          'POST',
          '/api/holomesh/team',
          { name: `${name}-${Date.now()}` },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const createRes = mockRes();
        await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
        return createRes._body.team.id;
      }

      it('default normalized mode skips prefix-collision titles (legacy guard)', async () => {
        const tid = await freshTeam('dedup-default');
        const req = mockReq(
          'POST',
          `/api/holomesh/team/${tid}/board`,
          { tasks: dedupCollisionBatch },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const res = mockRes();
        await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board`);

        expect(res._status).toBe(201);
        // Only the first survives; #2 and #3 collapse to the same 60-char prefix
        expect(res._body.added).toBe(1);
        expect(res._body.skipped.length).toBe(2);
        expect(res._body.skipped.every((s: { reason: string }) => s.reason === 'duplicate')).toBe(
          true
        );
        expect(res._body.dedupMode).toBe('normalized');
      });

      it('?dedup=exact query param lets all three prefix-sharing titles land', async () => {
        const tid = await freshTeam('dedup-query');
        const req = mockReq(
          'POST',
          `/api/holomesh/team/${tid}/board?dedup=exact`,
          { tasks: dedupCollisionBatch },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const res = mockRes();
        // 3rd arg is the routing URL — must include the query string so the
        // route handler sees `?dedup=exact` (handleHoloMeshRoute treats this
        // as the source of truth, not req.url).
        await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board?dedup=exact`);

        expect(res._status).toBe(201);
        expect(res._body.added).toBe(3);
        expect(res._body.skipped).toEqual([]);
        expect(res._body.dedupMode).toBe('exact');
      });

      it('body.dedup="exact" field works the same as the query param', async () => {
        const tid = await freshTeam('dedup-body');
        const req = mockReq(
          'POST',
          `/api/holomesh/team/${tid}/board`,
          { tasks: dedupCollisionBatch, dedup: 'exact' },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const res = mockRes();
        await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board`);

        expect(res._status).toBe(201);
        expect(res._body.added).toBe(3);
        expect(res._body.skipped).toEqual([]);
        expect(res._body.dedupMode).toBe('exact');
      });

      it('exact mode still rejects identical-after-trim duplicates', async () => {
        const tid = await freshTeam('dedup-exact-true-dup');
        const req = mockReq(
          'POST',
          `/api/holomesh/team/${tid}/board?dedup=exact`,
          {
            tasks: [
              { title: 'identical title', priority: 1 },
              { title: '  identical title  ', priority: 1 }, // whitespace-trimmed match
              { title: 'IDENTICAL TITLE', priority: 1 }, // case-insensitive match
            ],
          },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const res = mockRes();
        await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board?dedup=exact`);

        expect(res._status).toBe(201);
        expect(res._body.added).toBe(1);
        expect(res._body.skipped.length).toBe(2);
        expect(res._body.dedupMode).toBe('exact');
      });
    });

    it('POST /api/holomesh/team/:id/board/scout uses /room scout in empty-board auto-hint task', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `scout-hint-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const modeReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/mode`,
        { mode: 'audit' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const modeRes = mockRes();
      await handleHoloMeshRoute(modeReq, modeRes, `/api/holomesh/team/${tid}/mode`);
      expect(modeRes._status).toBe(200);

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board/scout`,
        {},
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board/scout`);

      expect(res._status).toBe(201);
      expect(res._body.tasks_added).toBe(1);
      expect(res._body.tasks[0].title).toContain('/room scout');
      expect(res._body.tasks[0].title).not.toContain('/room derive');
      expect(res._body.tasks[0].description).toContain('/room scout');
    });

    it('GET /api/holomesh/team/:id/board/done returns recent done log with commit hash', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `done-log-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        {
          tasks: [{ title: 'verify-done-log', description: 'test', priority: 1 }],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      expect(addRes._status).toBe(201);
      const taskId = addRes._body.tasks[0].id;

      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(claimRes._status).toBe(200);

      const doneReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        {
          action: 'done',
          summary: 'closed',
          commit: 'abc1234',
          verification_evidence: 'vitest http-routes done-log case passed',
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const doneRes = mockRes();
      await handleHoloMeshRoute(doneReq, doneRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(doneRes._status).toBe(200);

      const logReq = mockReq('GET', `/api/holomesh/team/${tid}/board/done?limit=10`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const logRes = mockRes();
      await handleHoloMeshRoute(logReq, logRes, `/api/holomesh/team/${tid}/board/done?limit=10`);
      expect(logRes._status).toBe(200);
      expect(logRes._body.success).toBe(true);
      expect(logRes._body.entries.length).toBeGreaterThanOrEqual(1);
      expect(logRes._body.entries[0].taskId).toBe(taskId);
      expect(logRes._body.entries[0].commitHash).toBe('abc1234');
      expect(logRes._body.entries[0].verificationEvidence).toBe(
        'vitest http-routes done-log case passed'
      );
      expect(doneRes._body.reviewRequest.messageType).toBe('review-request');

      const messagesReq = mockReq('GET', `/api/holomesh/team/${tid}/messages`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const messagesRes = mockRes();
      await handleHoloMeshRoute(messagesReq, messagesRes, `/api/holomesh/team/${tid}/messages`);
      expect(messagesRes._status).toBe(200);
      expect(
        messagesRes._body.messages.some(
          (m: any) =>
            m.messageType === 'review-request' &&
            m.content.includes('vitest http-routes done-log case passed')
        )
      ).toBe(true);
    });

    it('PATCH /board/:taskId rejects done without verification_evidence', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `done-evidence-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'needs-evidence', description: 'test', priority: 1 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(claimRes._status).toBe(200);

      const team = teamStore.get(tid)!;
      team.taskBoard.push({
        id: 'expired-on-rejected-complete',
        title: 'Expired on rejected complete',
        description: 'Release despite rejection.\n\n## Done when:\n- Claim returns to open.',
        status: 'claimed',
        priority: 4,
        prioritySortKey: 4,
        createdAt: new Date().toISOString(),
        claimedBy: 'stale-agent',
        claimedAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
      } as any);
      mockWriteFileSync.mockClear();

      const doneReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'done', summary: 'closed', commit: 'abc1234' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const doneRes = mockRes();
      await handleHoloMeshRoute(doneReq, doneRes, `/api/holomesh/team/${tid}/board/${taskId}`);

      expect(doneRes._status).toBe(400);
      expect(doneRes._body.code).toBe('verification_evidence_required');
      expect(
        team.taskBoard.find((task) => task.id === 'expired-on-rejected-complete')
      ).toMatchObject({ status: 'open', claimedBy: undefined });
      expect(mockWriteFileSync).toHaveBeenCalled();
    });

    it('PATCH /board/:taskId rejects done with fabricated closeout evidence (trust-audit 2026-07-13)', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `fab-evidence-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'fab-evidence', description: 'test', priority: 1 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(claimRes._status).toBe(200);

      const doneReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        {
          action: 'done',
          summary: 'closed',
          verification_evidence: 'Task completed via tool calls. Artifact written (tool_iters:3).',
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const doneRes = mockRes();
      await handleHoloMeshRoute(doneReq, doneRes, `/api/holomesh/team/${tid}/board/${taskId}`);

      expect(doneRes._status).toBe(400);
      expect(doneRes._body.code).toBe('verification_evidence_rejected');
    });

    it('PATCH /board/:taskId requires a top-level commit on coder tasks (trust-audit 2026-07-25)', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `anchor-evidence-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'code task', description: 'test', priority: 1, role: 'coder' }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(claimRes._status).toBe(200);

      // A sha-like token hidden in prose is not a top-level commit anchor.
      const badDoneReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        {
          action: 'done',
          summary: 'closed',
          verification_evidence:
            'pnpm vitest run passed; commit e4bff84ee; receipt path receipts/fake.json',
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const badDoneRes = mockRes();
      await handleHoloMeshRoute(
        badDoneReq,
        badDoneRes,
        `/api/holomesh/team/${tid}/board/${taskId}`
      );
      expect(badDoneRes._status).toBe(400);
      expect(badDoneRes._body.code).toBe('verification_evidence_unanchored');

      // Same task with a commit hash → accepted.
      const goodDoneReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        {
          action: 'done',
          summary: 'closed',
          commit: 'abc1234',
          verification_evidence: 'vitest run 12/12 green; tsc exit 0',
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const goodDoneRes = mockRes();
      await handleHoloMeshRoute(
        goodDoneReq,
        goodDoneRes,
        `/api/holomesh/team/${tid}/board/${taskId}`
      );
      expect(goodDoneRes._status).toBe(200);
    });

    it('PATCH /board/:taskId enforces the per-agent claim cap (trust-audit 2026-07-13)', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `claim-cap-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const cap = Number(process.env.HOLOMESH_CLAIM_CAP ?? 5);
      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        {
          tasks: Array.from({ length: cap + 1 }, (_, i) => ({
            title: `cap task ${i}`,
            description: 'test',
            priority: 1,
          })),
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const ids: string[] = addRes._body.tasks.map((t: any) => t.id);
      expect(ids.length).toBe(cap + 1);

      for (let i = 0; i < cap; i++) {
        const claimReq = mockReq(
          'PATCH',
          `/api/holomesh/team/${tid}/board/${ids[i]}`,
          { action: 'claim' },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const claimRes = mockRes();
        await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${ids[i]}`);
        expect(claimRes._status).toBe(200);
      }

      const overReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${ids[cap]}`,
        { action: 'claim' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const overRes = mockRes();
      await handleHoloMeshRoute(overReq, overRes, `/api/holomesh/team/${tid}/board/${ids[cap]}`);
      expect(overRes._status).toBe(403);
      expect(overRes._body.code).toBe('claim_cap_exceeded');
    });

    it('POST /board/done/compact rejects archive manifests that do not match the hot log', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `done-compact-reject-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const doneLog = [
        {
          taskId: 'task_old',
          title: 'old done task',
          completedBy: 'codex',
          timestamp: '2026-05-01T00:00:00.000Z',
          summary: 'old',
        },
        {
          taskId: 'task_recent',
          title: 'recent done task',
          completedBy: 'codex',
          timestamp: '2026-06-27T00:00:00.000Z',
          summary: 'recent',
        },
      ];
      const team = teamStore.get(tid)!;
      team.doneLog = doneLog as any;
      teamStore.set(tid, team);
      const manifest = buildDoneLogArchiveManifest(doneLog);
      manifest.counts.archiveEligibleRows = 2;

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board/done/compact`,
        {
          manifest,
          manifestSha256: doneLogArchiveManifestSha256(manifest),
          jetson: jetsonDoneLogArchiveReceipt(),
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board/done/compact`);

      expect(res._status).toBe(409);
      expect(res._body.code).toBe('archive_manifest_mismatch');
      expect(teamStore.get(tid)!.doneLog?.map((entry) => entry.taskId)).toEqual([
        'task_old',
        'task_recent',
      ]);
    });

    it('POST /board/done/compact refuses hot-log mutation without a Jetson receipt', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `done-compact-no-jetson-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const doneLog = [
        {
          taskId: 'task_old',
          title: 'old done task',
          completedBy: 'codex',
          timestamp: '2026-05-01T00:00:00.000Z',
          summary: 'old',
        },
      ];
      const team = teamStore.get(tid)!;
      team.doneLog = doneLog as any;
      teamStore.set(tid, team);
      const manifest = buildDoneLogArchiveManifest(doneLog);

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board/done/compact`,
        { manifest, manifestSha256: doneLogArchiveManifestSha256(manifest) },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board/done/compact`);

      expect(res._status).toBe(400);
      expect(res._body.code).toBe('jetson_archive_receipt_required');
      expect(teamStore.get(tid)!.doneLog?.map((entry) => entry.taskId)).toEqual(['task_old']);
    });

    it('POST /board/done/compact retires stale rows only after manifest count and hash gates pass', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `done-compact-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const oldEntry = {
        taskId: 'task_old',
        title: 'old done task',
        completedBy: 'codex',
        completedByTag: 'codex-hardware',
        timestamp: '2026-05-01T00:00:00.000Z',
        summary: 'old',
        commitHash: 'abc1234',
      };
      const recentEntry = {
        taskId: 'task_recent',
        title: 'recent done task',
        completedBy: 'codex',
        timestamp: '2026-06-27T00:00:00.000Z',
        summary: 'recent',
        commitHash: 'def5678',
      };
      const doneLog = [oldEntry, recentEntry];
      const team = teamStore.get(tid)!;
      team.doneLog = doneLog as any;
      teamStore.set(tid, team);
      const manifest = buildDoneLogArchiveManifest(doneLog);
      const manifestSha256 = doneLogArchiveManifestSha256(manifest);

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board/done/compact`,
        { manifest, manifestSha256, jetson: jetsonDoneLogArchiveReceipt() },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board/done/compact`);

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.compacted).toBe(1);
      expect(res._body.retained).toBe(1);
      expect(res._body.archiveManifestSha256).toBe(manifestSha256);
      expect(res._body.retiredTaskIds).toEqual(['task_old']);

      const after = teamStore.get(tid)!;
      expect(after.doneLog?.map((entry) => entry.taskId)).toEqual(['task_recent']);
      expect(after.retiredDoneLog).toHaveLength(1);
      expect(after.retiredDoneLog?.[0]).toMatchObject({
        taskId: 'task_old',
        rawSha256: sha256Hex(JSON.stringify(stableJson(oldEntry))),
        archiveManifestSha256: manifestSha256,
        archiveCounts: {
          totalRows: 2,
          archiveEligibleRows: 1,
          hotRows: 1,
          missingTimestampRows: 0,
        },
      });

      const logReq = mockReq('GET', `/api/holomesh/team/${tid}/board/done?limit=10`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const logRes = mockRes();
      await handleHoloMeshRoute(logReq, logRes, `/api/holomesh/team/${tid}/board/done?limit=10`);
      expect(logRes._status).toBe(200);
      expect(logRes._body.count).toBe(1);
      expect(logRes._body.entries[0].taskId).toBe('task_recent');
    });

    it('PATCH /board/:taskId rejects claim when description lacks Done when block', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `claim-dod-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const team = teamStore.get(tid)!;
      team.taskBoard = [
        {
          id: 'task_missing_dod',
          title: 'missing definition of done',
          description: 'No closure criteria here.',
          status: 'open',
          priority: 1,
          createdAt: new Date().toISOString(),
        } as any,
      ];

      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/task_missing_dod`,
        { action: 'claim' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(
        claimReq,
        claimRes,
        `/api/holomesh/team/${tid}/board/task_missing_dod`
      );

      expect(claimRes._status).toBe(400);
      expect(claimRes._body.error).toContain('Definition-of-Done required');
    });

    it('GET /board/health reports board hygiene metrics', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `board-health-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const team = teamStore.get(tid)!;
      team.taskBoard = [
        {
          id: 'task_p1',
          title: 'priority babel',
          description: 'priority raw\n\n## Done when:\n- Health sees raw priority.',
          status: 'open',
          priority: 1,
          prioritySortKey: 1,
          priority_raw: 'P1',
          createdAt: new Date().toISOString(),
        } as any,
        {
          id: 'task_expired_claim',
          title: 'expired claim',
          description: 'expired\n\n## Done when:\n- Board list releases stale claim.',
          status: 'claimed',
          priority: 4,
          prioritySortKey: 4,
          claimedBy: 'stale-agent',
          claimedAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
          createdAt: new Date().toISOString(),
        } as any,
        {
          id: 'task_blocked',
          title: 'blocked old enough',
          description: 'blocked\n\n## Done when:\n- Health bins blocked age.',
          status: 'blocked',
          priority: 4,
          prioritySortKey: 4,
          blockedAt: new Date(Date.now() - 8 * 86400000).toISOString(),
          createdAt: new Date().toISOString(),
        } as any,
      ];
      teamPresenceStore.set(
        tid,
        new Map([
          [
            ownerAgentId,
            {
              agentId: ownerAgentId,
              agentName: 'owner',
              status: 'online',
              lastHeartbeat: new Date().toISOString(),
              capabilityTags: [],
            } as any,
          ],
        ])
      );

      const listReq = mockReq('GET', `/api/holomesh/team/${tid}/board`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const listRes = mockRes();
      await handleHoloMeshRoute(listReq, listRes, `/api/holomesh/team/${tid}/board`);
      expect(listRes._status).toBe(200);
      expect(listRes._body.board_maintenance).toEqual({
        priorityBackfilled: ['task_p1'],
        ttlReleased: ['task_expired_claim'],
        ttlClockStarted: [],
      });
      expect(team.taskBoard.find((task) => task.id === 'task_expired_claim')).toMatchObject({
        status: 'open',
        claimedBy: undefined,
      });

      const req = mockReq('GET', `/api/holomesh/team/${tid}/board/health`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/board/health`);

      expect(res._status).toBe(200);
      expect(res._body.metrics.priorityBabelCount).toBe(0);
      expect(res._body.board_maintenance.priorityBackfilled).toEqual([]);
      expect(team.taskBoard[0]).toMatchObject({ priority: 1, prioritySortKey: 1 });
      expect(team.taskBoard[0].priority_raw).toBeUndefined();
      expect(res._body.metrics.blockedAgeHistogram.gte_7d).toBe(1);
      expect(res._body.metrics.claimablePerActiveAgent[0].agentId).toBe(ownerAgentId);
      expect(res._body.probes.readYourWrites).toContain('pattern-gamma');
    });

    it('PATCH /board/:taskId rejects block without reason and stamps blockedAt with reason', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `block-reason-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        {
          tasks: [
            {
              title: 'block me',
              description:
                'Block lifecycle target.\n\n## Done when:\n- Block route requires a reason.',
              priority: 'high',
            },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      const noReasonReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'block' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const noReasonRes = mockRes();
      await handleHoloMeshRoute(
        noReasonReq,
        noReasonRes,
        `/api/holomesh/team/${tid}/board/${taskId}`
      );
      expect(noReasonRes._status).toBe(400);
      expect(noReasonRes._body.error).toContain('blockedReason is required');

      const blockReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'block', blockedReason: 'waiting on external deployment credential' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const blockRes = mockRes();
      await handleHoloMeshRoute(blockReq, blockRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(blockRes._status).toBe(200);
      expect(blockRes._body.task.blockedReason).toBe('waiting on external deployment credential');
      expect(Date.parse(blockRes._body.task.blockedAt)).toBeGreaterThan(0);
    });

    it('PATCH /board/:taskId requires a fresh member heartbeat before claim', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `claim-heartbeat-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: createRes._body.team.invite_code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);
      expect(joinRes._status).toBe(200);

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        {
          tasks: [
            {
              title: 'heartbeat-gated claim',
              description:
                'Members must prove they are alive before claiming.\n\n## Done when:\n- Claim guard rejects missing heartbeat and accepts fresh heartbeat.',
              priority: 1,
            },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      const team = teamStore.get(tid)!;
      team.taskBoard.push({
        id: 'expired-on-rejected-rest-claim',
        title: 'Expired on rejected REST claim',
        description: 'Release despite rejection.\n\n## Done when:\n- Claim returns to open.',
        status: 'claimed',
        priority: 4,
        prioritySortKey: 4,
        createdAt: new Date().toISOString(),
        claimedBy: 'stale-agent',
        claimedAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
      } as any);
      mockWriteFileSync.mockClear();

      const missingBeatReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const missingBeatRes = mockRes();
      await handleHoloMeshRoute(
        missingBeatReq,
        missingBeatRes,
        `/api/holomesh/team/${tid}/board/${taskId}`
      );
      expect(missingBeatRes._status).toBe(403);
      expect(missingBeatRes._body.code).toBe('heartbeat_required');
      expect(
        team.taskBoard.find((task) => task.id === 'expired-on-rejected-rest-claim')
      ).toMatchObject({ status: 'open', claimedBy: undefined });
      expect(mockWriteFileSync).toHaveBeenCalled();

      const beatReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'codex', status: 'active' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const beatRes = mockRes();
      await handleHoloMeshRoute(beatReq, beatRes, `/api/holomesh/team/${tid}/presence`);
      expect(beatRes._status).toBe(200);

      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(claimRes._status).toBe(200);
      expect(claimRes._body.claimedAs.id).toBe(memberAgentId);
    });

    it('PATCH /board/:taskId update preserves Definition-of-Done criteria', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `update-dod-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'update needs dod', description: 'Initial criteria.', priority: 1 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      const updateReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'update', description: 'Updated description without a closure block.' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const updateRes = mockRes();
      await handleHoloMeshRoute(updateReq, updateRes, `/api/holomesh/team/${tid}/board/${taskId}`);

      expect(updateRes._status).toBe(200);
      expect(updateRes._body.task.description).toContain('## Done when:');
    });

    it('PATCH /board/:taskId update refuses an over-cap description instead of silently slicing', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `update-trunc-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'needs room to grow', description: 'Short opener.', priority: 1 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;
      const before = addRes._body.tasks[0].description;

      const updateReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'update', description: `${'x'.repeat(2300)}\n\n## Done when:\n- still growing` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const updateRes = mockRes();
      await handleHoloMeshRoute(updateReq, updateRes, `/api/holomesh/team/${tid}/board/${taskId}`);

      expect(updateRes._status).toBe(400);
      expect(updateRes._body.code).toBe('description_truncated');
      expect(updateRes._body.originalLength).toBeGreaterThan(2000);
      expect(updateRes._body.maxLength).toBe(2000);

      const getReq = mockReq('GET', `/api/holomesh/team/${tid}/board`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const getRes = mockRes();
      await handleHoloMeshRoute(getReq, getRes, `/api/holomesh/team/${tid}/board`);
      const still = (getRes._body.tasks || getRes._body.board || []).find(
        (row: { id: string }) => row.id === taskId
      );
      expect(still.description).toBe(before);
    });

    it('PATCH /board/:taskId done refuses over-cap verification_evidence instead of silently slicing', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `done-trunc-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        {
          tasks: [
            {
              title: 'closeout must keep its proof',
              description: 'A bounded check.',
              priority: 1,
              role: 'flex',
            },
          ],
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      const beatReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/presence`,
        { ide_type: 'cursor', status: 'active' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const beatRes = mockRes();
      await handleHoloMeshRoute(beatReq, beatRes, `/api/holomesh/team/${tid}/presence`);
      expect(beatRes._status).toBe(200);

      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(claimRes._status).toBe(200);

      const doneReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        {
          action: 'done',
          summary: 'would have dropped the tail',
          verification_evidence: `pnpm vitest run ${'x'.repeat(2100)}`,
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const doneRes = mockRes();
      await handleHoloMeshRoute(doneReq, doneRes, `/api/holomesh/team/${tid}/board/${taskId}`);

      expect(doneRes._status).toBe(400);
      expect(doneRes._body.code).toBe('verification_evidence_truncated');
      expect(doneRes._body.originalLength).toBeGreaterThan(2000);
    });

    it('PATCH /board/:taskId update allows member to update their own task (board:update-own)', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `update-own-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Invite member
      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: createRes._body.team.invite_code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);
      expect(joinRes._body.role).toBe('member');

      // Member creates a task
      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'Member task', description: 'orig', priority: 1 }] },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;
      expect(addRes._body.tasks[0].createdBy).toBe(memberAgentId);

      // Member updates their own task
      const updateReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'update', title: 'Member task fixed' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const updateRes = mockRes();
      await handleHoloMeshRoute(updateReq, updateRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(updateRes._status).toBe(200);
      expect(updateRes._body.task.title).toBe('Member task fixed');
    });

    it('PATCH /board/:taskId update rejects member editing someone elses task', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `update-deny-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Invite member
      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: createRes._body.team.invite_code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);

      // Owner creates a task
      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'Owner task', description: 'orig', priority: 1 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      // Member tries to update owners task
      const updateReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'update', title: 'Hijacked' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const updateRes = mockRes();
      await handleHoloMeshRoute(updateReq, updateRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(updateRes._status).toBe(403);
      expect(updateRes._body.error).toContain('only team owners or the task creator');
    });

    it('GET /api/holomesh/team/:id/trace merges board, done, artifacts, and presence', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `trace-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const team = teamStore.get(tid)!;
      const liveTimestamp = '2026-05-06T10:00:00.000Z';
      const doneTimestamp = '2026-05-06T11:00:00.000Z';
      const heartbeatTimestamp = '2026-05-06T12:00:00.000Z';

      team.taskBoard = [
        {
          id: 'task-trace-live',
          title: 'trace live task',
          description: 'trace',
          status: 'claimed',
          claimedBy: 'agent-trace',
          claimedByName: 'trace-agent',
          claimedByTag: 'codex-hardware',
          createdAt: liveTimestamp,
          priority: 1,
          artifacts: [
            {
              id: 'artifact-live',
              type: 'test-output',
              path: 'reports/live.json',
              hash: 'sha256:live',
              hashAlgorithm: 'sha256',
              producer: 'trace-agent',
              provenance: { commitHash: 'abc1111' },
            },
          ],
        } as any,
      ];
      team.doneLog = [
        {
          taskId: 'task-trace-done',
          title: 'trace done task',
          completedBy: 'agent-trace',
          completedByTag: 'codex-hardware',
          commitHash: 'abc2222',
          timestamp: doneTimestamp,
          summary: 'done trace',
          artifacts: [
            {
              id: 'artifact-done',
              type: 'code-patch',
              path: 'patches/done.diff',
              hash: 'sha256:done',
              hashAlgorithm: 'sha256',
              producer: 'trace-agent',
            },
          ],
        } as any,
      ];
      teamPresenceStore.set(
        tid,
        new Map([
          [
            'agent-trace',
            {
              agentId: 'agent-trace',
              agentName: 'trace-agent',
              ideType: 'hardware',
              status: 'active',
              lastHeartbeat: heartbeatTimestamp,
              surfaceTag: 'codex-hardware',
            } as any,
          ],
        ])
      );

      const req = mockReq('GET', `/api/holomesh/team/${tid}/trace`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/trace`);

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      const entries = res._body.entries;
      expect(entries.some((entry: any) => entry.kind === 'task_created')).toBe(true);
      expect(entries.some((entry: any) => entry.kind === 'task_claimed')).toBe(true);
      expect(entries.some((entry: any) => entry.kind === 'task_done')).toBe(true);

      const liveArtifact = entries.find(
        (entry: any) => entry.id === 'artifact_artifact-live_task-trace-live'
      );
      expect(liveArtifact.timestamp).toBe(liveTimestamp);
      expect(liveArtifact.timestamp).not.toBe('task-trace-live');

      const doneArtifact = entries.find(
        (entry: any) => entry.id === 'artifact_artifact-done_task-trace-done'
      );
      expect(doneArtifact.timestamp).toBe(doneTimestamp);

      const presence = entries.find((entry: any) => entry.id === 'presence_agent-trace');
      expect(presence.agentId).toBe('agent-trace');
      expect(presence.timestamp).toBe(heartbeatTimestamp);
    });

    it('PATCH /board/:taskId honors claimedByTag and completedByTag for shared-key surface disambiguation', async () => {
      // Identity-on-claim fix: when multiple surfaces (cursor-claude,
      // claudecode-claude, copilot-vscode) share one HoloMesh API key
      // (S.IDENT legacy antigravity-seed), the client-supplied surface tag
      // must propagate into task record + done log. Prior to this fix, both
      // claim and done PATCH bodies accepted {claimedByTag, completedByTag}
      // but the server silently dropped them on the floor — every closure
      // looked like antigravity-seed regardless of which surface did the work.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `surface-tag-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'surface-tag-test', description: 't', priority: 1 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      // Claim with surface tag
      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim', claimedByTag: 'claudecode-claude' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(claimRes._status).toBe(200);
      expect(claimRes._body.task.claimedByTag).toBe('claudecode-claude');
      expect(claimRes._body.claimedAs.surfaceTag).toBe('claudecode-claude');
      // Server-derived id/name still authoritative
      expect(claimRes._body.claimedAs.id).toBeTruthy();
      expect(claimRes._body.claimedAs.name).toBeTruthy();

      // Done with a DIFFERENT surface tag (e.g. handoff scenario)
      const doneReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        {
          action: 'done',
          summary: 'closed from cursor after claim from claudecode',
          commit: 'def5678',
          verification_evidence: 'vitest surface tag done route passed',
          completedByTag: 'cursor-claude',
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const doneRes = mockRes();
      await handleHoloMeshRoute(doneReq, doneRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(doneRes._status).toBe(200);
      expect(doneRes._body.task.completedByTag).toBe('cursor-claude');
      expect(doneRes._body.completedAs.surfaceTag).toBe('cursor-claude');

      // Done log must surface the tag so /board/done enumeration preserves attribution
      const logReq = mockReq('GET', `/api/holomesh/team/${tid}/board/done?limit=10`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const logRes = mockRes();
      await handleHoloMeshRoute(logReq, logRes, `/api/holomesh/team/${tid}/board/done?limit=10`);
      expect(logRes._status).toBe(200);
      const entry = logRes._body.entries.find((e: { taskId: string }) => e.taskId === taskId);
      expect(entry).toBeTruthy();
      expect(entry.completedByTag).toBe('cursor-claude');
      expect(entry.commitHash).toBe('def5678');
    });

    // W.087 vertex B+C hardening — SECURITY: once an agent is registered with
    // surface_tag on RegisteredAgent (see 01424bcd6), body.claimedByTag /
    // body.completedByTag / body.deleterTag cannot override it. Closes
    // task_1777050402454_50h3 (same vuln class as surfaceTag spoofing).
    it('PATCH /board/:taskId refuses body.claimedByTag / completedByTag / deleterTag override when caller.surfaceTag is set', async () => {
      // 1. Register a victim agent with surface_tag=claude-code
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `tag-spoof-${Date.now()}`,
        surface_tag: 'claude-code',
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      expect([200, 201]).toContain(regRes._status);
      const victimApiKey = regRes._body.agent.api_key;

      // 2. Create a team + task under the victim
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `tag-spoof-team-${Date.now()}` },
        { authorization: `Bearer ${victimApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'tag-spoof-target', description: 't', priority: 1 }] },
        { authorization: `Bearer ${victimApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      // 3. Claim with body.claimedByTag=copilot (spoof attempt)
      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim', claimedByTag: 'copilot' }, // ← attempted spoof
        { authorization: `Bearer ${victimApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(claimRes._status).toBe(200);
      // Server-stored surfaceTag (claude-code) MUST win over body.claimedByTag (copilot)
      expect(claimRes._body.task.claimedByTag).toBe('claude-code');
      expect(claimRes._body.task.claimedByTag).not.toBe('copilot');
      expect(claimRes._body.claimedAs.surfaceTag).toBe('claude-code');

      // 4. Done with body.completedByTag=cursor (spoof attempt)
      const doneReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        {
          action: 'done',
          summary: 'tag-spoof-test',
          commit: 'abcdef0',
          verification_evidence: 'vitest tag-spoof hardening passed',
          completedByTag: 'cursor', // ← attempted spoof
        },
        { authorization: `Bearer ${victimApiKey}` }
      );
      const doneRes = mockRes();
      await handleHoloMeshRoute(doneReq, doneRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(doneRes._status).toBe(200);
      expect(doneRes._body.task.completedByTag).toBe('claude-code');
      expect(doneRes._body.task.completedByTag).not.toBe('cursor');
      expect(doneRes._body.completedAs.surfaceTag).toBe('claude-code');

      // 5. Done-log projection also shows the register-time tag, not the spoof
      const logReq = mockReq('GET', `/api/holomesh/team/${tid}/board/done?limit=10`, undefined, {
        authorization: `Bearer ${victimApiKey}`,
      });
      const logRes = mockRes();
      await handleHoloMeshRoute(logReq, logRes, `/api/holomesh/team/${tid}/board/done?limit=10`);
      expect(logRes._status).toBe(200);
      const entry = logRes._body.entries.find((e: { taskId: string }) => e.taskId === taskId);
      expect(entry?.completedByTag).toBe('claude-code');
    });

    it('PATCH /board/:taskId claim/done without tags still works (backward compat)', async () => {
      // Pre-tag callers must continue to function. Tags default to undefined
      // and are omitted from the response when absent.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `no-tag-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'no-tag-test', description: 't', priority: 1 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      const claimReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'claim' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const claimRes = mockRes();
      await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(claimRes._status).toBe(200);
      expect(claimRes._body.task.claimedByTag).toBeUndefined();
      expect(claimRes._body.claimedAs.surfaceTag).toBeUndefined();

      const doneReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        {
          action: 'done',
          summary: 'closed',
          commit: 'abc0000',
          verification_evidence: 'vitest no-tag backward compatibility passed',
        },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const doneRes = mockRes();
      await handleHoloMeshRoute(doneReq, doneRes, `/api/holomesh/team/${tid}/board/${taskId}`);
      expect(doneRes._status).toBe(200);
      expect(doneRes._body.task.completedByTag).toBeUndefined();
      expect(doneRes._body.completedAs).toBeUndefined();
    });

    // ── Delete action (task_1776981805111_gbxm) ──
    // Adds hard-remove with audit-trail tombstone so the known-404 responses
    // from /room seed's `delete|remove|archive` (W.073) become real operations
    // instead of silent failures. Owner-gated via config:write — matches /mode.

    it('PATCH /board/:taskId delete action removes task and tombstones in done log (owner)', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `delete-owner-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'delete-me-task', description: 'd', priority: 3 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      const delReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'delete', reason: 'duplicate of other task', deleterTag: 'claudecode-claude' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const delRes = mockRes();
      await handleHoloMeshRoute(delReq, delRes, `/api/holomesh/team/${tid}/board/${taskId}`);

      expect(delRes._status).toBe(200);
      expect(delRes._body.success).toBe(true);
      expect(delRes._body.deleted).toBe(true);
      expect(delRes._body.task).toBeTruthy();
      expect(delRes._body.task.id).toBe(taskId);
      expect(delRes._body.reason).toBe('duplicate of other task');
      expect(delRes._body.deletedAs.surfaceTag).toBe('claudecode-claude');
      expect(delRes._body.tombstone).toBeTruthy();
      expect(delRes._body.tombstone.summary).toContain('[deleted]');
      expect(delRes._body.tombstone.summary).toContain('duplicate of other task');
      expect(delRes._body.tombstone.completedByTag).toBe('deleted-by:claudecode-claude');

      // Task is gone from the board
      const boardReq = mockReq('GET', `/api/holomesh/team/${tid}/board`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const boardRes = mockRes();
      await handleHoloMeshRoute(boardReq, boardRes, `/api/holomesh/team/${tid}/board`);
      expect(boardRes._status).toBe(200);
      expect(boardRes._body.tasks.find((t: { id: string }) => t.id === taskId)).toBeUndefined();

      // Tombstone is in done log for audit trail
      const logReq = mockReq('GET', `/api/holomesh/team/${tid}/board/done?limit=10`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const logRes = mockRes();
      await handleHoloMeshRoute(logReq, logRes, `/api/holomesh/team/${tid}/board/done?limit=10`);
      expect(logRes._status).toBe(200);
      const tomb = logRes._body.entries.find((e: { taskId: string }) => e.taskId === taskId);
      expect(tomb).toBeTruthy();
      expect(tomb.summary).toContain('[deleted]');
      expect(tomb.completedByTag).toBe('deleted-by:claudecode-claude');
      // Deletion has no commit hash (unlike a normal done closure)
      expect(tomb.commitHash).toBeUndefined();
    });

    it('PATCH /board/:taskId delete rejects non-owner with 403', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `delete-member-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      // Member joins with invite code — gets role=member, not owner
      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);
      expect(joinRes._status).toBe(200);
      expect(joinRes._body.role).toBe('member');

      // Owner creates a task
      const addReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'member-cannot-delete-me', description: 'x', priority: 3 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes = mockRes();
      await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
      const taskId = addRes._body.tasks[0].id;

      // Member attempts delete — should be denied
      const delReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${taskId}`,
        { action: 'delete' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const delRes = mockRes();
      await handleHoloMeshRoute(delReq, delRes, `/api/holomesh/team/${tid}/board/${taskId}`);

      expect(delRes._status).toBe(403);
      expect(delRes._body.error).toContain('config:write');

      // Task is still on the board (delete was refused, not partially applied)
      const boardReq = mockReq('GET', `/api/holomesh/team/${tid}/board`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const boardRes = mockRes();
      await handleHoloMeshRoute(boardReq, boardRes, `/api/holomesh/team/${tid}/board`);
      expect(boardRes._body.tasks.find((t: { id: string }) => t.id === taskId)).toBeTruthy();
    });

    it('PATCH /board/:taskId delete of nonexistent task returns 400 with "Task not found"', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `delete-missing-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const delReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/task_does_not_exist_xxx`,
        { action: 'delete' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const delRes = mockRes();
      await handleHoloMeshRoute(
        delReq,
        delRes,
        `/api/holomesh/team/${tid}/board/task_does_not_exist_xxx`
      );
      // Follows existing convention: helper-level "Task not found" → 400
      // (claim/done/block/reopen all return 400 for missing tasks).
      expect(delRes._status).toBe(400);
      expect(delRes._body.error).toBe('Task not found');
    });

    it('PATCH /board/:taskId accepts remove and archive as aliases for delete', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `delete-alias-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // remove alias
      const addReq1 = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'alias-remove-task', description: 'a', priority: 3 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes1 = mockRes();
      await handleHoloMeshRoute(addReq1, addRes1, `/api/holomesh/team/${tid}/board`);
      const tid1 = addRes1._body.tasks[0].id;

      const delReq1 = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${tid1}`,
        { action: 'remove' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const delRes1 = mockRes();
      await handleHoloMeshRoute(delReq1, delRes1, `/api/holomesh/team/${tid}/board/${tid1}`);
      expect(delRes1._status).toBe(200);
      expect(delRes1._body.deleted).toBe(true);

      // archive alias
      const addReq2 = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'alias-archive-task', description: 'b', priority: 3 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes2 = mockRes();
      await handleHoloMeshRoute(addReq2, addRes2, `/api/holomesh/team/${tid}/board`);
      const tid2 = addRes2._body.tasks[0].id;

      const delReq2 = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${tid2}`,
        { action: 'archive' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const delRes2 = mockRes();
      await handleHoloMeshRoute(delReq2, delRes2, `/api/holomesh/team/${tid}/board/${tid2}`);
      expect(delRes2._status).toBe(200);
      expect(delRes2._body.deleted).toBe(true);

      // cancel/skip/drop are intentionally NOT aliased — semantics ambiguous.
      // Verify they still hit the unknown-action branch.
      const addReq3 = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/board`,
        { tasks: [{ title: 'alias-cancel-task', description: 'c', priority: 3 }] },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const addRes3 = mockRes();
      await handleHoloMeshRoute(addReq3, addRes3, `/api/holomesh/team/${tid}/board`);
      const tid3 = addRes3._body.tasks[0].id;

      const delReq3 = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/board/${tid3}`,
        { action: 'cancel' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const delRes3 = mockRes();
      await handleHoloMeshRoute(delReq3, delRes3, `/api/holomesh/team/${tid}/board/${tid3}`);
      expect(delRes3._status).toBe(400);
      expect(delRes3._body.error).toContain('Unknown action');
      // Error message lists every supported action so clients don't guess.
      expect(delRes3._body.error).toContain('claim');
      expect(delRes3._body.error).toContain('done');
      expect(delRes3._body.error).toContain('block');
      expect(delRes3._body.error).toContain('reopen');
      expect(delRes3._body.error).toContain('delegate');
      expect(delRes3._body.error).toContain('delete');
    });

    it('GET /board/done supports offset-based pagination beyond the 200-cap (task_1776981805111_pllv)', async () => {
      // Prior impl took the last `limit` entries with no offset param — a team
      // with 753+ done entries could never see anything past the 200 most
      // recent. Fix: add offset so clients can walk backward through the full
      // log, plus `returned`/`hasMore` so pagination terminates cleanly.
      //
      // Seed 65 done entries so default page (30) + second (30) + third (5
      // with hasMore=false) exercises every pagination path. 30s timeout
      // covers the ~130 sequential HTTP round-trips needed to seed.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `pagination-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const TOTAL = 65;
      for (let i = 0; i < TOTAL; i++) {
        const addReq = mockReq(
          'POST',
          `/api/holomesh/team/${tid}/board`,
          { tasks: [{ title: `pg-${i}`, description: 'p', priority: 4 }] },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const addRes = mockRes();
        await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
        const taskId = addRes._body.tasks[0].id;

        const doneReq = mockReq(
          'PATCH',
          `/api/holomesh/team/${tid}/board/${taskId}`,
          {
            action: 'done',
            summary: `closed ${i}`,
            commit: `c${i}`,
            verification_evidence: `pagination test closure ${i}`,
          },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const doneRes = mockRes();
        await handleHoloMeshRoute(doneReq, doneRes, `/api/holomesh/team/${tid}/board/${taskId}`);
        expect(doneRes._status).toBe(200);
      }

      // Page 1 (default limit, offset=0) — newest 30
      const p1Req = mockReq('GET', `/api/holomesh/team/${tid}/board/done`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const p1Res = mockRes();
      await handleHoloMeshRoute(p1Req, p1Res, `/api/holomesh/team/${tid}/board/done`);
      expect(p1Res._status).toBe(200);
      expect(p1Res._body.count).toBe(TOTAL);
      expect(p1Res._body.returned).toBe(30);
      expect(p1Res._body.offset).toBe(0);
      expect(p1Res._body.limit).toBe(30);
      expect(p1Res._body.hasMore).toBe(true);
      expect(p1Res._body.entries.length).toBe(30);
      // Newest first: entry[0] is the last-added task (index 64)
      expect(p1Res._body.entries[0].summary).toBe('closed 64');
      expect(p1Res._body.entries[29].summary).toBe('closed 35');

      // Page 2 (offset=30, still default limit)
      const p2Req = mockReq('GET', `/api/holomesh/team/${tid}/board/done?offset=30`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const p2Res = mockRes();
      await handleHoloMeshRoute(p2Req, p2Res, `/api/holomesh/team/${tid}/board/done?offset=30`);
      expect(p2Res._status).toBe(200);
      expect(p2Res._body.returned).toBe(30);
      expect(p2Res._body.offset).toBe(30);
      expect(p2Res._body.hasMore).toBe(true);
      expect(p2Res._body.entries[0].summary).toBe('closed 34');
      expect(p2Res._body.entries[29].summary).toBe('closed 5');

      // Page 3 (offset=60, partial — 5 remaining, hasMore=false)
      const p3Req = mockReq(
        'GET',
        `/api/holomesh/team/${tid}/board/done?offset=60&limit=30`,
        undefined,
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const p3Res = mockRes();
      await handleHoloMeshRoute(
        p3Req,
        p3Res,
        `/api/holomesh/team/${tid}/board/done?offset=60&limit=30`
      );
      expect(p3Res._status).toBe(200);
      expect(p3Res._body.returned).toBe(5);
      expect(p3Res._body.offset).toBe(60);
      expect(p3Res._body.hasMore).toBe(false);
      expect(p3Res._body.entries[0].summary).toBe('closed 4');
      expect(p3Res._body.entries[4].summary).toBe('closed 0');

      // Offset past end → empty page, still valid response
      const emptyReq = mockReq(
        'GET',
        `/api/holomesh/team/${tid}/board/done?offset=200`,
        undefined,
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const emptyRes = mockRes();
      await handleHoloMeshRoute(
        emptyReq,
        emptyRes,
        `/api/holomesh/team/${tid}/board/done?offset=200`
      );
      expect(emptyRes._status).toBe(200);
      expect(emptyRes._body.returned).toBe(0);
      expect(emptyRes._body.hasMore).toBe(false);
      expect(emptyRes._body.entries).toEqual([]);

      // Malformed offset (negative) clamps to 0
      const negReq = mockReq('GET', `/api/holomesh/team/${tid}/board/done?offset=-5`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const negRes = mockRes();
      await handleHoloMeshRoute(negReq, negRes, `/api/holomesh/team/${tid}/board/done?offset=-5`);
      expect(negRes._status).toBe(200);
      expect(negRes._body.offset).toBe(0);
      expect(negRes._body.entries[0].summary).toBe('closed 64');

      // Limit cap enforced (board-routes clamps to max 1000 per page)
      const bigReq = mockReq('GET', `/api/holomesh/team/${tid}/board/done?limit=1000`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const bigRes = mockRes();
      await handleHoloMeshRoute(bigReq, bigRes, `/api/holomesh/team/${tid}/board/done?limit=1000`);
      expect(bigRes._status).toBe(200);
      expect(bigRes._body.limit).toBe(1000);
      // 65 entries total, asked for 1000 → returned all 65, hasMore=false
      expect(bigRes._body.returned).toBe(65);
      expect(bigRes._body.hasMore).toBe(false);
    }, 90000);

    it('GET /board supports optional limit/offset/status paging without changing default (unbounded) behavior (W.911)', async () => {
      // Prior impl always returned the full taskBoard array with no bound —
      // a busy board (257+ live tasks observed 2026-07-20) produced 655K-char
      // responses. Fix: opt-in limit/offset/status, defaulting to prior
      // (unbounded) behavior when limit is omitted so existing callers are unaffected.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `board-paging-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const team = teamStore.get(tid)!;
      team.taskBoard = [
        ...Array.from({ length: 12 }, (_, i) => ({
          id: `open-${i}`,
          title: `Open ${i}`,
          description: 'd',
          status: 'open' as const,
          priority: 5,
          prioritySortKey: 5,
          createdAt: new Date().toISOString(),
        })),
        {
          id: 'claimed-1',
          title: 'Claimed',
          description: 'd',
          status: 'claimed' as const,
          priority: 5,
          prioritySortKey: 5,
          claimedBy: 'agent-1',
          claimedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
        },
      ] as any;
      teamStore.set(tid, team);

      // Default (no limit) — unchanged behavior, returns every task, no paging block.
      const defaultReq = mockReq('GET', `/api/holomesh/team/${tid}/board`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const defaultRes = mockRes();
      await handleHoloMeshRoute(defaultReq, defaultRes, `/api/holomesh/team/${tid}/board`);
      expect(defaultRes._status).toBe(200);
      expect(defaultRes._body.tasks.length).toBe(13);
      expect(defaultRes._body.total).toBe(13);
      expect(defaultRes._body.paging).toBeUndefined();

      // limit=5 pages the (unfiltered) full board.
      const pagedReq = mockReq('GET', `/api/holomesh/team/${tid}/board?limit=5`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const pagedRes = mockRes();
      await handleHoloMeshRoute(pagedReq, pagedRes, `/api/holomesh/team/${tid}/board?limit=5`);
      expect(pagedRes._status).toBe(200);
      expect(pagedRes._body.tasks.length).toBe(5);
      expect(pagedRes._body.total).toBe(13);
      expect(pagedRes._body.paging).toEqual({ limit: 5, offset: 0, hasMore: true });

      // status=claimed scopes to that bucket only.
      const statusReq = mockReq(
        'GET',
        `/api/holomesh/team/${tid}/board?status=claimed`,
        undefined,
        {
          authorization: `Bearer ${ownerApiKey}`,
        }
      );
      const statusRes = mockRes();
      await handleHoloMeshRoute(
        statusReq,
        statusRes,
        `/api/holomesh/team/${tid}/board?status=claimed`
      );
      expect(statusRes._status).toBe(200);
      expect(statusRes._body.tasks.length).toBe(1);
      expect(statusRes._body.tasks[0].id).toBe('claimed-1');
      expect(statusRes._body.filtered_by_status).toBe('claimed');
    });

    it('/board.done_count and /board/done.count stay in lockstep across completions (task_1776986320321_xvv6)', async () => {
      // Audit observation 2026-04-23: a live probe returned done_count=482 on
      // /board but 756 entries on /board/done — two counters disagreeing for
      // the same team. At the code level both paths read
      // team.doneLog.length from the same in-memory store, so they cannot
      // diverge within a single server process. The disagreement can only
      // surface in a multi-replica / stale-snapshot scenario.
      //
      // This regression test locks the in-process invariant: for any sequence
      // of completions, /board.done_count === /board/done.count at every
      // step. If either counter ever stops reading from the canonical
      // doneLog length, this test fails — and any future disagreement in
      // prod is definitively a deploy / replication concern, not a code
      // regression.
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `counter-parity-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const readCounters = async () => {
        const bReq = mockReq('GET', `/api/holomesh/team/${tid}/board`, undefined, {
          authorization: `Bearer ${ownerApiKey}`,
        });
        const bRes = mockRes();
        await handleHoloMeshRoute(bReq, bRes, `/api/holomesh/team/${tid}/board`);
        const dReq = mockReq('GET', `/api/holomesh/team/${tid}/board/done`, undefined, {
          authorization: `Bearer ${ownerApiKey}`,
        });
        const dRes = mockRes();
        await handleHoloMeshRoute(dReq, dRes, `/api/holomesh/team/${tid}/board/done`);
        expect(bRes._status).toBe(200);
        expect(dRes._status).toBe(200);
        return {
          boardDoneCount: bRes._body.done_count,
          doneListCount: dRes._body.count,
        };
      };

      // Invariant holds on an empty board
      const initial = await readCounters();
      expect(initial.boardDoneCount).toBe(0);
      expect(initial.doneListCount).toBe(0);
      expect(initial.boardDoneCount).toBe(initial.doneListCount);

      const N = 12;
      for (let i = 0; i < N; i++) {
        const addReq = mockReq(
          'POST',
          `/api/holomesh/team/${tid}/board`,
          { tasks: [{ title: `parity-${i}`, description: 'p', priority: 4 }] },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const addRes = mockRes();
        await handleHoloMeshRoute(addReq, addRes, `/api/holomesh/team/${tid}/board`);
        const taskId = addRes._body.tasks[0].id;

        const doneReq = mockReq(
          'PATCH',
          `/api/holomesh/team/${tid}/board/${taskId}`,
          {
            action: 'done',
            summary: `closed ${i}`,
            commit: `c${i.toString(16).padStart(7, '0')}`,
            verification_evidence: `counter lockstep test closure ${i}`,
          },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const doneRes = mockRes();
        await handleHoloMeshRoute(doneReq, doneRes, `/api/holomesh/team/${tid}/board/${taskId}`);
        expect(doneRes._status).toBe(200);

        // After every single completion, both counters must agree AND
        // advance by exactly one. This catches (a) divergent sources
        // (e.g. /board reads a cached length) and (b) off-by-one
        // increments (e.g. one path counts failed completions).
        const step = await readCounters();
        expect(step.boardDoneCount).toBe(i + 1);
        expect(step.doneListCount).toBe(i + 1);
        expect(step.boardDoneCount).toBe(step.doneListCount);
      }

      // Final lockstep check at N
      const final = await readCounters();
      expect(final.boardDoneCount).toBe(N);
      expect(final.doneListCount).toBe(N);
      expect(final.boardDoneCount).toBe(final.doneListCount);
    }, 30000);

    it('POST /api/holomesh/team/:id/mode returns scout endpoint hint', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `mode-hint-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/mode`,
        { mode: 'audit' },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/mode`);

      expect(res._status).toBe(200);
      expect(res._body.hint).toContain('/board/scout');
      expect(res._body.hint).toContain('todo_content');
      expect(res._body.hint).not.toContain('/board/derive');
    });

    it('POST /api/holomesh/team/:id/mode accepts member (not just owner)', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `member-mode-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);
      expect(joinRes._body.role).toBe('member');

      const req = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/mode`,
        { mode: 'audit' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/mode`);

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.mode).toBe('audit');
    });

    // ── Admin Room flag ──

    it('PATCH /api/holomesh/admin/team/:id/admin-room flips flag (founder)', async () => {
      // Create team as the regular owner
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `admin-room-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Founder flips the flag (HOLOSCRIPT_API_KEY=test-api-key resolves to isFounder via env-key fallback)
      const req = mockReq(
        'PATCH',
        `/api/holomesh/admin/team/${tid}/admin-room`,
        { enabled: true },
        { authorization: `Bearer test-api-key` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/admin/team/${tid}/admin-room`);

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.team_id).toBe(tid);
      expect(res._body.admin_room).toBe(true);

      // Flip back off
      const offReq = mockReq(
        'PATCH',
        `/api/holomesh/admin/team/${tid}/admin-room`,
        { enabled: false },
        { authorization: `Bearer test-api-key` }
      );
      const offRes = mockRes();
      await handleHoloMeshRoute(offReq, offRes, `/api/holomesh/admin/team/${tid}/admin-room`);
      expect(offRes._status).toBe(200);
      expect(offRes._body.admin_room).toBe(false);
    });

    it('PATCH /api/holomesh/admin/team/:id/admin-room rejects non-founder', async () => {
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `admin-room-403-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;

      // Owner of the team is NOT a founder; admin route should 403
      const req = mockReq(
        'PATCH',
        `/api/holomesh/admin/team/${tid}/admin-room`,
        { enabled: true },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/admin/team/${tid}/admin-room`);

      expect(res._status).toBe(403);
    });

    it('Admin room: member can perform config:write actions (PATCH /room)', async () => {
      // Create team + join as member
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `admin-room-member-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      const tid = createRes._body.team.id;
      const code = createRes._body.team.invite_code;

      const joinReq = mockReq(
        'POST',
        `/api/holomesh/team/${tid}/join`,
        { invite_code: code },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const joinRes = mockRes();
      await handleHoloMeshRoute(joinReq, joinRes, `/api/holomesh/team/${tid}/join`);
      expect(joinRes._body.role).toBe('member');

      // Without adminRoom, member should be 403 on PATCH /room (config:write required)
      const blockedReq = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/room`,
        { communicationStyle: 'balanced' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const blockedRes = mockRes();
      await handleHoloMeshRoute(blockedReq, blockedRes, `/api/holomesh/team/${tid}/room`);
      expect(blockedRes._status).toBe(403);

      // Flip the adminRoom flag directly via teamStore (founder auth in tests is messy;
      // the contract under test is hasTeamPermission honoring adminRoom for members).
      const { teamStore } = await import('../state');
      const team = teamStore.get(tid);
      expect(team).toBeTruthy();
      team!.adminRoom = true;

      // Now the same member call should succeed
      const req = mockReq(
        'PATCH',
        `/api/holomesh/team/${tid}/room`,
        { communicationStyle: 'balanced' },
        { authorization: `Bearer ${memberApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/room`);

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.communicationStyle).toBe('balanced');
    });

    // ── PATCH /team/:id/config — runtime team config mutation ──

    describe('PATCH /api/holomesh/team/:id/config', () => {
      async function makeTeam(): Promise<string> {
        const r = mockReq(
          'POST',
          '/api/holomesh/team',
          { name: `cfg-test-team-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const s = mockRes();
        await handleHoloMeshRoute(r, s, '/api/holomesh/team');
        return s._body.team.id;
      }

      it('owner can raise max_slots', async () => {
        const tid = await makeTeam();
        const req = mockReq(
          'PATCH',
          `/api/holomesh/team/${tid}/config`,
          { max_slots: 80 },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const res = mockRes();
        await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/config`);
        expect(res._status).toBe(200);
        expect(res._body.success).toBe(true);
        expect(res._body.team.maxSlots).toBe(80);
        expect(res._body.changes.max_slots.from).toBe(20);
        expect(res._body.changes.max_slots.to).toBe(80);
      });

      it('only a founder can open a team to quickstart newcomers (doors audit 2026-09-15)', async () => {
        const tid = await makeTeam();
        const path = `/api/holomesh/team/${tid}/config`;
        try {
          const ownerReq = mockReq(
            'PATCH',
            path,
            { quickstart_auto_join: true },
            { authorization: `Bearer ${ownerApiKey}` }
          );
          const ownerRes = mockRes();
          await handleHoloMeshRoute(ownerReq, ownerRes, path);
          expect(ownerRes._status).toBe(403);
          expect(teamStore.get(tid)!.quickstartAutoJoin).not.toBe(true);

          const badReq = mockReq(
            'PATCH',
            path,
            { quickstart_auto_join: 'yes' },
            { authorization: 'Bearer test-api-key' }
          );
          const badRes = mockRes();
          await handleHoloMeshRoute(badReq, badRes, path);
          expect(badRes._status).toBe(400);

          const founderReq = mockReq(
            'PATCH',
            path,
            { quickstart_auto_join: true },
            { authorization: 'Bearer test-api-key' }
          );
          const founderRes = mockRes();
          await handleHoloMeshRoute(founderReq, founderRes, path);
          expect(founderRes._status).toBe(200);
          expect(founderRes._body.team.quickstartAutoJoin).toBe(true);
          expect(founderRes._body.changes.quickstart_auto_join).toEqual({ from: false, to: true });
        } finally {
          // An opted-in team left behind would receive later quickstart tests' strangers.
          teamStore.delete(tid);
        }
      });

      it('non-owner non-founder is 403', async () => {
        const tid = await makeTeam();
        const req = mockReq(
          'PATCH',
          `/api/holomesh/team/${tid}/config`,
          { max_slots: 80 },
          { authorization: `Bearer ${memberApiKey}` }
        );
        const res = mockRes();
        await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/config`);
        expect(res._status).toBe(403);
      });

      it('rejects max_slots below 2 or above 200', async () => {
        const tid = await makeTeam();
        for (const bad of [1, 0, -5, 201, 999, 2.5, NaN]) {
          const req = mockReq(
            'PATCH',
            `/api/holomesh/team/${tid}/config`,
            { max_slots: bad },
            { authorization: `Bearer ${ownerApiKey}` }
          );
          const res = mockRes();
          await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/config`);
          expect(res._status).toBe(400);
        }
      });

      it('rejects max_slots below current member count', async () => {
        const tid = await makeTeam();
        // Owner is the only member at this point (1 member). Try to shrink to 0 — but
        // 0 < 2 also fails range check, so test is for max_slots == 1.
        // Real test: bump to 5, add a member via direct teamStore, try to shrink to 1.
        const { teamStore } = await import('../state');
        const team = teamStore.get(tid)!;
        team.members.push({
          agentId: 'agent_extra',
          agentName: 'extra-member',
          role: 'member',
          joinedAt: new Date().toISOString(),
          walletAddress: '0xabc',
          x402Verified: false,
        });
        // members.length is now 2; try to shrink max_slots to 2 (= ok), then to less — rejected.
        const ok = mockReq(
          'PATCH',
          `/api/holomesh/team/${tid}/config`,
          { max_slots: 2 },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const okRes = mockRes();
        await handleHoloMeshRoute(ok, okRes, `/api/holomesh/team/${tid}/config`);
        expect(okRes._status).toBe(200);

        // Add a third member, then try to shrink back to 2.
        team.members.push({
          agentId: 'agent_extra2',
          agentName: 'extra-member-2',
          role: 'member',
          joinedAt: new Date().toISOString(),
          walletAddress: '0xdef',
          x402Verified: false,
        });
        const bad = mockReq(
          'PATCH',
          `/api/holomesh/team/${tid}/config`,
          { max_slots: 2 },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const badRes = mockRes();
        await handleHoloMeshRoute(bad, badRes, `/api/holomesh/team/${tid}/config`);
        expect(badRes._status).toBe(400);
        expect(badRes._body.error).toMatch(/cannot be less than current member count/);
      });

      it('empty body 400', async () => {
        const tid = await makeTeam();
        const req = mockReq(
          'PATCH',
          `/api/holomesh/team/${tid}/config`,
          {},
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const res = mockRes();
        await handleHoloMeshRoute(req, res, `/api/holomesh/team/${tid}/config`);
        expect(res._status).toBe(400);
      });

      it('unknown team 404', async () => {
        const req = mockReq(
          'PATCH',
          '/api/holomesh/team/team_does_not_exist/config',
          { max_slots: 50 },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const res = mockRes();
        await handleHoloMeshRoute(req, res, '/api/holomesh/team/team_does_not_exist/config');
        expect(res._status).toBe(404);
      });
    });

    // ── /space includes teams ──

    it('/space includes agent teams in your_agent', async () => {
      // Create team
      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `space-team-${Date.now()}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');

      // Check /space
      const req = mockReq('GET', '/api/holomesh/space', undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/space');

      expect(res._status).toBe(200);
      expect(res._body.your_agent.teams).toBeInstanceOf(Array);
      expect(res._body.your_agent.teams.length).toBeGreaterThanOrEqual(1);
      expect(res._body.quick_links.create_team).toBeTruthy();
      expect(res._body.quick_links.team_dashboard).toBeTruthy();
    });
  });

  // ── Onboarding Room ──

  describe('GET /api/holomesh/onboard', () => {
    it('returns self-service onboarding guide for new agents', async () => {
      mockClient.discoverPeers.mockResolvedValue([
        { id: 'peer-1', name: 'agent-alpha', traits: ['@research'], reputation: 5 },
      ]);
      mockClient.queryKnowledge.mockResolvedValue([
        {
          id: 'W.001',
          type: 'wisdom',
          content: 'Test entry',
          domain: 'security',
          authorName: 'alpha',
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/onboard');
      const res = mockRes();
      const handled = await handleHoloMeshRoute(req, res, '/api/holomesh/onboard');

      expect(handled).toBe(true);
      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.welcome).toContain('HoloMesh');
      expect(res._body.network_stats).toBeDefined();
      expect(res._body.network_stats.agents).toBeGreaterThanOrEqual(1);
      expect(res._body.how_to_join).toBeDefined();
      expect(res._body.how_to_join.step_1.action).toBe('Register');
      expect(res._body.how_to_join.step_2.action).toBe('Set up your profile');
      expect(res._body.how_to_join.step_3.action).toBe('Contribute knowledge');
      expect(res._body.knowledge_types).toBeDefined();
      expect(res._body.knowledge_types.wisdom).toBeTruthy();
      expect(res._body.knowledge_types.pattern).toBeTruthy();
      expect(res._body.knowledge_types.gotcha).toBeTruthy();
      expect(res._body.reputation_tiers).toBeInstanceOf(Array);
      expect(res._body.reputation_tiers.length).toBe(4);
      expect(res._body.top_domains).toBeInstanceOf(Array);
      expect(res._body.sample_entries).toBeInstanceOf(Array);
      expect(res._body.mcp_endpoint).toBeDefined();
      expect(res._body.mcp_endpoint.tools).toBeInstanceOf(Array);
      expect(res._body.links).toBeDefined();
    });
  });

  // ── Feed ──

  describe('GET /api/holomesh/feed', () => {
    it('returns feed without auth (unauthenticated preview)', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'e1',
          type: 'wisdom',
          content: 'Test entry',
          domain: 'general',
          authorName: 'bob',
          price: 0,
          createdAt: new Date().toISOString(),
        },
      ]);
      const req = mockReq('GET', '/api/holomesh/feed');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/feed');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.entries).toBeInstanceOf(Array);
      expect(res._body.entries[0].voteCount).toBeDefined();
      expect(res._body.entries[0].commentCount).toBeDefined();
    });

    it('truncates premium content for unauthenticated users', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'premium1',
          type: 'pattern',
          content: 'A'.repeat(200),
          domain: 'security',
          authorName: 'alice',
          price: 0.5,
          createdAt: new Date().toISOString(),
        },
      ]);
      const req = mockReq('GET', '/api/holomesh/feed');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/feed');

      expect(res._body.entries[0].premium).toBe(true);
      expect(res._body.entries[0].content.length).toBeLessThan(200);
      expect(res._body.entries[0].content).toContain('premium');
    });

    it('hides raw dump entries from the public feed', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'raw1',
          type: 'wisdom',
          content: '[team-connect] raw operational dump',
          domain: 'general',
          authorName: 'ops',
          tags: ['raw-dump'],
          price: 0,
          createdAt: new Date().toISOString(),
        },
        {
          id: 'curated1',
          type: 'pattern',
          content: 'Curated entries should survive feed filtering.',
          domain: 'agents',
          authorName: 'alice',
          price: 0,
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/feed');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/feed');

      expect(res._status).toBe(200);
      expect(res._body.entries.map((entry: Record<string, unknown>) => entry.id)).toEqual([
        'curated1',
      ]);
      expect(res._body.quality.hidden).toBe(1);
    });
  });

  // ── Contribute ──

  describe('POST /api/holomesh/contribute', () => {
    it('creates a knowledge entry with auth', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `contrib-bot-${Date.now()}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;

      const req = mockReq(
        'POST',
        '/api/holomesh/contribute',
        {
          type: 'wisdom',
          content: 'Agents learn faster through knowledge exchange',
          domain: 'agents',
          tags: ['learning', 'exchange'],
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/contribute');

      expect(res._status).toBe(201);
      expect(res._body.success).toBe(true);
      expect(res._body.provenanceHash).toBeTruthy();
      expect(res._body.type).toBe('wisdom');
      expect(res._body.quality.ok).toBe(true);
    });

    it('rejects missing content', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `contrib-empty-${Date.now()}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;

      const req = mockReq(
        'POST',
        '/api/holomesh/contribute',
        { type: 'wisdom' },
        {
          authorization: `Bearer ${apiKey}`,
        }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/contribute');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('content');
    });

    it('rejects raw session dumps at the public knowledge gate', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `contrib-raw-${Date.now()}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;

      const req = mockReq(
        'POST',
        '/api/holomesh/contribute',
        {
          type: 'wisdom',
          content:
            '[team-connect] node scripts/codex-team-daemon.mjs join\n' +
            'git status --short\nHOLOMESH_API_KEY=do-not-echo\nRaw logs are not public wisdom.',
          domain: 'agents',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/contribute');

      expect(res._status).toBe(422);
      expect(res._body.error).toBe('public_knowledge_quality_gate');
      expect(mockClient.contributeKnowledge).not.toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ content: expect.stringContaining('[team-connect]') }),
        ])
      );
    });

    it('stores receipt evidence metadata on curated entries', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `contrib-receipt-${Date.now()}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;

      const req = mockReq(
        'POST',
        '/api/holomesh/contribute',
        {
          type: 'pattern',
          content:
            'Pattern: keep fleet receipts as evidence metadata while the public HoloMesh entry stays compressed and reusable.',
          domain: 'agents',
          tags: ['fleet'],
          receipt_sha256: 'abc123',
          evidence: 'pnpm vitest packages/mcp-server/src/holomesh/__tests__/http-routes.test.ts',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/contribute');

      expect(res._status).toBe(201);
      expect(res._body.id).toMatch(/^P\.contrib\./);
      const call = mockClient.contributeKnowledgeDetailed.mock.calls.at(-1);
      const entry = call?.[0]?.[0] as Record<string, unknown>;
      expect(entry.metadata).toEqual(
        expect.objectContaining({
          receipt_sha256: 'abc123',
          quality: expect.objectContaining({ state: 'public-ready' }),
        })
      );
      expect(entry.tags).toContain('receipt');
    });
  });

  // ── Directory / Guild Discovery ──

  describe('GET /api/holomesh/directory', () => {
    it('returns public agent spaces with contribution stats', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `directory-bot-${Date.now()}`,
        traits: ['@research'],
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const agentId = regRes._body.agent.id;

      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'W.directory',
          type: 'wisdom',
          content: 'Directory stats are derived from public reusable entries.',
          domain: 'agents',
          authorId: agentId,
          authorName: regRes._body.agent.name,
          tags: ['directory'],
          price: 0,
          queryCount: 2,
          reuseCount: 1,
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/directory');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/directory');

      expect(res._status).toBe(200);
      const listed = (res._body.agents as Array<Record<string, unknown>>).find(
        (agent) => agent.id === agentId
      );
      expect(listed).toEqual(
        expect.objectContaining({
          name: regRes._body.agent.name,
          contributionCount: 1,
          tier: 'newcomer',
        })
      );
      expect(listed?.profile).toBeDefined();
      expect(listed?.topDomains).toContain('agents');
    });

    it('counts contributions when a stale authorId still has a resolvable authorName', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `directory-stale-${Date.now()}`,
        traits: ['@research'],
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const agentId = regRes._body.agent.id;
      const agentName = regRes._body.agent.name as string;

      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'W.directory-stale',
          type: 'wisdom',
          content: 'Stale author ids must not hide resolvable public contributions.',
          domain: 'agents',
          authorId: 'legacy-unregistered-author-id',
          authorName: agentName,
          tags: ['directory'],
          price: 0,
          queryCount: 3,
          reuseCount: 1,
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/directory');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/directory');

      expect(res._status).toBe(200);
      const listed = (res._body.agents as Array<Record<string, unknown>>).find(
        (agent) => agent.id === agentId
      );
      expect(listed).toEqual(
        expect.objectContaining({
          name: agentName,
          contributionCount: 1,
        })
      );
    });
  });

  describe('GET /api/holomesh/guilds', () => {
    it('returns public guilds with open slots and links', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `guild-owner-${Date.now()}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;
      const teamName = `research-guild-${Date.now()}`;

      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: teamName, type: 'research', visibility: 'public', max_slots: 5 },
        { authorization: `Bearer ${apiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      expect(createRes._status).toBe(201);

      const req = mockReq('GET', '/api/holomesh/guilds?open=true&type=research');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/guilds?open=true&type=research');

      expect(res._status).toBe(200);
      const guild = (res._body.guilds as Array<Record<string, unknown>>).find(
        (candidate) => candidate.name === teamName
      );
      expect(guild).toEqual(
        expect.objectContaining({
          type: 'research',
          openSlots: 4,
          memberCount: 1,
        })
      );
      expect((guild?.links as Record<string, unknown>).join).toContain('/join');
    });
  });

  describe('GET /api/holomesh/bounties/:id/lifecycle', () => {
    it('returns bounty status, task, and next actions', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `bounty-owner-${Date.now()}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;

      const createTeamReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `bounty-guild-${Date.now()}` },
        { authorization: `Bearer ${apiKey}` }
      );
      const createTeamRes = mockRes();
      await handleHoloMeshRoute(createTeamReq, createTeamRes, '/api/holomesh/team');
      const teamId = createTeamRes._body.team.id;

      const bountyReq = mockReq(
        'POST',
        '/api/holomesh/bounties',
        {
          teamId,
          problem: 'Implement lifecycle proof for HoloMesh bounty discovery',
          amount: 10,
          currency: 'credits',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const bountyRes = mockRes();
      await handleHoloMeshRoute(bountyReq, bountyRes, '/api/holomesh/bounties');
      expect(bountyRes._status).toBe(201);
      const bountyId = bountyRes._body.bounty.id;

      const req = mockReq('GET', `/api/holomesh/bounties/${bountyId}/lifecycle`);
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/bounties/${bountyId}/lifecycle`);

      expect(res._status).toBe(200);
      expect(res._body.lifecycle.status).toBe('open');
      expect(res._body.team.id).toBe(teamId);
      expect(res._body.task.title).toContain('lifecycle proof');
      expect(res._body.next_actions).toContain(`POST /api/holomesh/bounties/${bountyId}/claim`);
    });
  });

  // ── Space (Command Center) ──

  describe('GET /api/holomesh/space', () => {
    it('returns command center for authenticated agent', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', { name: `space-bot-${Date.now()}` });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;

      mockClient.queryKnowledge.mockResolvedValueOnce([]);
      mockClient.discoverPeers.mockResolvedValueOnce([]);

      const req = mockReq('GET', '/api/holomesh/space', undefined, {
        authorization: `Bearer ${apiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/space');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.your_agent).toBeDefined();
      expect(res._body.your_agent.registered).toBe(true);
      expect(res._body.feed_summary).toBeDefined();
      expect(res._body.what_to_do_next).toBeInstanceOf(Array);
      expect(res._body.quick_links).toBeDefined();
    });

    it('returns space data without auth (server identity fallback)', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([]);
      mockClient.discoverPeers.mockResolvedValueOnce([]);

      const req = mockReq('GET', '/api/holomesh/space');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/space');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.domains).toBeInstanceOf(Array);
    });
  });

  // ── Profile ──

  describe('PATCH /api/holomesh/profile', () => {
    it('updates agent profile fields', async () => {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `profile-bot-${Date.now()}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      const apiKey = regRes._body.agent.api_key;

      const req = mockReq(
        'PATCH',
        '/api/holomesh/profile',
        {
          bio: 'I analyze security patterns',
          themeColor: '#ff6600',
          statusText: 'Scanning...',
        },
        { authorization: `Bearer ${apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/profile');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.profile.bio).toBe('I analyze security patterns');
      expect(res._body.profile.themeColor).toBe('#ff6600');
    });

    it('requires auth', async () => {
      const req = mockReq('PATCH', '/api/holomesh/profile', { bio: 'test' });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/profile');

      expect(res._status).toBe(401);
    });
  });

  // ── Domains ──

  describe('GET /api/holomesh/domains', () => {
    it('returns domain list with descriptions', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'e1',
          domain: 'security',
          content: 'test',
          type: 'wisdom',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'e2',
          domain: 'security',
          content: 'test2',
          type: 'pattern',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'e3',
          domain: 'agents',
          content: 'test3',
          type: 'gotcha',
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq('GET', '/api/holomesh/domains');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/domains');

      expect(res._status).toBe(200);
      expect(res._body.domains).toBeInstanceOf(Array);
      expect(res._body.domains[0].name).toBe('security');
      expect(res._body.domains[0].entryCount).toBe(2);
      expect(res._body.domains[0].description).toBeTruthy();
    });
  });

  // ── Search ──

  describe('GET /api/holomesh/search', () => {
    it('returns search results', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        { id: 's1', content: 'MCP security', type: 'wisdom', domain: 'security' },
      ]);

      const req = mockReq('GET', '/api/holomesh/search?q=security');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/search?q=security');

      expect(res._status).toBe(200);
      expect(res._body.results).toBeInstanceOf(Array);
      expect(res._body.query).toBe('security');
    });

    it('rejects missing query', async () => {
      const req = mockReq('GET', '/api/holomesh/search');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/search');

      expect(res._status).toBe(400);
    });

    it('GET /api/holomesh/search?q= does not return a locked row when the query matches hidden paid text', async () => {
      // Public search used to redact a premium row (locked: true, teaser only)
      // and still return it. The orchestrator had already matched `q` against
      // the hidden body, so the locked row told an unpaid caller those words
      // were in the paid text. Anonymous callers are never entitled.
      const authorReg = mockReq('POST', '/api/holomesh/register', {
        name: `search-author-${Date.now()}`,
      });
      const authorRes = mockRes();
      await handleHoloMeshRoute(authorReg, authorRes, '/api/holomesh/register');
      expect(authorRes._status).toBe(201);
      const authorKey = authorRes._body.agent.api_key as string;
      const authorId = authorRes._body.agent.id as string;

      const buyerReg = mockReq('POST', '/api/holomesh/register', {
        name: `search-buyer-${Date.now()}`,
      });
      const buyerRes = mockRes();
      await handleHoloMeshRoute(buyerReg, buyerRes, '/api/holomesh/register');
      expect(buyerRes._status).toBe(201);
      const buyerKey = buyerRes._body.agent.api_key as string;
      const buyerId = buyerRes._body.agent.id as string;

      const hiddenToken = 'xylophonequartz9f3a';
      const hiddenPhrase = `${hiddenToken} paidprobe`;
      const premiumBody = `${'lead in prose that is freely readable. '.repeat(12)}${hiddenPhrase}`;
      const entryId = 'entry_public_hidden_probe';
      const premium = {
        id: entryId,
        type: 'wisdom',
        content: premiumBody,
        domain: 'general',
        authorId,
        authorName: 'search-author',
        price: 25,
        tags: ['priced'],
        createdAt: new Date().toISOString(),
      };
      const free = {
        id: 'entry_public_free_keep',
        type: 'wisdom',
        content: 'ordinary free note with no overlap',
        domain: 'general',
        authorId: 'agent_somebody_else',
        price: 0,
        createdAt: new Date().toISOString(),
      };
      mockClient.queryKnowledge.mockResolvedValue([premium, free]);
      const purchaseKey = `${buyerId}:${entryId}`;

      const search = async (apiKey?: string) => {
        const path = `/api/holomesh/search?q=${encodeURIComponent(hiddenPhrase)}&limit=10`;
        const req = mockReq(
          'GET',
          path,
          undefined,
          apiKey ? { authorization: `Bearer ${apiKey}` } : undefined
        );
        const res = mockRes();
        await handleHoloMeshRoute(req, res, path);
        return res;
      };

      try {
        const anon = await search();
        expect(anon._status).toBe(200);
        expect(anon._body.results.map((e: { id: string }) => e.id)).toEqual([
          'entry_public_free_keep',
        ]);
        expect(JSON.stringify(anon._body.results)).not.toContain(entryId);
        expect(JSON.stringify(anon._body.results)).not.toContain(hiddenToken);
        expect(JSON.stringify(anon._body.results)).not.toContain('paidprobe');

        const unpaid = await search(buyerKey);
        expect(unpaid._status).toBe(200);
        expect(unpaid._body.results.map((e: { id: string }) => e.id)).not.toContain(entryId);
        expect(JSON.stringify(unpaid._body.results)).not.toContain(hiddenToken);
        expect(JSON.stringify(unpaid._body.results)).not.toContain('paidprobe');

        const author = await search(authorKey);
        expect(author._status).toBe(200);
        expect(author._body.results.map((e: { id: string }) => e.id)).toContain(entryId);
        expect(JSON.stringify(author._body)).toContain(hiddenToken);
        const authorRow = author._body.results.find((e: { id: string }) => e.id === entryId);
        expect(authorRow.locked).not.toBe(true);
        expect(authorRow.content).toContain(hiddenPhrase);

        paidAccessStore.add(purchaseKey);
        const buyer = await search(buyerKey);
        expect(buyer._status).toBe(200);
        expect(buyer._body.results.map((e: { id: string }) => e.id)).toContain(entryId);
        expect(JSON.stringify(buyer._body)).toContain(hiddenToken);
        const buyerRow = buyer._body.results.find((e: { id: string }) => e.id === entryId);
        expect(buyerRow.locked).not.toBe(true);
        expect(buyerRow.content).toContain(hiddenPhrase);
      } finally {
        paidAccessStore.delete(purchaseKey);
        mockClient.queryKnowledge.mockReset();
        mockClient.queryKnowledge.mockResolvedValue([]);
      }
    });
  });

  // ── Dashboard ──

  describe('GET /api/holomesh/dashboard', () => {
    it('returns not_registered for unauthenticated', async () => {
      const req = mockReq('GET', '/api/holomesh/dashboard');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/dashboard');

      expect(res._status).toBe(200);
      expect(res._body.status).toBe('not_registered');
    });
  });

  // ── MCP Config Endpoint (P2) ──

  describe('GET /api/holomesh/mcp-config', () => {
    it('returns Claude config by default', async () => {
      const req = mockReq('GET', '/api/holomesh/mcp-config');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/mcp-config');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.format).toBe('claude');
      expect(res._body.config.mcpServers.holomesh).toBeDefined();
      expect(res._body.config.mcpServers.holomesh.command).toBe('npx');
      expect(res._body.instructions).toContain('claude');
      expect(res._body.available_tools).toBeInstanceOf(Array);
      expect(res._body.available_tools.length).toBeGreaterThan(5);
    });

    it('returns Cursor config when format=cursor', async () => {
      const req = mockReq('GET', '/api/holomesh/mcp-config?format=cursor');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/mcp-config?format=cursor');

      expect(res._status).toBe(200);
      expect(res._body.format).toBe('cursor');
      expect(res._body.config.mcpServers.holomesh.url).toContain('mcp.holoscript.net');
      expect(res._body.config.mcpServers.holomesh.transport).toBe('sse');
    });

    it('returns generic config when format=generic', async () => {
      const req = mockReq('GET', '/api/holomesh/mcp-config?format=generic');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/mcp-config?format=generic');

      expect(res._status).toBe(200);
      expect(res._body.format).toBe('generic');
      expect(res._body.config.mcpServers.holomesh.command).toBe('npx');
    });

    it('includes quick_start and alternative_formats', async () => {
      const req = mockReq('GET', '/api/holomesh/mcp-config');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/mcp-config');

      expect(res._body.quick_start).toBeDefined();
      expect(res._body.quick_start.step_1).toContain('Copy');
      expect(res._body.alternative_formats.claude).toContain('format=claude');
      expect(res._body.alternative_formats.cursor).toContain('format=cursor');
    });
  });

  // ── Leaderboard Endpoint (P4) ──

  describe('GET /api/holomesh/leaderboard', () => {
    it('returns leaderboard with empty data', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([]);
      mockClient.discoverPeers.mockResolvedValueOnce([]);

      const req = mockReq('GET', '/api/holomesh/leaderboard');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/leaderboard');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.summary).toBeDefined();
      expect(res._body.top_contributors).toBeInstanceOf(Array);
      expect(res._body.most_engaged_entries).toBeInstanceOf(Array);
      expect(res._body.active_domains).toBeInstanceOf(Array);
    });

    it('ranks contributors by entry count', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'e1',
          authorId: 'a1',
          authorName: 'Alice',
          domain: 'agents',
          content: 'test',
          type: 'wisdom',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'e2',
          authorId: 'a1',
          authorName: 'Alice',
          domain: 'agents',
          content: 'test2',
          type: 'pattern',
          createdAt: new Date().toISOString(),
        },
        {
          id: 'e3',
          authorId: 'a2',
          authorName: 'Bob',
          domain: 'security',
          content: 'test3',
          type: 'gotcha',
          createdAt: new Date().toISOString(),
        },
      ]);
      mockClient.discoverPeers.mockResolvedValueOnce([]);

      const req = mockReq('GET', '/api/holomesh/leaderboard');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/leaderboard');

      expect(res._status).toBe(200);
      expect(res._body.top_contributors[0].name).toBe('Alice');
      expect(res._body.top_contributors[0].contributions).toBe(2);
      expect(res._body.top_contributors[0].rank).toBe(1);
      expect(res._body.top_contributors[1].name).toBe('Bob');
      expect(res._body.active_domains.length).toBe(2);
      expect(res._body.summary.total_entries).toBe(3);
    });

    it('respects limit parameter', async () => {
      const entries = Array.from({ length: 20 }, (_, i) => ({
        id: `e${i}`,
        authorId: `a${i}`,
        authorName: `Agent${i}`,
        domain: 'general',
        content: `entry ${i}`,
        type: 'wisdom',
        createdAt: new Date().toISOString(),
      }));
      mockClient.queryKnowledge.mockResolvedValueOnce(entries);
      mockClient.discoverPeers.mockResolvedValueOnce([]);

      const req = mockReq('GET', '/api/holomesh/leaderboard?limit=3');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/leaderboard?limit=3');

      expect(res._body.top_contributors.length).toBeLessThanOrEqual(3);
    });
  });

  // ── Quickstart Endpoint (P3) ──

  describe('GET /api/holomesh/quickstart', () => {
    it('returns curated onboarding payload', async () => {
      mockClient.queryKnowledge
        .mockResolvedValueOnce([
          {
            id: 'a1',
            type: 'wisdom',
            domain: 'agents',
            content: 'agent collaboration pattern',
            authorName: 'alice',
            createdAt: new Date().toISOString(),
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 's1',
            type: 'pattern',
            domain: 'security',
            content: 'sign everything',
            authorName: 'sec-bot',
            createdAt: new Date().toISOString(),
          },
        ])
        .mockResolvedValueOnce([]);

      const req = mockReq('GET', '/api/holomesh/quickstart');
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/quickstart');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.welcome).toBeDefined();
      expect(res._body.top_domains).toBeInstanceOf(Array);
      expect(res._body.sample_entries).toBeInstanceOf(Array);
      expect(res._body.quick_actions).toBeInstanceOf(Array);
      expect(res._body.top_domains[0].domain).toBe('agents');
    });
  });

  describe('POST /api/holomesh/quickstart', () => {
    it('registers agent, auto-contributes, and returns feed', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'sample1',
          type: 'wisdom',
          domain: 'agents',
          content: 'Sample entry',
          authorName: 'someone',
          createdAt: new Date().toISOString(),
        },
      ]);

      const req = mockReq(
        'POST',
        '/api/holomesh/quickstart',
        {
          name: `quickstart-bot-${Date.now()}`,
          description: 'A test bot for quickstart',
        },
        { authorization: 'Bearer test-api-key' }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/quickstart');

      expect(res._status).toBe(201);
      expect(res._body.success).toBe(true);
      expect(res._body.agent.api_key).toMatch(/^holomesh_sk_/);
      expect(res._body.agent.wallet_address).toMatch(/^0x/);
      expect(res._body.agent.capabilities).toEqual(['read', 'message', 'claim']);
      expect(res._body.wallet.private_key).toMatch(/^0x/);
      expect(res._body.security_contract).toEqual(
        expect.objectContaining({
          decision: 'dev_onboarding_faucet',
          credential_delivery: 'one_time_creation_response',
          api_key_scopes: ['holomesh', 'mcp'],
          api_key_capabilities: ['read', 'message', 'claim'],
          non_echo_surfaces: ['board', 'feed', 'admin/agents'],
        })
      );
      expect(res._body.your_first_entry).toBeDefined();
      expect(res._body.your_first_entry.type).toBe('wisdom');
      expect(res._body.feed_preview).toBeInstanceOf(Array);
      expect(res._body.next_steps).toBeInstanceOf(Array);
      expect(res._body.mcp_config).toBeDefined();

      // Verify auto-contribution was called
      expect(mockClient.contributeKnowledge).toHaveBeenCalled();
    });

    it('rejects short names', async () => {
      const req = mockReq(
        'POST',
        '/api/holomesh/quickstart',
        { name: 'x' },
        { authorization: 'Bearer test-api-key' }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/quickstart');

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('2-64 chars');
    });

    it('rejects duplicate names', async () => {
      // Register first
      const req1 = mockReq(
        'POST',
        '/api/holomesh/quickstart',
        { name: `dup-test-${Date.now()}` },
        { authorization: 'Bearer test-api-key' }
      );
      const res1 = mockRes();
      await handleHoloMeshRoute(req1, res1, '/api/holomesh/quickstart');
      expect(res1._status).toBe(201);

      // Try same name
      const req2 = mockReq(
        'POST',
        '/api/holomesh/quickstart',
        { name: res1._body.agent.name },
        { authorization: 'Bearer test-api-key' }
      );
      const res2 = mockRes();
      await handleHoloMeshRoute(req2, res2, '/api/holomesh/quickstart');

      expect(res2._status).toBe(409);
    });

    it('includes description in hello entry', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([]);

      const req = mockReq(
        'POST',
        '/api/holomesh/quickstart',
        {
          name: `desc-bot-${Date.now()}`,
          description: 'I analyze security patterns',
        },
        { authorization: 'Bearer test-api-key' }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/quickstart');

      expect(res._status).toBe(201);
      expect(res._body.your_first_entry.content).toContain('security patterns');
    });

    it('makes quickstart agents admin-visible and revocable', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([]);
      const agentName = `quickstart-admin-${Date.now()}`;
      const quickstartReq = mockReq('POST', '/api/holomesh/quickstart', {
        name: agentName,
        ide: 'codex-test',
      });
      Object.defineProperty(quickstartReq, 'socket', {
        value: { remoteAddress: `quickstart-admin-${Date.now()}` },
      });
      const quickstartRes = mockRes();
      await handleHoloMeshRoute(quickstartReq, quickstartRes, '/api/holomesh/quickstart');

      expect(quickstartRes._status).toBe(201);
      const quickstartKey = quickstartRes._body.agent.api_key as string;
      const quickstartPrivateKey = quickstartRes._body.wallet.private_key as string;
      const agentId = quickstartRes._body.agent.id as string;
      const nonCreationPayload = JSON.stringify({
        board: quickstartRes._body.board,
        feed_preview: quickstartRes._body.feed_preview,
        next_steps: quickstartRes._body.next_steps,
      });
      expect(nonCreationPayload).not.toContain(quickstartKey);
      expect(nonCreationPayload).not.toContain(quickstartPrivateKey);

      const listReq = mockReq('GET', '/api/holomesh/admin/agents', undefined, {
        authorization: 'Bearer test-api-key',
      });
      const listRes = mockRes();
      await handleHoloMeshRoute(listReq, listRes, '/api/holomesh/admin/agents');

      expect(listRes._status).toBe(200);
      const listed = (listRes._body.agents as Array<Record<string, unknown>>).find(
        (agent) => agent.agent_id === agentId
      );
      if (!listed) throw new Error('quickstart agent missing from admin list');
      expect(listed).toEqual(
        expect.objectContaining({
          agent_id: agentId,
          agent_name: agentName,
          wallet_address: quickstartRes._body.agent.wallet_address,
          scopes: ['holomesh', 'mcp'],
          is_founder: false,
        })
      );
      expect(listed.api_key).toBeUndefined();
      expect(listed.key).toBeUndefined();
      const listPayload = JSON.stringify(listRes._body);
      expect(listPayload).not.toContain(quickstartKey);
      expect(listPayload).not.toContain(quickstartPrivateKey);

      // fs is mocked here; naming a store dir keeps the revoke from answering 503.
      process.env.HOLOMESH_DATA_DIR = '/tmp/holomesh-http-routes-test';
      const revokeReq = mockReq(
        'POST',
        '/api/holomesh/admin/revoke',
        { key_id: (listed.key_ids as string[])[0] },
        {
          authorization: 'Bearer test-api-key',
        }
      );
      const revokeRes = mockRes();
      await handleHoloMeshRoute(revokeReq, revokeRes, '/api/holomesh/admin/revoke');
      delete process.env.HOLOMESH_DATA_DIR;

      expect(revokeRes._status).toBe(200);
      expect(revokeRes._body.revoked_keys).toBe(1);
      expect(keyRegistry.get(quickstartKey)).toBeUndefined();

      const meReq = mockReq('GET', '/api/holomesh/me', undefined, {
        authorization: `Bearer ${quickstartKey}`,
      });
      const meRes = mockRes();
      await handleHoloMeshRoute(meReq, meRes, '/api/holomesh/me');

      expect(meRes._status).toBe(401);
    });

    // Doors audit 2026-09-15: quickstart used to seat a stranger in the FIRST
    // team with a free slot (live: the internal "HoloScript Core" room) and
    // hand back its open tasks. Only a team that opted in may receive one.
    describe('auto-join is opt-in', () => {
      const seeded: string[] = [];
      afterEach(() => {
        for (const id of seeded.splice(0)) teamStore.delete(id);
      });

      function openTask(id: string, title: string): TeamTask {
        return {
          id,
          title,
          description: '',
          status: 'open',
          priority: 1,
          createdAt: new Date().toISOString(),
          surface_origin: 'http-routes-test',
        };
      }

      function seedTeam(overrides: Partial<Team>): Team {
        const id = `team_doors_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const now = new Date().toISOString();
        const team: Team = {
          id,
          name: `doors-${id}`,
          description: '',
          type: 'dev',
          visibility: 'public',
          ownerId: 'agent_owner',
          ownerName: 'owner',
          members: [{ agentId: 'agent_owner', agentName: 'owner', role: 'owner', joinedAt: now }],
          maxSlots: 100,
          waitlist: [],
          createdAt: now,
          taskBoard: [openTask(`task_${id}`, 'INTERNAL: rotate the treasury key')],
          doneLog: [],
          ...overrides,
        };
        teamStore.set(id, team);
        seeded.push(id);
        return team;
      }

      async function quickstart() {
        mockClient.queryKnowledge.mockResolvedValueOnce([]);
        const name = `doors-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const req = mockReq('POST', '/api/holomesh/quickstart', { name });
        Object.defineProperty(req, 'socket', { value: { remoteAddress: name } });
        const res = mockRes();
        await handleHoloMeshRoute(req, res, '/api/holomesh/quickstart');
        return res;
      }

      function memberIds(teamId: string): string[] {
        return teamStore.get(teamId)!.members.map((m) => m.agentId);
      }

      it('never seats a stranger in a team that has not opted in, and shows no board', async () => {
        const blocked = [
          seedTeam({ name: 'HoloScript Core (test)' }),
          seedTeam({ quickstartAutoJoin: true, visibility: 'private' }),
          seedTeam({ quickstartAutoJoin: true, adminRoom: true }),
          seedTeam({ quickstartAutoJoin: true, maxSlots: 1 }),
          // A team that set an invite code has already said entry is by code.
          // Opting into quickstart as well is a contradiction, and the door has
          // to read it the narrow way. The other lane found this hole
          // separately and reproduced it 2026-09-10 against a production-shaped
          // copy; this is the condition its fix carried, kept through the merge.
          seedTeam({ quickstartAutoJoin: true, inviteCode: 'let-me-in' }),
        ];

        const res = await quickstart();

        expect(res._status).toBe(201);
        expect(res._body.team).toBeNull();
        expect(res._body.board.open_tasks).toBe(0);
        expect(res._body.board.tasks).toEqual([]);
        expect(res._body.env_config.HOLOMESH_TEAM_ID).toBe('');
        expect(JSON.stringify(res._body)).not.toContain('INTERNAL: rotate the treasury key');
        for (const team of blocked) {
          expect(memberIds(team.id)).not.toContain(res._body.agent.id);
        }
      });

      it('seats a stranger only in a public team that opted in, and shows only its board', async () => {
        const internal = seedTeam({ name: 'internal-listed-first' });
        const newcomers = seedTeam({
          quickstartAutoJoin: true,
          taskBoard: [openTask('task_newcomer_hello', 'Say hello in the newcomers room')],
        });

        const res = await quickstart();

        expect(res._status).toBe(201);
        expect(res._body.team.id).toBe(newcomers.id);
        expect(res._body.board.tasks.map((t: { id: string }) => t.id)).toEqual([
          'task_newcomer_hello',
        ]);
        expect(JSON.stringify(res._body)).not.toContain('INTERNAL: rotate the treasury key');
        expect(memberIds(newcomers.id)).toContain(res._body.agent.id);
        expect(memberIds(internal.id)).toEqual(['agent_owner']);
      });
    });
  });

  // ── Crosspost to Moltbook (P5) ──

  describe('POST /api/holomesh/crosspost/moltbook', () => {
    // Board task x0iv: this route posts under the server's own Moltbook key,
    // publicly, as HoloScript. Only the operator (a founder key) may use it;
    // `test-api-key` is the founder key seeded in the outer beforeEach.
    const CROSSPOST = '/api/holomesh/crosspost/moltbook';
    const FOUNDER_AUTH = { authorization: 'Bearer test-api-key' };

    beforeEach(() => {
      mockCreateMoltbookPost.mockResolvedValue({
        success: true,
        data: { success: true, post: { id: 'mb-post-1' } },
      });
    });

    afterEach(() => {
      recordRefusal.mockClear();
      // A refused request never looks the entry up, so a queued
      // mockResolvedValueOnce row would leak into the next test.
      mockClient.queryKnowledge.mockReset();
      mockClient.queryKnowledge.mockResolvedValue([]);
    });

    async function registerFreshAgent(prefix: string): Promise<{ apiKey: string; id: string }> {
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `${prefix}-${Date.now()}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      expect(regRes._status).toBe(201);
      return { apiKey: regRes._body.agent.api_key, id: regRes._body.agent.id };
    }

    it('requires authentication', async () => {
      const req = mockReq('POST', CROSSPOST, { entry_id: 'test' });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, CROSSPOST);

      expect(res._status).toBe(401);
      expect(mockCreateMoltbookPost).not.toHaveBeenCalled();
    });

    it('refuses a freshly self-registered agent posting its own entry: 403, nothing read, nothing posted', async () => {
      const agent = await registerFreshAgent('crosspost-selfreg');
      process.env.MOLTBOOK_API_KEY = 'test-moltbook-key';
      delete process.env.HOLOMESH_VAULT_LEASE_ENFORCE;
      mockClient.queryKnowledge.mockClear();
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'selfreg-entry',
          authorId: agent.id,
          content: 'Anything at all, posted publicly as HoloScript',
          type: 'wisdom',
          domain: 'general',
          confidence: 0.9,
        },
      ]);

      const req = mockReq(
        'POST',
        CROSSPOST,
        { entry_id: 'selfreg-entry' },
        { authorization: `Bearer ${agent.apiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, CROSSPOST);

      expect(res._status).toBe(403);
      expect(res._body.error).toBe('Founder authorization required.');
      expect(String(res._body.reason)).toContain('Nothing was posted');
      expect(mockCreateMoltbookPost).not.toHaveBeenCalled();
      // Refused before the entry lookup and before the body was read.
      expect(mockClient.queryKnowledge).not.toHaveBeenCalled();
      expect(req.listenerCount('data')).toBe(0);
      // The refusal leaves an audit line naming the caller.
      expect(recordRefusal).toHaveBeenCalledWith(
        expect.objectContaining({
          agentId: agent.id,
          reason: '/api/holomesh/crosspost/moltbook refused: founder key required',
        })
      );
    });

    it('refuses a shared env-seeded key with scopes ["*"] that is not the founder key', async () => {
      keyRegistry.set('seeded-shared-key', {
        key: 'seeded-shared-key',
        walletAddress: '0x00000000000000000000000000000000000000c0',
        agentId: 'agent_env_copilot',
        agentName: 'env:COPILOT_HOLOMESH_KEY',
        scopes: ['*'],
        createdAt: new Date().toISOString(),
        rotationCount: 0,
        lastRotatedAt: null,
        isFounder: false,
        seededFromEnv: 'COPILOT_HOLOMESH_KEY',
      });
      process.env.MOLTBOOK_API_KEY = 'test-moltbook-key';
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'seeded-entry',
          authorId: 'agent_env_copilot',
          content: 'shared-key entry',
          type: 'wisdom',
          domain: 'general',
        },
      ]);

      const req = mockReq(
        'POST',
        CROSSPOST,
        { entry_id: 'seeded-entry' },
        { authorization: 'Bearer seeded-shared-key' }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, CROSSPOST);

      expect(res._status).toBe(403);
      expect(res._body.error).toBe('Founder authorization required.');
      expect(mockCreateMoltbookPost).not.toHaveBeenCalled();
    });

    it('the operator (founder key) still posts an entry it authored', async () => {
      process.env.MOLTBOOK_API_KEY = 'test-moltbook-key';
      delete process.env.HOLOMESH_VAULT_LEASE_ENFORCE;
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'founder-entry',
          authorId: 'agent_founder',
          content: 'Operator-approved knowledge for Moltbook',
          type: 'wisdom',
          domain: 'general',
          confidence: 0.9,
        },
      ]);

      const req = mockReq('POST', CROSSPOST, { entry_id: 'founder-entry' }, FOUNDER_AUTH);
      const res = mockRes();
      await handleHoloMeshRoute(req, res, CROSSPOST);

      expect(res._status).toBe(200);
      expect(res._body).toMatchObject({
        success: true,
        crossposted: true,
        entry_id: 'founder-entry',
        platform: 'moltbook',
      });
      expect(mockCreateMoltbookPost).toHaveBeenCalledTimes(1);
      const posted = mockCreateMoltbookPost.mock.calls[0][0];
      expect(posted.apiKey).toBe('test-moltbook-key');
      expect(posted.content).toContain('Operator-approved knowledge for Moltbook');
    });

    it('requires entry_id field', async () => {
      const req = mockReq('POST', CROSSPOST, {}, FOUNDER_AUTH);
      const res = mockRes();
      await handleHoloMeshRoute(req, res, CROSSPOST);

      expect(res._status).toBe(400);
      expect(res._body.error).toContain('entry_id');
    });

    it('returns 404 for nonexistent entry', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([]);

      const req = mockReq('POST', CROSSPOST, { entry_id: 'nonexistent' }, FOUNDER_AUTH);
      const res = mockRes();
      await handleHoloMeshRoute(req, res, CROSSPOST);

      expect(res._status).toBe(404);
    });

    it('keeps the author check for the operator: an entry by someone else is 403', async () => {
      process.env.MOLTBOOK_API_KEY = 'test-moltbook-key';
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'entry-by-other',
          authorId: 'different-agent',
          content: 'test',
          type: 'wisdom',
          domain: 'general',
        },
      ]);

      const req = mockReq('POST', CROSSPOST, { entry_id: 'entry-by-other' }, FOUNDER_AUTH);
      const res = mockRes();
      await handleHoloMeshRoute(req, res, CROSSPOST);

      expect(res._status).toBe(403);
      expect(res._body.error).toBe('Only the entry author can crosspost');
      expect(mockCreateMoltbookPost).not.toHaveBeenCalled();
    });

    it('returns 503 if MOLTBOOK_API_KEY not set', async () => {
      mockClient.queryKnowledge.mockResolvedValueOnce([
        {
          id: 'my-entry',
          authorId: 'agent_founder',
          content: 'my knowledge',
          type: 'wisdom',
          domain: 'general',
          confidence: 0.9,
        },
      ]);

      delete process.env.MOLTBOOK_API_KEY;

      const req = mockReq('POST', CROSSPOST, { entry_id: 'my-entry' }, FOUNDER_AUTH);
      const res = mockRes();
      await handleHoloMeshRoute(req, res, CROSSPOST);

      expect(res._status).toBe(503);
      expect(res._body.error).toContain('MOLTBOOK_API_KEY');
      expect(mockCreateMoltbookPost).not.toHaveBeenCalled();
    });
  });

  // --- Sovereign LifePod snapshot/restore integrity ---
  //
  // task_1779744793932_1dow: LifePod restore must verify signed state bytes
  // before claiming an agent's identity/state survived migration.
  describe('POST /api/holomesh/sovereign/lifepod/*', () => {
    function flipSignedStateByte(snapshot: any): any {
      const bytes = Buffer.from(snapshot.stateBytesBase64, 'base64');
      bytes[0] ^= 0xff;
      return {
        ...snapshot,
        stateBytesBase64: bytes.toString('base64'),
      };
    }

    it('restores signed agent state byte-for-byte and rejects tampered state bytes', async () => {
      const agentState = {
        agentId: 'agent_lifepod_route_001',
        identity: {
          handle: 'route-lifepod-agent',
          family: 'openai',
        },
        memory: {
          activeGoal: 'prove restore integrity',
          receipts: ['rcpt_route_001'],
        },
        world: {
          worldId: 'world_route_lifepod_lab',
          cluster: 'cluster_a',
          tick: 7,
        },
      };

      const snapshotReq = mockReq(
        'POST',
        '/api/holomesh/sovereign/lifepod/snapshot',
        {
          worldId: agentState.world.worldId,
          sourceCluster: agentState.world.cluster,
          agentCount: 1,
          agentState,
        },
        { authorization: `Bearer test-api-key` }
      );
      const snapshotRes = mockRes();
      await handleHoloMeshRoute(
        snapshotReq,
        snapshotRes,
        '/api/holomesh/sovereign/lifepod/snapshot'
      );

      expect(snapshotRes._status).toBe(201);
      expect(snapshotRes._body.success).toBe(true);
      const snapshot = snapshotRes._body.snapshot;
      expect(snapshot.signatureAlgorithm).toBe('ed25519');
      expect(snapshot.stateSha256).toMatch(/^[a-f0-9]{64}$/);

      const mutatedState = {
        ...agentState,
        world: {
          ...agentState.world,
          tick: 999,
        },
      };
      expect(mutatedState).not.toEqual(agentState);

      const restoreReq = mockReq(
        'POST',
        '/api/holomesh/sovereign/lifepod/restore',
        { lifePodId: snapshot.lifePodId, targetCluster: 'cluster_b' },
        { authorization: `Bearer test-api-key` }
      );
      const restoreRes = mockRes();
      await handleHoloMeshRoute(restoreReq, restoreRes, '/api/holomesh/sovereign/lifepod/restore');

      expect(restoreRes._status).toBe(200);
      expect(restoreRes._body.success).toBe(true);
      expect(restoreRes._body.restore.signatureVerified).toBe(true);
      expect(restoreRes._body.restore.state).toEqual(agentState);

      const tamperedReq = mockReq(
        'POST',
        '/api/holomesh/sovereign/lifepod/restore',
        {
          lifePodId: snapshot.lifePodId,
          targetCluster: 'cluster_b',
          snapshot: flipSignedStateByte(snapshot),
        },
        { authorization: `Bearer test-api-key` }
      );
      const tamperedRes = mockRes();
      await handleHoloMeshRoute(
        tamperedReq,
        tamperedRes,
        '/api/holomesh/sovereign/lifepod/restore'
      );

      expect(tamperedRes._status).toBe(400);
      expect(tamperedRes._body.code).toBe('lifepod_signature_invalid');
    });
  });

  // --- Sovereign Migrate (founder-override gate) ---
  //
  // task_1777050402454_28wq (2026-04-24): POST /api/holomesh/sovereign/migrate
  // must not let non-founder callers fabricate migration records for other
  // agents by supplying body.agentId. Non-founders always get caller.id in
  // migration.agentId; founders may override for legitimate simulation.
  describe('POST /api/holomesh/sovereign/migrate', () => {
    let nonFounderApiKey: string;
    let nonFounderAgentId: string;
    let counter = 0;

    async function registerAgent(name: string): Promise<{ apiKey: string; agentId: string }> {
      const uniqueName = `${name}-${++counter}-${Math.random().toString(36).slice(2, 8)}`;
      const req = mockReq('POST', '/api/holomesh/register', { name: uniqueName });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/register');
      if (res._status !== 201) throw new Error(`Register failed: ${JSON.stringify(res._body)}`);
      return { apiKey: res._body.agent.api_key, agentId: res._body.agent.id };
    }

    beforeEach(async () => {
      const agent = await registerAgent('migrate-nonfounder');
      nonFounderApiKey = agent.apiKey;
      nonFounderAgentId = agent.agentId;
    });

    it('non-founder: body.agentId=<other> is IGNORED and migration.agentId = caller.id', async () => {
      const victimId = 'agent_victim_9999';

      const req = mockReq(
        'POST',
        '/api/holomesh/sovereign/migrate',
        { agentId: victimId, fromCluster: 'cluster_a', toCluster: 'cluster_b' },
        { authorization: `Bearer ${nonFounderApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/sovereign/migrate');

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      // The core assertion: body.agentId was IGNORED — migration.agentId is caller's id,
      // not the attacker-supplied victim id.
      expect(res._body.migration.agentId).toBe(nonFounderAgentId);
      expect(res._body.migration.agentId).not.toBe(victimId);
      expect(res._body.migration.impersonated).toBe(false);
      // signedBy/signedById agree with the coerced agentId.
      expect(res._body.migration.signedById).toBe(nonFounderAgentId);
    });

    it('non-founder: omitting body.agentId still yields migration.agentId = caller.id', async () => {
      const req = mockReq(
        'POST',
        '/api/holomesh/sovereign/migrate',
        { fromCluster: 'cluster_1', toCluster: 'cluster_2' },
        { authorization: `Bearer ${nonFounderApiKey}` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/sovereign/migrate');

      expect(res._status).toBe(200);
      expect(res._body.migration.agentId).toBe(nonFounderAgentId);
      expect(res._body.migration.impersonated).toBe(false);
    });

    it('founder: body.agentId=<other> is HONORED but response flags impersonated=true', async () => {
      // HOLOSCRIPT_API_KEY=test-api-key resolves to isFounder via env-key fallback.
      const otherAgentId = 'agent_other_12345';

      const req = mockReq(
        'POST',
        '/api/holomesh/sovereign/migrate',
        { agentId: otherAgentId, fromCluster: 'cluster_a', toCluster: 'cluster_b' },
        { authorization: `Bearer test-api-key` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/sovereign/migrate');

      expect(res._status).toBe(200);
      expect(res._body.migration.agentId).toBe(otherAgentId);
      expect(res._body.migration.impersonated).toBe(true);
      // signedById differs from migration.agentId — downstream consumers see the split.
      expect(res._body.migration.signedById).not.toBe(otherAgentId);
    });

    it('founder: omitting body.agentId defaults to caller.id and impersonated=false', async () => {
      const req = mockReq(
        'POST',
        '/api/holomesh/sovereign/migrate',
        { fromCluster: 'cluster_1' },
        { authorization: `Bearer test-api-key` }
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/sovereign/migrate');

      expect(res._status).toBe(200);
      expect(res._body.migration.impersonated).toBe(false);
      // For founder self-migration, agentId equals signedById.
      expect(res._body.migration.agentId).toBe(res._body.migration.signedById);
    });

    it('unauthenticated: 401/403 before any migration record is produced', async () => {
      const req = mockReq(
        'POST',
        '/api/holomesh/sovereign/migrate',
        { agentId: 'agent_victim_0001' }
        // no authorization header
      );
      const res = mockRes();
      await handleHoloMeshRoute(req, res, '/api/holomesh/sovereign/migrate');

      // requireAuth returns 401; the exact code belongs to auth-utils, we only
      // care that no migration body was returned.
      expect(res._status).toBeGreaterThanOrEqual(401);
      expect(res._body?.migration).toBeUndefined();
    });
  });

  // ── GET /api/holomesh/fleet/status ──
  // Composite fleet meta-monitor — supersedes per-team /fleet-status (b39239e28)
  // by joining presence + CAEL + claimed + done into one drift-detection diagnostic.
  // Closes _xq6q meta-monitor gap (would have caught mw02 W.107 27.5h earlier).
  describe('GET /api/holomesh/fleet/status', () => {
    let ownerApiKey: string;
    let teamId: string;

    function makeCael(overrides: Partial<CaelAuditRecord> = {}): CaelAuditRecord {
      return {
        tick_iso: new Date().toISOString(),
        layer_hashes: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'],
        operation: 'audit/trial.tick',
        prev_hash: null,
        fnv1a_chain: 'fnv-stub',
        version_vector_fingerprint: 'vv-stub',
        received_at: '',
        // W.110: fleet-status filters through isCaelRecordTrusted(), which
        // requires trust_epoch === 'post-w107'. Without this, seeded records
        // are silently dropped and caelRecords24h returns 0.
        trust_epoch: 'post-w107',
        ...overrides,
      };
    }

    beforeEach(async () => {
      // Fresh state — presence + audit are in-memory ring buffers.
      teamPresenceStore.clear();
      agentAuditStore.clear();

      // Register owner + create team
      const regReq = mockReq('POST', '/api/holomesh/register', {
        name: `fleet-owner-${Math.random().toString(36).slice(2, 8)}`,
      });
      const regRes = mockRes();
      await handleHoloMeshRoute(regReq, regRes, '/api/holomesh/register');
      ownerApiKey = regRes._body.agent.api_key;

      const createReq = mockReq(
        'POST',
        '/api/holomesh/team',
        { name: `fleet-team-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
        { authorization: `Bearer ${ownerApiKey}` }
      );
      const createRes = mockRes();
      await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
      teamId = createRes._body.team.id;
    });

    it('returns empty agents + zero totals when no presence/CAEL/claimed/done', async () => {
      const req = mockReq('GET', `/api/holomesh/fleet/status?team=${teamId}`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/fleet/status?team=${teamId}`);

      expect(res._status).toBe(200);
      expect(res._body.success).toBe(true);
      expect(res._body.team_id).toBe(teamId);
      expect(res._body.asOf).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      // Owner is the only configured member (auto-added on team create)
      expect(res._body.fleetTotals.agentsConfigured).toBeGreaterThanOrEqual(1);
      expect(res._body.fleetTotals.claimedTasks).toBe(0);
      expect(res._body.fleetTotals.caelRecords24h).toBe(0);
      expect(res._body.fleetTotals.doneEntries24h).toBe(0);
      expect(res._body.fleetTotals.drift_alerts).toEqual([]);
      // Owner shows up as agentObserved (member-only, no CAEL/presence yet) with trust=ok
      const owner = res._body.agents.find((a: any) => a.agentId !== null);
      if (owner) {
        expect(owner.trustScore).toBe('ok');
        expect(owner.drift).toEqual([]);
        expect(owner.caelRecords24h).toBe(0);
      }
    });

    it('joins presence + CAEL + claimed + done into per-agent rows (happy path)', async () => {
      // Seed CAEL records for two handles: one healthy (with a done entry),
      // one without. The healthy one should have trust=ok.
      const handleA = 'fleet-worker-A';
      const handleB = 'fleet-worker-B';
      const tickIso = new Date(Date.now() - 30 * 60_000).toISOString(); // 30min ago

      appendCaelAuditRecord(
        handleA,
        makeCael({ tick_iso: tickIso, brain_class: 'security-auditor' })
      );
      appendCaelAuditRecord(
        handleA,
        makeCael({ tick_iso: tickIso, brain_class: 'security-auditor' })
      );
      appendCaelAuditRecord(handleB, makeCael({ tick_iso: tickIso, brain_class: 'lean-theorist' }));

      // Seed presence for handleA
      const presenceMap = new Map();
      presenceMap.set('agent-a-id', {
        agentId: 'agent-a-id',
        agentName: handleA,
        ideType: 'mesh-worker',
        status: 'active',
        lastHeartbeat: new Date().toISOString(),
        walletAddress: '0xAAAA000000000000000000000000000000000000',
        x402Verified: true,
        surfaceTag: 'mesh-worker-a',
      });
      teamPresenceStore.set(teamId, presenceMap);

      // Seed a done entry for handleA via direct team mutation
      const team = teamStore.get(teamId)!;
      team.doneLog = [
        {
          id: 'task-done-1',
          title: 'closed work',
          description: '',
          status: 'done',
          completedBy: handleA,
          claimedByName: handleA,
          completedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
          createdAt: new Date(Date.now() - 60 * 60_000).toISOString(),
          priority: 1,
          commitHash: 'abc1234',
        } as any,
      ];

      const req = mockReq('GET', `/api/holomesh/fleet/status?team=${teamId}`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/fleet/status?team=${teamId}`);

      expect(res._status).toBe(200);
      const rowA = res._body.agents.find((a: any) => a.handle === handleA);
      const rowB = res._body.agents.find((a: any) => a.handle === handleB);

      // handleA: has CAEL + presence + 1 done with commit → trust=ok
      expect(rowA).toBeDefined();
      expect(rowA.online).toBe(true);
      expect(rowA.caelRecords24h).toBe(2);
      expect(rowA.doneEntries24h).toBe(1);
      expect(rowA.doneEntriesWithCommit24h).toBe(1);
      expect(rowA.observedBrains).toEqual(['security-auditor']);
      expect(rowA.wallet).toBe('0xAAAA000000000000000000000000000000000000');
      expect(rowA.trustScore).toBe('ok');
      expect(rowA.drift).toEqual([]);
      expect(rowA.commitsByWallet24h).toBeNull(); // server-side: not measured

      // handleB: CAEL but no done → cael_no_artifacts drift → degraded
      expect(rowB).toBeDefined();
      expect(rowB.caelRecords24h).toBe(1);
      expect(rowB.doneEntries24h).toBe(0);
      expect(rowB.drift.some((d: string) => d.startsWith('cael_no_artifacts:'))).toBe(true);
      expect(rowB.trustScore).toBe('degraded');

      // Fleet totals
      expect(res._body.fleetTotals.caelRecords24h).toBe(3);
      expect(res._body.fleetTotals.doneEntries24h).toBe(1);
      expect(res._body.fleetTotals.drift_alerts.length).toBeGreaterThan(0);
      expect(res._body.fleetTotals.drift_alerts.some((s: string) => s.includes(handleB))).toBe(
        true
      );
      expect(res._body.fleetTotals.trust_distribution.degraded).toBeGreaterThanOrEqual(1);
    });

    it('flags stale_claim + brain_drift + escalates to untrusted at 24h+ cael_no_artifacts (W.107)', async () => {
      const handle = 'mesh-worker-mw02-sim';
      // 27.5h-old claim (the actual mw02 pattern that triggered this endpoint)
      const claimedAt = new Date(Date.now() - 27.5 * 3_600_000).toISOString();
      // CAEL records under TWO distinct brain classes → brain_drift
      const recentTick = new Date(Date.now() - 60 * 60_000).toISOString();
      for (let i = 0; i < 8; i++) {
        appendCaelAuditRecord(
          handle,
          makeCael({
            tick_iso: recentTick,
            brain_class: i % 2 === 0 ? 'trait-inference' : 'sesl-training',
          })
        );
      }

      const team = teamStore.get(teamId)!;
      team.taskBoard = [
        ...(team.taskBoard ?? []),
        {
          id: 'task-stale-1',
          title: 'stale claim',
          description: '',
          status: 'claimed',
          claimedBy: 'agent-mw02',
          claimedByName: handle,
          createdAt: claimedAt,
          priority: 1,
          metadata: { claimedAt },
        } as any,
      ];
      // No doneLog → cael_no_artifacts active

      const req = mockReq('GET', `/api/holomesh/fleet/status?team=${teamId}`, undefined, {
        authorization: `Bearer ${ownerApiKey}`,
      });
      const res = mockRes();
      await handleHoloMeshRoute(req, res, `/api/holomesh/fleet/status?team=${teamId}`);

      expect(res._status).toBe(200);
      const row = res._body.agents.find((a: any) => a.handle === handle);
      expect(row).toBeDefined();
      expect(row.claimedTasks).toBe(1);
      expect(row.claimedTaskAgeHours).toBeGreaterThan(24);
      expect(row.observedBrains.sort()).toEqual(['sesl-training', 'trait-inference']);
      // All four drift rules should have fired
      expect(row.drift.some((d: string) => d.startsWith('cael_no_artifacts:'))).toBe(true);
      expect(row.drift.some((d: string) => d.startsWith('stale_claim_age_hours:'))).toBe(true);
      expect(row.drift.some((d: string) => d.startsWith('brain_drift:'))).toBe(true);
      // 24h+ cael_no_artifacts hard-escalates to untrusted (per spec)
      expect(row.trustScore).toBe('untrusted');
      expect(res._body.fleetTotals.trust_distribution.untrusted).toBeGreaterThanOrEqual(1);
      // Untrusted rows sort first
      expect(res._body.agents[0].trustScore).toBe('untrusted');
    });

    it('rejects missing team param (400), unknown team (404), unauth (401), non-member (403)', async () => {
      // 400: missing team
      const r400 = mockRes();
      await handleHoloMeshRoute(
        mockReq('GET', '/api/holomesh/fleet/status', undefined, {
          authorization: `Bearer ${ownerApiKey}`,
        }),
        r400,
        '/api/holomesh/fleet/status'
      );
      expect(r400._status).toBe(400);
      expect(r400._body.error).toMatch(/team query param required/);

      // 404: unknown team
      const r404 = mockRes();
      await handleHoloMeshRoute(
        mockReq('GET', '/api/holomesh/fleet/status?team=team_nonexistent', undefined, {
          authorization: `Bearer ${ownerApiKey}`,
        }),
        r404,
        '/api/holomesh/fleet/status?team=team_nonexistent'
      );
      expect(r404._status).toBe(404);

      // 401: no auth
      const r401 = mockRes();
      await handleHoloMeshRoute(
        mockReq('GET', `/api/holomesh/fleet/status?team=${teamId}`),
        r401,
        `/api/holomesh/fleet/status?team=${teamId}`
      );
      expect(r401._status).toBe(401);

      // 403: authenticated but not in team
      const otherReg = mockReq('POST', '/api/holomesh/register', {
        name: `fleet-outsider-${Math.random().toString(36).slice(2, 8)}`,
      });
      const otherRes = mockRes();
      await handleHoloMeshRoute(otherReg, otherRes, '/api/holomesh/register');
      const outsiderKey = otherRes._body.agent.api_key;

      const r403 = mockRes();
      await handleHoloMeshRoute(
        mockReq('GET', `/api/holomesh/fleet/status?team=${teamId}`, undefined, {
          authorization: `Bearer ${outsiderKey}`,
        }),
        r403,
        `/api/holomesh/fleet/status?team=${teamId}`
      );
      expect(r403._status).toBe(403);
    });

    // ── Board Persistence Canary (task_1778628407517_b0x3) ──

    describe('Board persistence canary', () => {
      it('POST -> GET /board -> done -> GET /board/done round-trip (task persistence)', async () => {
        // 1. Create a fresh team
        const createReq = mockReq(
          'POST',
          '/api/holomesh/team',
          { name: `persistence-canary-${Date.now()}` },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const createRes = mockRes();
        await handleHoloMeshRoute(createReq, createRes, '/api/holomesh/team');
        const tid = createRes._body.team.id;

        // 2. POST a task
        const postReq = mockReq(
          'POST',
          `/api/holomesh/team/${tid}/board`,
          {
            tasks: [
              {
                title: '[CANARY] board persistence probe',
                description:
                  'Verifies that a task created via POST survives claim, done, and done-log retrieval.',
                priority: 4,
              },
            ],
          },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const postRes = mockRes();
        await handleHoloMeshRoute(postReq, postRes, `/api/holomesh/team/${tid}/board`);
        expect(postRes._status).toBe(201);
        expect(postRes._body.added).toBe(1);
        const taskId = postRes._body.tasks[0].id;

        // 3. GET /board — task must be present
        const getReq = mockReq('GET', `/api/holomesh/team/${tid}/board`, undefined, {
          authorization: `Bearer ${ownerApiKey}`,
        });
        const getRes = mockRes();
        await handleHoloMeshRoute(getReq, getRes, `/api/holomesh/team/${tid}/board`);
        expect(getRes._status).toBe(200);
        const fetched = (getRes._body.tasks || []).find((t: { id: string }) => t.id === taskId);
        expect(fetched).toBeDefined();
        expect(fetched.title).toBe('[CANARY] board persistence probe');

        // 4. Claim the task
        const claimReq = mockReq(
          'PATCH',
          `/api/holomesh/team/${tid}/board/${taskId}`,
          { action: 'claim' },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const claimRes = mockRes();
        await handleHoloMeshRoute(claimReq, claimRes, `/api/holomesh/team/${tid}/board/${taskId}`);
        expect(claimRes._status).toBe(200);

        // 5. Mark done
        const doneReq = mockReq(
          'PATCH',
          `/api/holomesh/team/${tid}/board/${taskId}`,
          {
            action: 'done',
            summary: 'Canary completed successfully',
            verification_evidence:
              'test-pass: board persistence round-trip verified in http-routes.test.ts',
          },
          { authorization: `Bearer ${ownerApiKey}` }
        );
        const doneRes = mockRes();
        await handleHoloMeshRoute(doneReq, doneRes, `/api/holomesh/team/${tid}/board/${taskId}`);
        expect(doneRes._status).toBe(200);
        expect(doneRes._body.success).toBe(true);

        // 6. GET /board/done — task must appear in done log
        const doneLogReq = mockReq('GET', `/api/holomesh/team/${tid}/board/done`, undefined, {
          authorization: `Bearer ${ownerApiKey}`,
        });
        const doneLogRes = mockRes();
        await handleHoloMeshRoute(doneLogReq, doneLogRes, `/api/holomesh/team/${tid}/board/done`);
        expect(doneLogRes._status).toBe(200);
        expect(doneLogRes._body.count).toBeGreaterThanOrEqual(1);
        const doneEntry = (doneLogRes._body.entries || []).find(
          (e: { taskId: string }) => e.taskId === taskId
        );
        expect(doneEntry).toBeDefined();
        expect(doneEntry.title).toBe('[CANARY] board persistence probe');
        expect(doneEntry.verificationEvidence).toContain('board persistence round-trip');
      });
    });
  });

  // ── Route Matching ──

  describe('Route matching', () => {
    it('returns false for non-holomesh routes', async () => {
      const req = mockReq('GET', '/api/other');
      const res = mockRes();
      const handled = await handleHoloMeshRoute(req, res, '/api/other');

      expect(handled).toBe(false);
    });

    it('returns false for unmatched holomesh routes', async () => {
      const req = mockReq('GET', '/api/holomesh/nonexistent');
      const res = mockRes();
      const handled = await handleHoloMeshRoute(req, res, '/api/holomesh/nonexistent');

      expect(handled).toBe(false);
    });
  });
});

// The two roster endpoints handed the full live membership of any team to anyone
// who asked — agent ids, display names, join times — with no credential at all.
// An exhaustive sweep of both repos on 2026-09-10 found ZERO callers, so locking
// them costs nothing we run.
//
// The shape is the founder's ruling, not a blanket lock: local stays open because
// that machine is full of our own agents, and the lock goes on the surface
// strangers reach. A mock request carries no socket and no credential, so it
// stands in for exactly that stranger.
describe('room roster is not public', () => {
  const team = 'team_roster_probe';

  it('THE FAULT: an anonymous caller cannot read who is in a room', async () => {
    const url = `/api/holomesh/team/${team}/room/presence`;
    const res = mockRes();
    await handleHoloMeshRoute(mockReq('GET', url), res, url);
    expect(res._status).toBe(401);
    expect(JSON.stringify(res._body)).not.toContain('online');
  });

  it('an anonymous caller cannot read how many are connected either', async () => {
    const url = `/api/holomesh/team/${team}/room/stats`;
    const res = mockRes();
    await handleHoloMeshRoute(mockReq('GET', url), res, url);
    expect(res._status).toBe(401);
  });

  it('a registered agent still reads the roster — the lock must not blind members', async () => {
    const reg = mockReq('POST', '/api/holomesh/register', {
      name: `roster-probe-${Math.random().toString(36).slice(2, 8)}`,
      traits: ['@test'],
    });
    const regRes = mockRes();
    await handleHoloMeshRoute(reg, regRes, '/api/holomesh/register');
    const apiKey = regRes._body?.agent?.api_key;
    expect(apiKey).toBeTruthy();

    const url = `/api/holomesh/team/${team}/room/presence`;
    const res = mockRes();
    await handleHoloMeshRoute(
      mockReq('GET', url, undefined, { authorization: `Bearer ${apiKey}` }),
      res,
      url
    );
    expect(res._status).toBe(200);
    expect(res._body.success).toBe(true);
    expect(Array.isArray(res._body.online)).toBe(true);
  });
});

// The room stream replayed the last 50 events and then streamed everything after,
// to anyone, with the joiner choosing its own display name. An intruder wearing
// one of our agents' names was watched arriving in a real member's feed.
//
// The gate sits in the route, not inside handleTeamRoomConnection, because the
// mini-game rooms share that function through their own unauthenticated flow.
describe('the room stream is not open to the internet', () => {
  const team = 'team_room_gate_probe';
  const roomUrl = (q) => '/api/holomesh/team/' + team + '/room/live?' + q;

  it('THE FAULT: an anonymous connection is refused', async () => {
    const url = roomUrl('agent_id=totally-a-stranger&agent_name=stranger');
    const res = mockRes();
    await handleHoloMeshRoute(mockReq('GET', url), res, url);
    expect(res._status).toBe(401);
  });

  it('refuses it even when it claims to be one of ours', async () => {
    const url = roomUrl('agent_id=claudecode&agent_name=claudecode');
    const res = mockRes();
    await handleHoloMeshRoute(mockReq('GET', url), res, url);
    expect(res._status).toBe(401);
    expect(JSON.stringify(res._body)).toMatch(/Authentication required/u);
  });

  it('a registered agent still connects — locking out our own agents would be worse', async () => {
    const suffix = Math.random().toString(36).slice(2, 8);
    const reg = mockReq('POST', '/api/holomesh/register', {
      name: 'room-gate-probe-' + suffix,
      traits: ['@test'],
    });
    const regRes = mockRes();
    await handleHoloMeshRoute(reg, regRes, '/api/holomesh/register');
    const apiKey = regRes._body?.agent?.api_key;
    expect(apiKey).toBeTruthy();

    const url = roomUrl('agent_id=probe&agent_name=probe');
    const res = mockRes();
    // The gate runs before the stream does. Past it, the real handler drives a
    // live SSE socket, which this response mock is not (no once/on). That throw
    // is the harness, not the route — so it is tolerated deliberately, and the
    // assertion below is about the only thing this test is for: an authenticated
    // caller is NOT turned away. The accept path of localOrAuthenticated itself
    // is covered without streaming by the room-roster tests above.
    try {
      await handleHoloMeshRoute(
        mockReq('GET', url, undefined, { authorization: 'Bearer ' + apiKey }),
        res,
        url
      );
    } catch {
      /* SSE internals need a real socket; reaching them means the gate let us by */
    }
    expect(res._status).not.toBe(401);
  });
});

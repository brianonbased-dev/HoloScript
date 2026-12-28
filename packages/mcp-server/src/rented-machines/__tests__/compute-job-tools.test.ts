import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  agentKeyStore: new Map(),
  keyRegistry: new Map(),
  walletToAgent: new Map(),
  teamStore: new Map(),
  reloadTeam: vi.fn(async () => undefined),
}));

vi.mock('../../holomesh/state', async (original) => ({
  ...(await original<object>()),
  ...mockState,
}));

import type { KeyRecord, RegisteredAgent } from '../../holomesh/types';
import { _handleSingleToolLogic, ALL_AVAILABLE_TOOLS } from '../../index';
import { configureComputeJobUserService, type ComputeJobUserService } from '../compute-job-routes';
import { computeJobTools, handleComputeJobTool } from '../compute-job-tools';

const TEAM = 'team_tools';
const JOB = `sha256:${'a'.repeat(64)}`;
const RECEIPT = `sha256:${'b'.repeat(64)}`;
const WALLET = `0x${'A'.repeat(39)}1`;
const REFERENCE = { team_id: TEAM, job_id: JOB };
const CANCEL = { ...REFERENCE, job_receipt_id: RECEIPT };
const LATER = new Date(Date.now() + 3_600_000).toISOString();
const EARLIER = new Date(Date.now() - 1000).toISOString();

const service = {
  submit: vi.fn<ComputeJobUserService['submit']>(),
  status: vi.fn<ComputeJobUserService['status']>(),
  cancel: vi.fn<ComputeJobUserService['cancel']>(),
};

function key(token: string, over: Partial<KeyRecord> = {}): void {
  mockState.keyRegistry.set(token, {
    key: token,
    walletAddress: WALLET,
    agentId: 'agent_a',
    agentName: 'A',
    scopes: ['holomesh'],
    createdAt: '2026-08-01T00:00:00.000Z',
    rotationCount: 0,
    lastRotatedAt: null,
    isFounder: false,
    ...over,
  });
}

function join(agentId: string, role: string, adminRoom = false): void {
  mockState.teamStore.set(TEAM, { id: TEAM, adminRoom, members: [{ agentId, role }] });
}

/** The call as the server makes it: caller verified, scopes checked, tool dispatched. */
async function call(
  name: string,
  args: Record<string, unknown>,
  over: Record<string, unknown> = {}
): Promise<{ failed: boolean; body: Record<string, unknown> }> {
  const result = (await _handleSingleToolLogic(name, args, {
    signedRequest: false,
    signingValid: true,
    signer: 'agent_a',
    scopes: ['tools:read', 'tools:write'],
    ...over,
  })) as { isError?: boolean; content: Array<{ text: string }> };
  return {
    failed: result.isError === true,
    body: JSON.parse(result.content[0]!.text) as Record<string, unknown>,
  };
}

const untouched = () => {
  expect(service.status).not.toHaveBeenCalled();
  expect(service.cancel).not.toHaveBeenCalled();
};

beforeEach(() => {
  for (const store of [mockState.agentKeyStore, mockState.keyRegistry, mockState.teamStore]) {
    store.clear();
  }
  mockState.reloadTeam.mockClear();
  Object.values(service).forEach((method) => method.mockReset());
  service.status.mockResolvedValue({ status: 200, publicJson: '{"state":"queued"}' });
  service.cancel.mockResolvedValue({ status: 200, publicJson: '{"state":"cancelled"}' });
  configureComputeJobUserService(service);
  key('key-a');
  join('agent_a', 'member');
});

describe('rented job tools', () => {
  it('are check and cancel, and nothing that starts a job', () => {
    const names = ALL_AVAILABLE_TOOLS.map((tool) => tool.name).filter((n) => /compute_job/.test(n));
    expect(names).toEqual(['compute_job_status', 'compute_job_cancel']);
    expect(computeJobTools.map((tool) => tool.name)).toEqual(names);
  });

  it('check a job as the verified caller, whatever the arguments claim', async () => {
    const args = { ...REFERENCE, agent_id: 'agent_b', walletAddress: '0xother', canOperate: true };
    expect(await call('compute_job_status', args)).toEqual({
      failed: false,
      body: { state: 'queued' },
    });
    expect(service.status).toHaveBeenCalledExactlyOnceWith({
      teamId: TEAM,
      principal: { agentId: 'agent_a', walletAddress: WALLET },
      canOperateAnyJob: false,
      jobId: JOB,
      attempt: 1,
    });
    expect(mockState.reloadTeam).toHaveBeenCalledWith(TEAM);
  });

  it('cancel with the receipt the caller saw, and the same request when sent twice', async () => {
    expect((await call('compute_job_cancel', { ...CANCEL, attempt: 2 })).body).toEqual({
      state: 'cancelled',
    });
    await call('compute_job_cancel', { ...CANCEL, attempt: 2 });
    const [first, second] = service.cancel.mock.calls;
    expect(first![0]).toMatchObject({
      attempt: 2,
      expectedJobReceiptId: RECEIPT,
      reasonCode: 'user_cancelled',
      canOperateAnyJob: false,
    });
    expect(second).toEqual(first);
    expect(service.submit).not.toHaveBeenCalled();
  });

  it('let an owner or lead act on any job in the team', async () => {
    for (const role of ['owner', 'lead']) {
      join('agent_a', role);
      await call('compute_job_cancel', CANCEL);
      expect(service.cancel).toHaveBeenLastCalledWith(
        expect.objectContaining({ canOperateAnyJob: true })
      );
    }
  });

  it('know a caller by a signed wallet, and an agent from before the key registry', async () => {
    const signed = { signedRequest: true, signingProtocol: 'classical' };
    await call('compute_job_cancel', CANCEL, { ...signed, signer: WALLET.toLowerCase() });
    mockState.keyRegistry.clear();
    mockState.agentKeyStore.set('old-key', {
      id: 'agent_a',
      apiKey: 'old-key',
      name: 'A',
      walletAddress: WALLET,
    } as RegisteredAgent);
    await call('compute_job_cancel', CANCEL);
    expect(service.cancel.mock.calls.map(([input]) => input.principal)).toEqual([
      { agentId: 'agent_a', walletAddress: WALLET },
      { agentId: 'agent_a', walletAddress: WALLET },
    ]);
  });
});

describe('who is refused', () => {
  it.each([
    ['the shared server key', { signer: 'legacy-api-key' }],
    ['a caller with no name', { signer: null }],
    ['a signature that did not verify', { signingValid: false }],
    ['a capability token', { signingProtocol: 'capability' }],
  ])('%s', async (_who, over) => {
    for (const [tool, args] of [
      ['compute_job_status', REFERENCE],
      ['compute_job_cancel', CANCEL],
    ] as const) {
      const { failed, body } = await call(tool, args, over);
      expect([failed, body.error]).toEqual([true, 'agent_identity_required']);
    }
    untouched();
  });

  it('a call with no caller at all', async () => {
    expect(await handleComputeJobTool('compute_job_cancel', CANCEL, undefined)).toMatchObject({
      isError: true,
    });
    untouched();
  });

  it('an agent whose keys have all expired', async () => {
    key('key-a', { expiresAt: EARLIER });
    expect((await call('compute_job_cancel', CANCEL)).body.error).toBe('agent_identity_required');
    untouched();
  });

  it('a name that two different wallets hold', async () => {
    key('key-b', { walletAddress: `0x${'9'.repeat(40)}` });
    expect((await call('compute_job_status', REFERENCE)).body.error).toBe(
      'agent_identity_required'
    );
    untouched();
  });

  it('the server itself, which has no wallet of its own', async () => {
    key('key-s', { agentId: 'system', walletAddress: `0x${'8'.repeat(40)}` });
    const { body } = await call('compute_job_cancel', CANCEL, { signer: 'system' });
    expect(body.error).toBe('durable_wallet_identity_required');
    untouched();
  });

  it('a phone key: it may check, never cancel, until it has expired', async () => {
    key('phone', { capabilities: ['read', 'message'], expiresAt: LATER });
    expect((await call('compute_job_status', REFERENCE)).failed).toBe(false);
    expect((await call('compute_job_cancel', CANCEL)).body.error).toBe('capability_denied');
    expect(service.cancel).not.toHaveBeenCalled();
    key('phone', { capabilities: ['read', 'message'], expiresAt: EARLIER });
    expect((await call('compute_job_cancel', CANCEL)).failed).toBe(false);
  });

  it('a key that may not read', async () => {
    key('key-a', { capabilities: ['message'] });
    expect((await call('compute_job_status', REFERENCE)).body.error).toBe('capability_denied');
    untouched();
  });

  it('a guest, even in the admin room, a stranger, and a team that does not exist', async () => {
    const answers = [];
    for (const set of [
      () => join('agent_a', 'guest', true),
      () => join('agent_b', 'owner'),
      () => mockState.teamStore.clear(),
    ]) {
      set();
      answers.push((await call('compute_job_status', REFERENCE)).body);
      answers.push((await call('compute_job_cancel', CANCEL)).body);
    }
    expect(answers).toEqual(Array(6).fill({ error: 'permission_denied' }));
    untouched();
  });

  it('a read-only token that tries to cancel', async () => {
    expect((await call('compute_job_cancel', CANCEL, { scopes: ['tools:read'] })).failed).toBe(
      true
    );
    untouched();
  });
});

describe('what is refused', () => {
  it.each([
    ['compute_job_status', { ...REFERENCE, job_id: 'sha256:short' }],
    ['compute_job_status', { ...REFERENCE, attempt: 0 }],
    ['compute_job_status', { ...REFERENCE, attempt: '1' }],
    ['compute_job_status', { job_id: JOB }],
    ['compute_job_cancel', REFERENCE],
    ['compute_job_cancel', { ...CANCEL, job_receipt_id: 'latest' }],
  ])('%s with %j', async (tool, args) => {
    expect((await call(tool, args)).body.error).toMatch(/^invalid_compute_/);
    untouched();
  });

  it('a refusal by the service reads as a failure and says what to do', async () => {
    service.cancel.mockResolvedValue({ status: 409, publicJson: '{"error":"job_conflict"}' });
    expect(await call('compute_job_cancel', CANCEL)).toEqual({
      failed: true,
      body: { error: 'job_conflict', hint: expect.stringContaining('Check it again') },
    });
  });

  it('a broken service gives nothing away', async () => {
    const gone = { failed: true, body: { error: 'compute_service_unavailable' } };
    service.status.mockRejectedValueOnce(new Error('postgres://user:secret@host'));
    expect(await call('compute_job_status', REFERENCE)).toEqual(gone);
    service.status.mockResolvedValueOnce({ status: 200, publicJson: 'not json' });
    expect(await call('compute_job_status', REFERENCE)).toEqual(gone);
    service.status.mockResolvedValueOnce({ status: 500 as 503, publicJson: '{"trace":"x"}' });
    expect(await call('compute_job_status', REFERENCE)).toEqual(gone);
  });
});

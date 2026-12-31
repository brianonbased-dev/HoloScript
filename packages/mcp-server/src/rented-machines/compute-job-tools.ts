/**
 * Check and cancel a rented job from an AI agent, without a web page.
 *
 * The rules are the web routes' own: the caller is a known agent, a member of the
 * team whose role allows it, and sees another agent's job only as owner or lead.
 * There is no tool to start a job, so nothing here can spend.
 *
 * Everything that reaches rooms or the database loads when a tool is called, so
 * the server and its other tools start without it.
 */
import type { Tool } from '@modelcontextprotocol/sdk/types.js';

const jobProperties = {
  team_id: { type: 'string', description: 'The team the job belongs to.' },
  job_id: { type: 'string', description: 'The job number: "sha256:" and 64 characters.' },
  attempt: { type: 'integer', minimum: 1, description: 'Which attempt of the job. Default 1.' },
} as const;

export const computeJobTools: Tool[] = [
  {
    name: 'compute_job_status',
    description:
      'Check a rented-machine compute job: its state and its current jobReceiptId, which ' +
      'compute_job_cancel needs. Changes nothing. Needs a signed-in HoloMesh agent on the team. ' +
      'Returns: the job as JSON.',
    inputSchema: {
      type: 'object',
      properties: jobProperties,
      required: ['team_id', 'job_id'],
    },
  },
  {
    name: 'compute_job_cancel',
    description:
      'Cancel a rented-machine compute job that has not started (state preflighted or queued). ' +
      'It cannot stop a running job. Call compute_job_status first and pass the jobReceiptId it ' +
      'gives; if the job changed since then, the cancel is refused. Needs a signed-in HoloMesh ' +
      'agent on the team. Returns: the job as JSON.',
    inputSchema: {
      type: 'object',
      properties: {
        ...jobProperties,
        job_receipt_id: {
          type: 'string',
          description: 'The jobReceiptId from the latest compute_job_status.',
        },
      },
      required: ['team_id', 'job_id', 'job_receipt_id'],
    },
  },
];

const HINTS: Record<string, string> = {
  agent_identity_required:
    'Sign in as your own HoloMesh agent. A shared server key does not say which agent is calling.',
  capability_denied:
    'One of your working keys may not do this. A phone key can check jobs and never cancel them.',
  job_conflict: 'The job changed. Check it again and use the new jobReceiptId.',
  running_cancellation_requires_executor_evidence:
    'The job has already started, and this cannot stop a running job.',
};

/** What the server verified about the caller. Never read from the arguments. */
export interface ComputeJobToolCaller {
  readonly signingValid: boolean;
  readonly signer: string | null;
  readonly signingProtocol?: string;
}

function refuse(error: string, detail: Record<string, unknown> = {}) {
  const body = { error, ...detail, ...(HINTS[error] ? { hint: HINTS[error] } : {}) };
  return { content: [{ type: 'text', text: JSON.stringify(body, null, 2) }], isError: true };
}

export async function handleComputeJobTool(
  name: string,
  args: Record<string, unknown>,
  caller: ComputeJobToolCaller | undefined
): Promise<unknown | null> {
  if (name !== 'compute_job_status' && name !== 'compute_job_cancel') return null;
  const cancelling = name === 'compute_job_cancel';

  const rooms = await import('./rooms');
  const routes = await import('./compute-job-routes');

  // A capability token names a token, not an agent.
  const signer =
    caller?.signingValid && caller.signingProtocol !== 'capability' ? caller.signer : null;
  const resolved = rooms.resolveToolCaller(signer, cancelling ? 'sign' : 'read');
  if (!resolved.ok) return refuse(resolved.error);
  const principal = routes.mutationPrincipal(resolved.agent);
  if (!principal) return refuse('durable_wallet_identity_required');

  const teamId = routes.nonEmptyString(args.team_id);
  const jobId = routes.nonEmptyString(args.job_id);
  const attempt = routes.parseAttempt(args.attempt ?? 1);
  const receiptId = routes.nonEmptyString(args.job_receipt_id);
  if (
    !teamId ||
    !jobId ||
    !attempt ||
    !routes.CONTENT_DIGEST.test(jobId) ||
    (cancelling && !(receiptId && routes.CONTENT_DIGEST.test(receiptId)))
  ) {
    return refuse(cancelling ? 'invalid_compute_cancel_request' : 'invalid_compute_job_reference');
  }

  await rooms.reloadTeam(teamId);
  const team = rooms.teamStore.get(teamId);
  const may = (permission: string) =>
    Boolean(team && rooms.hasTeamPermission(team, principal.agentId, permission));
  // One answer for "no such team" and "not yours", so this does not reveal which teams exist.
  if (!may(cancelling ? 'compute:submit' : 'compute:read')) return refuse('permission_denied');

  const reference = {
    teamId,
    principal,
    canOperateAnyJob: may('compute:operate'),
    jobId,
    attempt,
  };
  try {
    const service = routes.activeComputeJobUserService();
    const response = cancelling
      ? await service.cancel({
          ...reference,
          expectedJobReceiptId: receiptId!,
          reasonCode: 'user_cancelled',
          // The same cancel of the same job state is one request, however often it is sent.
          idempotencyKey: `agent-cancel:${receiptId}`,
        })
      : await service.status(reference);
    const body = routes.publicBody(response);
    if (!body) return refuse('compute_service_unavailable');
    if (response.status >= 400) {
      const { error, ...detail } = body;
      return refuse(String(error ?? 'compute_service_unavailable'), detail);
    }
    return body;
  } catch {
    // Never expose compiler, signer, provider, database, or credential errors.
    return refuse('compute_service_unavailable');
  }
}

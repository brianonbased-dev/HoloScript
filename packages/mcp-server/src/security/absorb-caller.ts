/**
 * Who HoloAbsorb should think is asking. Its in-memory index can be one
 * caller's sent-in files, which must answer nobody else.
 */
import type { Caller } from '@holoscript/absorb-service/mcp';
import { callerMayNameHostPaths } from './host-path-args';
import { callerPrincipal, NO_CALLER_PRINCIPAL } from './tool-scopes';

type Ctx = { signer?: string | null; scopes?: readonly string[]; localCustody?: boolean };

export function absorbCaller(signingCtx: Ctx | undefined | null): Caller {
  const principal = callerPrincipal(signingCtx);
  // undefined is the stdio server's own user, the one person using this process.
  if (principal === undefined) return { principal: 'holoscript-mcp:stdio', mayNameFolders: true };
  return {
    // A caller with no name owns nothing: every other nameless caller would share it.
    ...(principal !== NO_CALLER_PRINCIPAL && { principal: `holoscript-mcp:caller:${principal}` }),
    mayNameFolders: callerMayNameHostPaths(signingCtx?.scopes, signingCtx?.localCustody),
  };
}

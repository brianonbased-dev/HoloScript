import { expect, it, vi } from 'vitest';
import { playerStore } from '../holomesh-door';
import { handleHololandMcpTool } from '../hololand-mcp-tools';

it('adding and revoking a player fail when the player cannot be saved', async () => {
  vi.spyOn(playerStore, 'setDurable').mockRejectedValue(new Error('postgres unavailable'));
  vi.spyOn(playerStore, 'getFresh').mockResolvedValue({ id: 'p', status: 'active' } as never);
  await expect(
    handleHololandMcpTool('hololand_provision_player', { name: 'New Player' })
  ).rejects.toThrow('postgres unavailable');
  await expect(handleHololandMcpTool('hololand_revoke_player', { playerId: 'p' })).rejects.toThrow(
    'postgres unavailable'
  );
});

/**
 * CspChannelTrait — v5.1
 * CSP channel communication.
 */
import type { TraitHandler, TraitContext, TraitEvent } from './TraitTypes';
import type { HSPlusNode } from '../types/HoloScriptPlus';
export interface CspChannelConfig {
  buffer_size: number;
}
export const cspChannelHandler: TraitHandler<CspChannelConfig> = {
  name: 'csp_channel',
  defaultConfig: { buffer_size: 10 },
  onAttach(node: HSPlusNode): void {
    node.__cspState = { channels: new Map<string, any[]>() };
  },
  onDetach(node: HSPlusNode): void {
    delete node.__cspState;
  },
  onUpdate(): void {},
  onEvent(
    node: HSPlusNode,
    config: CspChannelConfig,
    context: TraitContext,
    event: TraitEvent
  ): void {
    const state = node.__cspState as { channels: Map<string, any[]> } | undefined;
    if (!state) return;
    const t = typeof event === 'string' ? event : event.type;
    switch (t) {
      case 'csp:create':
        state.channels.set(event.channelId as string, []);
        context.emit?.('csp:created', { channelId: event.channelId });
        break;
      case 'csp:send': {
        const ch = state.channels.get(event.channelId as string);
        if (ch && ch.length < config.buffer_size) {
          ch.push(event.value);
          context.emit?.('csp:sent', { channelId: event.channelId, bufferUsed: ch.length });
        } else {
          // Not kept. The sender gets it back, to send again or to give up.
          context.emit?.('csp:blocked', {
            channelId: event.channelId,
            value: event.value,
            reason: ch ? 'full' : 'no_channel',
            bufferUsed: ch?.length ?? 0,
          });
        }
        break;
      }
      case 'csp:recv': {
        const ch = state.channels.get(event.channelId as string);
        const val = ch?.shift();
        context.emit?.('csp:received', {
          channelId: event.channelId,
          value: val,
          hasValue: val !== undefined,
        });
        break;
      }
    }
  },
};
export default cspChannelHandler;

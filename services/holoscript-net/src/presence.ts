/**
 * The page's own connection to this server, and the badge that reports it.
 *
 * The badge used to be fixed text ("Active Peer Connection: WebSocket OK") that showed the
 * same with the connection down. It now says only what the socket itself last reported.
 */
export type ConnectionState = 'connecting' | 'open' | 'closed';

export function watchConnection(
  socket: Pick<WebSocket, 'addEventListener'>,
  report: (state: ConnectionState) => void,
): void {
  socket.addEventListener('open', () => report('open'));
  // A failed connection fires "close" too, so this covers never having connected.
  socket.addEventListener('close', () => report('closed'));
}

export const CONNECTION_BADGE: Record<ConnectionState, { text: string; pill: string; dot: string }> = {
  connecting: {
    text: 'WebSocket: connecting',
    pill: 'bg-amber-500/10 border-amber-500/20 text-amber-300',
    dot: 'bg-amber-300 animate-pulse',
  },
  open: {
    text: 'WebSocket: connected',
    pill: 'bg-green-500/10 border-green-500/20 text-green-400',
    dot: 'bg-green-400 animate-pulse',
  },
  closed: {
    text: 'WebSocket: not connected',
    pill: 'bg-white/5 border-white/20 text-gray-300',
    dot: 'bg-gray-400',
  },
};

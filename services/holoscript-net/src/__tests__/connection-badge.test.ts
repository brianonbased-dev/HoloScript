import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONNECTION_BADGE, watchConnection, type ConnectionState } from '../presence';

function fakeSocket() {
  const socket = new EventTarget();
  const seen: ConnectionState[] = [];
  watchConnection(socket as unknown as WebSocket, (state) => seen.push(state));
  return { seen, fire: (name: string) => socket.dispatchEvent(new Event(name)) };
}

describe('the connection badge says what the connection is doing', () => {
  it('reports open, then closed when it drops', () => {
    const { seen, fire } = fakeSocket();
    expect(seen).toEqual([]);
    fire('open');
    expect(seen).toEqual(['open']);
    fire('close');
    expect(seen).toEqual(['open', 'closed']);
  });

  it('never reports open when the connection fails', () => {
    const { seen, fire } = fakeSocket();
    fire('error');
    fire('close');
    expect(seen).toEqual(['closed']);
  });

  it('says connected, in green, only when open', () => {
    expect(CONNECTION_BADGE.open.text).toMatch(/: connected$/);
    for (const state of ['connecting', 'closed'] as const) {
      expect(CONNECTION_BADGE[state].text).not.toMatch(/: connected$|OK/);
      expect(CONNECTION_BADGE[state].pill + CONNECTION_BADGE[state].dot).not.toContain('green');
    }
  });

  it('is what the page draws, from its real socket, and starts as connecting', () => {
    const app = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8');
    expect(app).toContain("useState<ConnectionState>('connecting')");
    expect(app).toContain('watchConnection(ws, setConnection)');
    expect(app).toContain('{CONNECTION_BADGE[connection].text}');
    expect(app).not.toMatch(/WebSocket OK|see others in real-time/);
  });
});

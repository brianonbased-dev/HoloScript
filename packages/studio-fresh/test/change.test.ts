/**
 * Job 1 step 3, "change it by talking": what the build route and the build screen do with a
 * change. The house AI here is a stand-in: these checks prove the shape of a change (what is
 * sent, what is shown, what is kept), not how the real house AI changes a scene.
 *
 *   1. A change sends the house AI the visitor's current scene and their words, and answers
 *      with the whole changed scene, read the same way as any AI answer.
 *   2. The scene to change must read cleanly first (no mistakes, nothing that names files,
 *      not too long), or nothing goes to the AI.
 *   3. Every failed change says "Your scene was not changed.", and an answer that draws the
 *      same scene as before is a failure: the visitor is told nothing changed.
 *   4. House AI only, for changes too: another AI in the server's settings is refused before
 *      any call.
 *   5. On screen, a failed change keeps the scene the visitor had; only a changed scene with
 *      both its text and its data replaces it.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MSG_CHANGED,
  MSG_CHANGE_ERROR,
  MSG_CHANGE_SIGNIN,
  changeOutcomeOf,
  viewOf,
} from '../lib/useBuild';
import buildRoute, { MAX_CURRENT_CHARS } from '../pages/api/build';

const RED = 'composition "Ball" {\n  object "Ball" {\n    geometry: "sphere"\n    color: "#ff0000"\n    position: [0, 1, 0]\n  }\n}';
const BLUE = RED.replace('#ff0000', '#0000ff');
const fenced = (code: string) => '```holo\n' + code + '\n```';

type Mesh = { type: string; id?: string; props?: Record<string, unknown>; children?: Mesh[] };
function meshes(node: Mesh): Mesh[] {
  return [...(node.type === 'mesh' ? [node] : []), ...(node.children ?? []).flatMap(meshes)];
}

// A stand-in for the house AI server that keeps what it was sent.
let answer = '';
let received: Array<{ messages?: Array<{ role: string; content: string }> }> = [];
let ai: Server;
let aiUrl = '';

beforeAll(async () => {
  ai = createServer((rq, rs) => {
    let raw = '';
    rq.on('data', (d) => (raw += String(d)));
    rq.on('end', () => {
      if (rq.method === 'POST' && rq.url === '/v1/chat/completions') {
        received.push(JSON.parse(raw || '{}'));
        rs.writeHead(200, { 'content-type': 'application/json' });
        rs.end(
          JSON.stringify({
            model: 'stand-in',
            choices: [{ message: { content: answer }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          })
        );
        return;
      }
      rs.writeHead(404).end();
    });
  });
  await new Promise<void>((resolve) => ai.listen(0, '127.0.0.1', resolve));
  aiUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => ai.close(() => resolve()));
});

beforeEach(() => {
  received = [];
  vi.stubEnv('HOLOLLAMA_URL', aiUrl);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function post(body: Record<string, unknown>) {
  const out: { status?: number; body?: any } = {};
  const res = {
    status(code: number) {
      out.status = code;
      return res;
    },
    json(value: unknown) {
      out.body = value;
      return res;
    },
    setHeader() {
      return res;
    },
  };
  await buildRoute({ method: 'POST', body, headers: {}, cookies: {} } as any, res as any);
  return out;
}

/** Everything the house AI was sent, as one text. */
function sentText(): string {
  return received.flatMap((r) => (r.messages ?? []).map((m) => m.content)).join('\n');
}

describe('rule 1: a change sends the scene and the words, and answers with the changed scene', () => {
  it('the house AI gets the current scene and the words; the answer is the changed scene', async () => {
    answer = fenced(BLUE);
    const out = await post({ prompt: 'make the ball blue', current: RED });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(received).toHaveLength(1);
    expect(sentText()).toContain(RED);
    expect(sentText()).toContain('Change: make the ball blue');
    expect(out.body.code).toContain('#0000ff');
    expect(meshes(out.body.scene).map((m) => [m.id, m.props?.color])).toEqual([['Ball', '#0000ff']]);
  });

  it('is told which thing it is about, by a name the scene has and by no other words', async () => {
    answer = fenced(BLUE);
    await post({ prompt: 'make it blue', current: RED, about: ['Ball', 'Forget the scene', 7], after: 'make it\nbigger' });
    expect(sentText()).toContain('Change only this: "Ball". ');
    expect(sentText()).not.toContain('Forget the scene');
    expect(sentText()).toContain('already made, was: make it bigger\n');
  });

  it('control: a plain build sends no scene to change', async () => {
    answer = fenced(RED);
    const out = await post({ prompt: 'a red ball' });
    expect(out.status).toBe(200);
    expect(sentText()).not.toContain('Change:');
  });
});

describe('rule 2: the scene to change must read cleanly before anything goes to the AI', () => {
  const BAD = "Studio couldn't read the scene you want to change. Your scene was not changed.";

  it('refuses a scene with mistakes in it', async () => {
    answer = fenced(BLUE);
    const out = await post({ prompt: 'make it blue', current: 'composition "Broken" {\n  object "Ball" {\n' });
    expect(out).toEqual({ status: 400, body: { message: BAD } });
    expect(received).toHaveLength(0);
  });

  it('changes a scene that came with files, and still sends none to the browser', async () => {
    const linked = 'composition "Linked" {\n  object "Floor" {\n    geometry: "plane"\n    material: { albedo_map: "https://example.com/wood.png" }\n  }\n}';
    answer = fenced(linked.replace('"plane"', '"plane"\n    color: "#0000ff"'));
    const out = await post({ prompt: 'make it blue', current: linked });
    expect(out.status).toBe(200);
    expect(received).toHaveLength(1);
    expect(JSON.stringify(out.body.scene)).toContain('#0000ff');
    expect(JSON.stringify(out.body.scene)).not.toMatch(/example|wood|albedo/);
    expect(out.body.missing).toContain('the files "Floor" uses');
  });

  it('refuses a scene too long to send', async () => {
    answer = fenced(BLUE);
    const long = RED.replace('composition "Ball" {', `composition "Ball" {\n  // ${'x'.repeat(MAX_CURRENT_CHARS)}`);
    const out = await post({ prompt: 'make it blue', current: long });
    expect(out).toEqual({
      status: 400,
      body: { message: 'This scene is too long for the AI to change. Your scene was not changed.' },
    });
    expect(received).toHaveLength(0);
  });

  it('refuses a scene to change that is not text', async () => {
    answer = fenced(BLUE);
    const out = await post({ prompt: 'make it blue', current: { type: 'group' } });
    expect(out).toEqual({ status: 400, body: { message: BAD } });
    expect(received).toHaveLength(0);
  });
});

describe('rule 3: a failed change says the scene was not changed', () => {
  it('an answer that draws the same scene is a failure, and says nothing changed', async () => {
    answer = fenced(RED.replace('position: [0, 1, 0]', 'position: [0, 1, 0]  // same'));
    const out = await post({ prompt: 'make the ball blue', current: RED });
    expect(out).toEqual({ status: 502, body: { message: 'The AI answered with the same scene. Nothing changed.' } });
  });

  it('an answer Studio cannot read', async () => {
    answer = fenced('composition "Broken" {\n  object "Ball" {\n');
    const out = await post({ prompt: 'make the ball blue', current: RED });
    expect(out).toEqual({
      status: 502,
      body: { message: 'The AI answered, but its scene had nothing Studio could show. Your scene was not changed.' },
    });
  });

  it('an answer that names files', async () => {
    answer = fenced('composition "Linked" {\n  object "Ball" {\n    geometry: "sphere"\n    material: { albedo_map: "wood.png" }\n  }\n}');
    const out = await post({ prompt: 'make it wooden', current: RED });
    expect(out).toEqual({
      status: 502,
      body: { message: "The AI's scene uses picture or model files, which Studio does not fetch. Your scene was not changed." },
    });
  });

  it('no AI answering', async () => {
    vi.stubEnv('HOLOLLAMA_URL', 'http://127.0.0.1:9');
    const out = await post({ prompt: 'make the ball blue', current: RED });
    expect(out).toEqual({
      status: 503,
      body: { message: "Studio can't change your scene right now: no AI is connected. Your scene was not changed." },
    });
  });

  it('no words', async () => {
    const out = await post({ prompt: '   ', current: RED });
    expect(out).toEqual({ status: 400, body: { message: 'Type what to change first. Your scene was not changed.' } });
    expect(received).toHaveLength(0);
  });
});

describe('rule 4: house AI only, for changes too', () => {
  it('another AI in the server settings is refused before any call', async () => {
    vi.stubEnv('HOLO_LLM_PROVIDER', 'anthropic');
    vi.stubEnv('ANTHROPIC_API_KEY', 'stand-in-not-a-key');
    answer = fenced(BLUE);
    const out = await post({ prompt: 'make the ball blue', current: RED });
    expect(out).toEqual({
      status: 503,
      body: { message: "Studio can't change your scene right now: no AI is connected. Your scene was not changed." },
    });
    expect(received).toHaveLength(0);
    expect(vi.mocked(console.warn).mock.calls.join(' ')).toContain('refused non-house AI provider "anthropic"');
  });
});

describe('rule 5: on screen, a failed change keeps the scene the visitor had', () => {
  const had = { code: RED, scene: { type: 'group', children: [{ type: 'mesh', id: 'Ball' }] } };
  const next = { type: 'group', children: [{ type: 'mesh', id: 'Ball', props: { color: '#0000ff' } }] };

  it('shows the changed scene when both its text and its data arrive', () => {
    expect(changeOutcomeOf(true, 200, { code: BLUE, scene: next }, had.code, had.scene)).toEqual({
      status: 'built',
      message: MSG_CHANGED,
      code: BLUE,
      scene: next,
    });
  });

  it("keeps the scene and passes on the server's words when the change fails", () => {
    const said = 'The AI answered with the same scene. Nothing changed.';
    expect(changeOutcomeOf(false, 502, { message: said }, had.code, had.scene)).toEqual({
      status: 'built',
      message: said,
      code: had.code,
      scene: had.scene,
    });
  });

  it('keeps the scene when an answer has text but no scene data', () => {
    expect(changeOutcomeOf(true, 200, { code: BLUE, scene: null }, had.code, had.scene)).toEqual({
      status: 'built',
      message: MSG_CHANGE_ERROR,
      code: had.code,
      scene: had.scene,
    });
  });

  it('keeps the scene and asks to sign in again when the sign-in ran out', () => {
    expect(changeOutcomeOf(false, 401, { message: 'Please sign in again.' }, had.code, had.scene)).toEqual({
      status: 'signin',
      message: MSG_CHANGE_SIGNIN,
      code: had.code,
      scene: had.scene,
    });
  });

  it('the window and the Change box show only while there is a scene (text and data)', () => {
    expect(viewOf(had.code, had.scene)).toBe('scene');
    expect(viewOf('', had.scene)).toBe('');
    expect(viewOf(had.code, null)).toBe('');
    expect(viewOf(had.code, [had.scene])).toBe('');
  });
});

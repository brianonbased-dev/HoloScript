/**
 * POST /api/build: turn a plain-words description into a HoloScript scene, or change the
 * scene the visitor already has (Job 1 step 3, "change it by talking").
 *
 * To change a scene, the visitor's page sends it back as `current` with the words. It
 * must read cleanly here first (the same reading as an AI answer), or nothing is sent to
 * the AI. The house AI gets the scene and the words and answers with the whole changed
 * scene. The page also says which things the words are about (`about`, from lib/whichOne.ts) and what
 * the change before was (`after`). Every failure of a change says "Your scene was not changed.", and an answer that
 * draws the same scene as before is a failure too: the visitor is told nothing changed.
 *
 * The answer carries the scene twice: as the text the AI wrote (code) and as scene data
 * the 3D window draws (scene, from lib/sceneFromCode.ts). A scene Studio cannot read in
 * full, or one with nothing in it to see, is a failure like any other: no scene. Picture, model
 * and sound files are never sent on: the window would make the visitor's browser fetch them. When
 * the visitor's own scene names some, the rest of it is shown with a wire box in each one's place,
 * and the page names them. An AI answer that brings in files is a failure.
 *
 * To open a scene the visitor already has, written by them or by their own AI agent, the page
 * sends it as `open`. It goes through the same sign-in and the same reading, and no AI is asked:
 * Studio can be used with no house AI (Joseph's ruling, 2026-12-22). Text of the files its parts
 * come from may follow it (lib/gatherParts.ts). It is only read; nothing it names is fetched.
 *
 * What the scene asks for that the window cannot show goes along as `missing`, and the page
 * says it (lib/whatStudioShows.ts). The house AI is told the same list before it writes.
 *
 * Plain answers only. Every failure says what happened and that nothing was made,
 * in words a visitor can read. No developer text, and never a made-up scene.
 *
 * On a server (production) it needs a signed-in visitor: it is switched off until
 * sign-in is switched on (lib/auth.ts), and then a missing or expired sign-in gets
 * "Please sign in again." instead of a bare refusal. Only the new Studio's own session
 * counts (lib/session.ts); old Studio's is not read. Run on your own computer
 * (development), it needs no sign-in: Joseph's sovereign ruling, 2026-12-21.
 *
 * House AI only (Joseph's ruling 2026-12-20): Brittney runs on the house model server
 * (HoloLlama / HoloServe). Anthropic or any other outside AI is refused before any call,
 * even if the server's settings point at one, so no scene can spend on an outside AI.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { resolveSovereignProvider } from '@holoscript/llm-provider';
import { getToken } from 'next-auth/jwt';
import { minimalClaims, signInState } from '../../lib/auth';
import { SESSION_COOKIE } from '../../lib/session';
import { gatherParts } from '../../lib/gatherParts';
import { mendedCode, MAX_SCENE_CHARS, readScene } from '../../lib/sceneFromCode';
import { plainLine } from '../../lib/whatChanged';
import { thingsIn } from '../../lib/whichOne';
import { notShownNote, studioGuide } from '../../lib/whatStudioShows';

export const MAX_PROMPT_CHARS = 2000;
/** A scene sent back to be changed. The house AI's answers stop near 8,000 characters. */
export const MAX_CURRENT_CHARS = 20_000;
export const HOUSE_AI = new Set(['holollama', 'holoserve']);
const TIMEOUT_MS = 60_000;
/** A scene that names files shows without them, each place marked (lib/sceneFromCode.ts). */
const STAND_INS = { standIns: true };

const MSG = {
  method: 'Use POST to build a scene.',
  empty: 'Type what you want to see first.',
  tooLong: `That description is too long. Keep it under ${MAX_PROMPT_CHARS.toLocaleString('en-US')} characters.`,
  off: 'Building is switched off on this server until sign-in opens. Nothing was made.',
  signIn: 'Please sign in again.',
  unavailable: "Studio can't build right now: no AI is connected. Nothing was made.",
  slow: 'The AI took too long to answer. Nothing was made.',
  noScene: 'The AI answered, but not with a scene. Nothing was made.',
  unreadable: 'The AI answered, but its scene had nothing Studio could show. Nothing was made.',
  files: "The AI's scene uses picture or model files, which Studio does not fetch. Nothing was made.",
} as const;

/** The same answers for a change: the visitor still has the scene they had. */
const CHANGE_MSG = {
  ...MSG,
  empty: 'Type what to change first. Your scene was not changed.',
  tooLong: `That is too long. Keep it under ${MAX_PROMPT_CHARS.toLocaleString('en-US')} characters. Your scene was not changed.`,
  off: 'Changing is switched off on this server until sign-in opens. Your scene was not changed.',
  unavailable: "Studio can't change your scene right now: no AI is connected. Your scene was not changed.",
  slow: 'The AI took too long to answer. Your scene was not changed.',
  noScene: 'The AI answered, but not with a scene. Your scene was not changed.',
  unreadable: 'The AI answered, but its scene had nothing Studio could show. Your scene was not changed.',
  files: "The AI's scene uses picture or model files, which Studio does not fetch. Your scene was not changed.",
  longCurrent: 'This scene is too long for the AI to change. Your scene was not changed.',
  badCurrent: "Studio couldn't read the scene you want to change. Your scene was not changed.",
  same: 'The AI answered with the same scene. Nothing changed.',
} as const;

/** The answers for a scene the visitor pastes in. */
const OPEN_MSG = {
  ...MSG,
  empty: 'Paste a scene written in HoloScript first.',
  tooLong: `That scene is too long. Keep it under ${MAX_SCENE_CHARS.toLocaleString('en-US')} characters. Nothing was opened.`,
  off: 'Opening a scene is switched off on this server until sign-in opens. Nothing was opened.',
  nothing: 'Studio read that, but there is nothing in it to see. Nothing was opened.',
  files: 'That scene uses picture or model files, which Studio does not fetch. Nothing was opened.',
} as const;

/** Opens a scene the visitor pasted. No AI. */
function open(pasted: unknown, res: NextApiResponse<Reply>) {
  const text = typeof pasted === 'string' ? pasted.trim() : '';
  if (!text) return res.status(400).json({ message: OPEN_MSG.empty });
  if (text.length > MAX_SCENE_CHARS) return res.status(400).json({ message: OPEN_MSG.tooLong });
  const code = gatherParts(text).trim();
  const reading = readScene(code, STAND_INS);
  if (reading.ok) return res.status(200).json({ code, scene: reading.scene, missing: reading.missing });
  if (reading.why === 'files') return res.status(400).json({ message: OPEN_MSG.files });
  if (reading.why === 'empty') return res.status(400).json({ message: OPEN_MSG.nothing + notShownNote(reading.missing ?? []) });
  if (reading.wrong) return res.status(400).json({ message: `${reading.file}${reading.line ? `, line ${reading.line}` : ''}: ${reading.wrong}. Nothing was opened.` });
  // Gathering moves lines, so the line is counted in the text as it was pasted.
  const asPasted = code === text ? reading : readScene(text, STAND_INS);
  const line = asPasted.ok ? undefined : asPasted.line;
  const where = line ? ` The trouble starts near line ${line}.` : '';
  return res.status(400).json({ message: `Studio couldn't read that as a HoloScript scene.${where} Nothing was opened.` });
}

/** Changes one number of the scene, when the visitor said yes to what the scene offers. No AI. */
function mend(code: unknown, change: unknown, res: NextApiResponse<Reply>) {
  const mended = typeof code === 'string' ? mendedCode(code, change) : null;
  const reading = mended === null ? null : readScene(mended, STAND_INS);
  if (mended === null || !reading?.ok) return res.status(400).json({ message: "Studio couldn't make that change. Your scene was not changed." });
  return res.status(200).json({ code: mended, scene: reading.scene, missing: reading.missing });
}

/** What the house AI is asked for a change: the whole scene back, with only the asked-for change. */
export function changeRequest(current: string, words: string, about: readonly string[] = [], after = ''): string {
  const named = about.map((path) => path.split('/').reverse().map((name) => JSON.stringify(name)).join(' in ')).join(', ');
  return [
    'Here is a HoloScript scene:',
    '```holo',
    current,
    '```',
    'Change it as asked below. Keep everything else the same. Answer with the whole changed scene.',
    ...(after ? [`The change before this one, already made, was: ${after}`] : []),
    ...(named ? [`Change only this: ${named}. Nothing else in the scene may look different.`] : []),
    ...(named && /\busing\b/.test(current) ? ['Objects made from one template share it, so leave the template as it is. To change a part of one object, write that part again inside that object, with its name and only what is different. Size and color do not pass from an object to its parts: to make all of it bigger or another color, change each part.'] : []),
    `Change: ${words}`,
  ].join('\n');
}

type Reply = { code: string; scene: unknown; missing?: string[] } | { message: string; signIn?: string };

function timeout(ms: number): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

export default async function handler(req: NextApiRequest, res: NextApiResponse<Reply>) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ message: MSG.method });
  }
  const body = req.body as { prompt?: unknown; current?: unknown; open?: unknown; mend?: unknown; about?: unknown; after?: unknown } | undefined;
  const opening = body?.open !== undefined;
  const changing = body?.current !== undefined;
  const say = opening ? OPEN_MSG : changing ? CHANGE_MSG : MSG;
  if (process.env.NODE_ENV === 'production') {
    const signIn = signInState();
    if (!signIn.on) return res.status(503).json({ message: say.off });
    const token = await getToken({ req, secret: signIn.secret, cookieName: SESSION_COOKIE }).catch(() => null);
    if (!minimalClaims(token as Record<string, unknown> | null)) {
      return res.status(401).json({ message: MSG.signIn, signIn: '/signin' });
    }
  }

  if (opening && body?.mend !== undefined) return mend(body.open, body.mend, res);
  if (opening) return open(body?.open, res);

  const raw = body?.prompt;
  const prompt = typeof raw === 'string' ? raw.trim() : '';
  if (!prompt) return res.status(400).json({ message: say.empty });
  if (prompt.length > MAX_PROMPT_CHARS) return res.status(400).json({ message: say.tooLong });

  // A scene to change must read cleanly here before anything goes to the AI.
  let current = '';
  let currentScene: unknown = null;
  let hasFiles = false;
  let about: string[] = [];
  if (changing) {
    current = typeof body?.current === 'string' ? body.current.trim() : '';
    if (current.length > MAX_CURRENT_CHARS) return res.status(400).json({ message: CHANGE_MSG.longCurrent });
    const reading = readScene(current, STAND_INS);
    if (!reading.ok) return res.status(400).json({ message: CHANGE_MSG.badCurrent });
    currentScene = reading.scene;
    hasFiles = !readScene(current).ok;
    // Only names the scene has go to the AI.
    const asked = Array.isArray(body?.about) ? body.about : [];
    about = thingsIn(currentScene, current).map(({ path }) => path).filter((path) => asked.includes(path));
  }

  let resolved;
  try {
    resolved = resolveSovereignProvider();
  } catch {
    return res.status(503).json({ message: say.unavailable });
  }
  if (!HOUSE_AI.has(resolved.providerName) || resolved.frontierFallback || resolved.hostedBridge) {
    // A visitor sees the same plain answer; the server log says why.
    console.warn(`[studio-fresh] refused non-house AI provider "${resolved.providerName}"`);
    return res.status(503).json({ message: say.unavailable });
  }
  const provider = resolved.provider;

  let result: { code?: unknown };
  try {
    result = await Promise.race([
      provider.generateHoloScript({
        prompt: `${studioGuide()}\n\n${changing ? changeRequest(current, prompt, about, plainLine(body?.after, MAX_PROMPT_CHARS)) : `Request: ${prompt}`}`,
        targetFormat: 'holo',
      }),
      timeout(TIMEOUT_MS),
    ]);
  } catch (err) {
    if (err instanceof Error && err.message === 'timeout') {
      return res.status(504).json({ message: say.slow });
    }
    // Connection refused, missing key, unknown host: to a visitor these all mean no AI answered.
    return res.status(503).json({ message: say.unavailable });
  }

  const code = typeof result?.code === 'string' ? result.code.trim() : '';
  if (!code) return res.status(502).json({ message: say.noScene });
  // The house AI is told to use no files. It may only keep the ones the visitor's scene came with.
  const reading = readScene(code, hasFiles || readScene(code).ok ? STAND_INS : {});
  if (!reading.ok) {
    return res.status(502).json({
      message: reading.why === 'files' ? say.files : say.unreadable + notShownNote(reading.missing ?? []),
    });
  }
  if (changing && JSON.stringify(reading.scene) === JSON.stringify(currentScene)) {
    return res.status(502).json({ message: CHANGE_MSG.same + notShownNote(reading.missing) });
  }
  return res.status(200).json({ code, scene: reading.scene, missing: reading.missing });
}

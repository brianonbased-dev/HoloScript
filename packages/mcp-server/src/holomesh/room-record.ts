/**
 * The room record: every team message, once, in the order it was saved.
 *
 * It uses the House protocol's event log (Knowledge Home, `protocol/`): one
 * JSON event per line, each naming the hash of the one before it, with the
 * content beside the log under `artifacts/<sha256>`. A changed, removed,
 * inserted or reordered line breaks the chain.
 *
 * The event holds no text and no message id, only the hash of the message. A copy
 * of a room can therefore leave out private mail and still be checked throughout.
 *
 * What it does not show: who wrote a message (nothing is signed), and a log
 * whose newest lines were cut off or that was rewritten from start to end. For
 * those, keep the tip somewhere else and pass it to `checkRoomRecord`.
 */
import { createHash, randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { hasExplicitRecipient } from './message-addressing';
import type { TeamMessage } from './types';

export const ROOM_COPY_FORMAT = 'house-room/1';
const START = '0'.repeat(64);

export interface RoomEntry {
  seq: number;
  messageId: string;
  hash: string;
  /** The event exactly as hashed. */
  event: string;
  /** The message as hashed. Absent in a copy that leaves it out. */
  artifact?: string;
}

/** A room in one file, for carriers that move single files. */
export interface RoomCopy {
  format: typeof ROOM_COPY_FORMAT;
  room: string;
  /** Hash of the event before the first one here; all zeros at the start of the room. */
  prev_hash: string;
  tip: string;
  events: string[];
  artifacts: Record<string, string>;
}

export interface RoomCheck {
  ok: boolean;
  /** Number of the first line. Above 1, this is only a later part of the room. */
  from: number;
  count: number;
  tip: string;
  /** Private messages this copy names but does not contain. */
  withheld: number;
  errors: string[];
}

export const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== 'object') return value;
  const source = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(source)
      .sort()
      .map((key) => [key, sorted(source[key])])
  );
}

/**
 * The same bytes as the protocol's `canon()` in Python: sorted keys, no spaces,
 * everything outside printable ASCII escaped. Events hold only text, whole
 * numbers and true/false, because the two languages print fractions differently.
 */
export function canonical(value: unknown): string {
  return JSON.stringify(sorted(value)).replace(
    /[\u007f-\uffff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

/** The message without the marks that change after it was sent. */
function fixedPart(message: TeamMessage): Omit<TeamMessage, 'readBy' | 'readAt' | 'archivedBy'> {
  const { readBy: _readBy, readAt: _readAt, archivedBy: _archivedBy, ...rest } = message;
  return rest;
}

/** Continue a room after `tip`. `late` marks messages saved before they were recorded. */
export function nextEntries(
  room: string,
  tip: { seq: number; hash: string } | undefined,
  messages: readonly TeamMessage[],
  late: (message: TeamMessage) => boolean = () => false
): RoomEntry[] {
  let seq = tip?.seq ?? 0;
  let previous = tip?.hash ?? START;
  return messages.map((message) => {
    // The random part keeps a short private text from being guessed from its hash.
    const artifact = canonical({
      salt: randomBytes(16).toString('hex'),
      message: fixedPart(message),
    });
    const body = {
      type: 'message',
      room,
      seq: ++seq,
      created_at: message.createdAt,
      actor_id: message.fromAgentId,
      message_type: message.messageType,
      artifact_sha256: sha256(artifact),
      prev_hash: previous,
      ...(hasExplicitRecipient(message) ? { private: true } : {}),
      ...(late(message) ? { late: true } : {}),
    };
    previous = sha256(canonical(body));
    return {
      seq,
      messageId: message.id,
      hash: previous,
      event: canonical({ ...body, event_hash: previous }),
      artifact,
    };
  });
}

/**
 * Check a room, or a run of it that starts after `previous`.
 * `tip` is the last hash as kept elsewhere; `messages` is the live list, which
 * must agree with the record.
 */
export function checkRoomRecord(
  entries: readonly Pick<RoomEntry, 'event' | 'artifact'>[],
  known: { previous?: string; tip?: string; messages?: readonly TeamMessage[] } = {}
): RoomCheck {
  const errors: string[] = [];
  const live = new Map((known.messages ?? []).map((message) => [message.id, message]));
  let previous = known.previous ?? START;
  let last: { room: unknown; seq: number } | undefined;
  let from = 0;
  let withheld = 0;
  entries.forEach(({ event, artifact }, index) => {
    const wrong = (what: string) => errors.push(`line ${index + 1}: ${what}`);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(event);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    } catch {
      wrong('not readable');
      previous = '';
      return;
    }
    const { event_hash: hash, ...body } = parsed;
    if (parsed.prev_hash !== previous) wrong('broken chain');
    if (hash !== sha256(canonical(body)) || canonical(parsed) !== event) wrong('bad hash');
    if (parsed.type !== 'message') wrong('unknown type');
    if (last ? parsed.seq !== last.seq + 1 : previous === START && parsed.seq !== 1) {
      wrong('wrong number');
    }
    if (last && parsed.room !== last.room) wrong('another room');
    from ||= Number(parsed.seq);
    last = { room: parsed.room, seq: Number(parsed.seq) };
    previous = String(hash);

    if (artifact === undefined) {
      if (parsed.private === true) withheld += 1;
      else wrong('message missing');
      return;
    }
    if (sha256(artifact) !== parsed.artifact_sha256) {
      wrong('message changed');
      return;
    }
    const recorded = JSON.parse(artifact).message as TeamMessage;
    const message = live.get(recorded.id);
    if (message && canonical(recorded) !== canonical(fixedPart(message))) {
      wrong('the live message differs from the record');
    }
  });
  if (known.tip !== undefined && known.tip !== previous) {
    errors.push('the end is not the expected one');
  }
  return { ok: errors.length === 0, from, count: entries.length, tip: previous, withheld, errors };
}

/** One-file copy. `maySee` decides which private messages travel with their text. */
export function copyRoom(
  room: string,
  entries: readonly RoomEntry[],
  maySee: (message: TeamMessage) => boolean
): RoomCopy {
  const artifacts: Record<string, string> = {};
  for (const { event, artifact } of entries) {
    if (artifact === undefined) continue;
    const { private: isPrivate, artifact_sha256: hash } = JSON.parse(event);
    if (!isPrivate || maySee(JSON.parse(artifact).message)) artifacts[hash] = artifact;
  }
  return {
    format: ROOM_COPY_FORMAT,
    room,
    prev_hash: entries.length ? JSON.parse(entries[0].event).prev_hash : START,
    tip: entries.at(-1)?.hash ?? START,
    events: entries.map((entry) => entry.event),
    artifacts,
  };
}

// ── An ordinary folder ───────────────────────────────────────────────────────

const LOG = 'events.ndjson';

/** Open a room from a folder (`events.ndjson` and `artifacts/`) or a one-file copy. */
export function openRoom(place: string): {
  entries: Pick<RoomEntry, 'event' | 'artifact'>[];
  /** Pass to `checkRoomRecord`. A one-file copy names its own start and end. */
  known: { previous?: string; tip?: string };
} {
  if (fs.statSync(place).isFile()) {
    const copy = JSON.parse(fs.readFileSync(place, 'utf-8')) as RoomCopy;
    if (copy.format !== ROOM_COPY_FORMAT) throw new Error(`not a room copy: ${place}`);
    return {
      entries: copy.events.map((event) => ({ event, artifact: artifactOf(event, copy.artifacts) })),
      known: { previous: copy.prev_hash, tip: copy.tip },
    };
  }
  const events = fs.readFileSync(path.join(place, LOG), 'utf-8').split('\n').filter(Boolean);
  return {
    entries: events.map((event) => {
      const hash = artifactHash(event);
      const file = hash && path.join(place, 'artifacts', hash);
      const artifact = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : undefined;
      return { event, artifact };
    }),
    known: {},
  };
}

/** The named artifact, only when the name is a plain hash and never a path. */
function artifactHash(event: string): string | undefined {
  try {
    const hash = JSON.parse(event)?.artifact_sha256;
    return typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash) ? hash : undefined;
  } catch {
    return undefined;
  }
}

function artifactOf(event: string, artifacts: Record<string, string>): string | undefined {
  const hash = artifactHash(event);
  return hash && Object.hasOwn(artifacts, hash) ? artifacts[hash] : undefined;
}

/** Add entries to a room folder. The text goes first, so a line never names a missing file. */
export function appendToRoomFolder(folder: string, entries: readonly RoomEntry[]): void {
  if (entries.length === 0) return;
  fs.mkdirSync(path.join(folder, 'artifacts'), { recursive: true });
  for (const { artifact } of entries) {
    if (artifact !== undefined) {
      fs.writeFileSync(path.join(folder, 'artifacts', sha256(artifact)), artifact, 'utf-8');
    }
  }
  fs.appendFileSync(
    path.join(folder, LOG),
    entries.map((entry) => `${entry.event}\n`).join(''),
    'utf-8'
  );
}

/**
 * Rooms kept as folders, for a server that runs without a database. One server
 * owns the folder; two would each continue the log from their own last line.
 */
export class RoomFolders {
  private readonly rooms = new Map<string, { ids: Set<string>; seq: number; hash: string }>();

  constructor(private readonly root: string) {}

  /** `encodeURIComponent` leaves only dots that could step out of the root. */
  folder(room: string): string {
    return path.join(this.root, encodeURIComponent(room).replace(/\./g, '%2E'));
  }

  private open(room: string) {
    let known = this.rooms.get(room);
    if (!known) {
      known = { ids: new Set(), seq: 0, hash: START };
      const log = path.join(this.folder(room), LOG);
      if (fs.existsSync(log)) {
        // Lines are added only after their text, so every whole line has its message here.
        const text = fs.readFileSync(log, 'utf-8');
        const whole = text.slice(0, text.lastIndexOf('\n') + 1);
        // A line cut short by a crash was never complete. Adding after it would ruin the next one.
        if (whole !== text) fs.writeFileSync(log, whole, 'utf-8');
        for (const entry of this.lines(room)) {
          known.ids.add(entry.messageId);
          known.seq = entry.seq;
          known.hash = entry.hash;
        }
      }
      this.rooms.set(room, known);
    }
    return known;
  }

  record(room: string, messages: readonly TeamMessage[]): void {
    const known = this.open(room);
    const fresh = messages.filter((message) => !known.ids.has(message.id));
    const entries = nextEntries(room, known.seq ? known : undefined, fresh);
    try {
      appendToRoomFolder(this.folder(room), entries);
    } catch (error) {
      // What reached the disk is unknown. Read it again before the next line.
      this.rooms.delete(room);
      throw error;
    }
    for (const entry of entries) {
      known.ids.add(entry.messageId);
      known.seq = entry.seq;
      known.hash = entry.hash;
    }
  }

  private lines(room: string): RoomEntry[] {
    return openRoom(this.folder(room)).entries.map(({ event, artifact }) => {
      const { seq, event_hash: hash } = JSON.parse(event);
      const messageId = artifact ? JSON.parse(artifact).message.id : '';
      return { seq, messageId, hash, event, artifact };
    });
  }

  read(room: string, after: number, limit: number): RoomEntry[] {
    if (!fs.existsSync(path.join(this.folder(room), LOG))) return [];
    return this.lines(room).slice(after, after + limit);
  }
}

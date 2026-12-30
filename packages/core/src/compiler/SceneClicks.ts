/**
 * SceneClicks: what a click, or pointing at a thing, does in the files for game engines.
 *
 * SceneReactions.ts reads the steps, the same ones that Studio follows. Here each becomes something
 * an engine can do at once: put a thing somewhere, change a look, start an animation, or choose by
 * how a thing is now. A reaction with a step that cannot be done is left out whole and named, as in
 * Studio, so that nobody gets half of it.
 */
import type {
  HoloComposition,
  HoloObjectDecl,
  HoloSpatialGroup,
} from '../parser/HoloCompositionTypes';
import { colorNumbers } from './colorNumbers';
import { canAnimate, type SceneAnimation } from './SceneAnimation';
import {
  engineClips,
  quaternionOf,
  readMoves,
  writes,
  type EngineClip,
  type EngineLine,
  type Moves,
  type Rest,
} from './SceneClips';
import { readSceneMotion } from './SceneMotion';
import {
  readLook,
  readMemories,
  readSceneReactions,
  sameLook,
  unsaidLook,
  thatMatter,
  everyStep,
  type SceneAsk,
  type SceneChoice,
  type SceneLook,
  type SceneLookValue,
  type SceneMemory,
  type SceneMoment,
  type SceneStep,
  type SceneReaction,
} from './SceneReactions';
import { drawsNothing, modelFile } from './SceneShapes';

export type ClickKind = 'shape' | 'text' | 'model' | 'group' | 'light';
/** `glow` is the colour of a glow, and `strength` how strong it is. `paint` leaves alone what is seen. */
export type ClickChange =
  'position' | 'turn' | 'scale' | 'paint' | 'seen' | 'glow' | 'strength' | 'visible';
export type ClickStep =
  | { set: ClickChange; of: string; kind: ClickKind; to: number[]; now: Now }
  | { play: string; now?: Now }
  /** Something is remembered, and nothing is seen of it yet. */
  | { now: Now }
  | { ask: Now; not: boolean; yes: ClickStep[]; no: ClickStep[] };
/** How a look of a thing is, for a later step that asks: `Ball.color` and `"#cc3333"`. */
export interface Now {
  look: string;
  is: string;
  of: string;
  about: SceneLook | SceneMemory;
}
export interface ClickReaction {
  of: string;
  on: SceneMoment;
  steps: ClickStep[];
}
export interface ClickedThing {
  clips: EngineClip[];
  /** Every value a step gives a look, so that a surface is made ready for it. Not a clip to play. */
  looks: EngineClip;
}

type Properties = { key: string; value: unknown }[];
interface Thing {
  name: string;
  kind: ClickKind;
  properties: Properties;
  moves: Moves | null;
  /** What it does by itself or when it is started, but for the one word of `animate`. */
  own: SceneAnimation[];
  rest: Rest;
  reactions: SceneReaction[];
  /** The words `animate` can be here, when a step changes it. */
  words: string[];
  /** What it remembers, as it is at first. */
  remembers: Readonly<Record<string, SceneLookValue>>;
}
/** The scene itself, for what it remembers. Nothing else is called that. */
const SCENE = '';
const isMemory = (look: string): look is SceneMemory => look.startsWith('state.');

const LINE: Record<ClickChange, EngineLine | null> = {
  position: 'position',
  turn: 'turn',
  scale: 'scale',
  paint: 'color',
  seen: 'color',
  glow: 'glow',
  strength: 'glow',
  visible: null,
};
const CHANGE: Partial<Record<SceneLook, ClickChange>> = {
  position: 'position',
  rotation: 'turn',
  scale: 'scale',
  color: 'paint',
  opacity: 'seen',
  emissive: 'glow',
  emissiveIntensity: 'strength',
  visible: 'visible',
};
const PLACES: ClickChange[] = ['position', 'turn', 'scale', 'visible'];
const CAN: Record<ClickKind, readonly ClickChange[]> = {
  shape: [...PLACES, 'paint', 'seen', 'glow', 'strength'],
  text: [...PLACES, 'paint'],
  model: PLACES,
  group: PLACES,
  light: ['position', 'visible', 'paint'],
};
/** What core's canAnimate calls them. */
const ANIMATED_AS: Record<ClickKind, string> = {
  shape: 'mesh',
  text: 'Text',
  model: 'group',
  group: 'group',
  light: '',
};

const valueOf = (properties: Properties, key: string) =>
  properties.find((one) => one.key === key)?.value;

/** Lamps written as things, and sparks: neither has a surface that a click could be on. */
const NO_SURFACE = new Set([
  'sparkles',
  'directional',
  'point',
  'spot',
  'hemisphere',
  'ambient',
  'area',
]);

export function clickKind(obj: HoloObjectDecl): ClickKind {
  const word = (key: string) => valueOf(obj.properties ?? [], key);
  const shape = word('geometry') || word('mesh') || word('type');
  if (shape === 'text') return 'text';
  if (modelFile(obj) || shape === 'model' || word('model') || word('src') || word('source'))
    return 'model';
  return drawsNothing(obj) || NO_SURFACE.has(String(shape)) ? 'group' : 'shape';
}

const line = (what: EngineLine) => (what === 'seen' ? 'color' : what);
const linesOf = (clips: EngineClip[]) =>
  new Set(clips.flatMap(({ lines }) => lines.map(({ what }) => line(what))));
const wordClip = (thing: string, word: string) => `${thing}.animate.${word}`;

export class SceneClicks {
  reactions: ClickReaction[] = [];
  /** What is not in the file, one plain sentence each. */
  readonly leftOut: string[] = [];
  /** How the looks that some step asks about are at first. */
  readonly asked = new Map<string, string>();
  private readonly things = new Map<string, Thing>();
  private readonly looks = new Map<string, EngineClip['lines']>();

  /** `restOf` says how the export has a thing at first. */
  constructor(
    composition: HoloComposition,
    restOf: (properties: Properties, text: boolean) => Rest
  ) {
    this.gather(composition, restOf);
    const memory = ({ thing }: { thing: Thing }, about: Pick<SceneAsk, 'of' | 'look'>) =>
      `${this.about(thing, about)?.name} ${about.look}`;
    const wanted = [...this.things.values()].flatMap((thing) =>
      thing.reactions.map((reaction) => ({ thing, reaction }))
    );
    // One that falls out can free another, or take a word away, so this is done until none does.
    let kept = wanted;
    for (let before = -1; before !== kept.length;) {
      before = kept.length;
      this.findWords(kept);
      const done = kept.filter(({ thing, reaction }) => this.stepsOf(thing, reaction.then));
      kept = thatMatter(done, memory);
    }
    this.findWords(kept);
    for (const one of wanted) if (!kept.includes(one)) this.leaveOut(one.thing, one.reaction.on);
    this.reactions = kept.map(({ thing, reaction }) => ({
      of: thing.name,
      on: reaction.on,
      steps: this.stepsOf(thing, reaction.then)!,
    }));
    this.reactions = worthWriting(this.reactions);
    for (const { steps } of this.reactions) steps.forEach((step) => this.note(step));
  }

  /** What moves a thing here, and what its surface has to be ready for. */
  of(name: string, clips: () => EngineClip[]): ClickedThing {
    const thing = this.things.get(name);
    const looks = {
      name,
      seconds: 0,
      starts: false,
      loops: false,
      lines: (this.looks.get(name) ?? []).filter(({ what }) => what !== 'scale'),
    };
    return {
      clips: thing?.words.length ? this.clipsOf(thing) : [...clips(), ...this.again(thing)],
      looks,
    };
  }

  /** Does a step give this thing another size? */
  resizes(name: string): boolean {
    const thing = this.things.get(name);
    if (!thing) return false;
    const lines = [...(this.looks.get(name) ?? [])].some(({ what }) => what === 'scale');
    return lines || (thing.words.length > 0 && writes(this.clipsOf(thing), 'scale'));
  }

  private gather(
    composition: HoloComposition,
    restOf: (properties: Properties, text: boolean) => Rest
  ): void {
    const add = (
      of: Pick<HoloObjectDecl, 'name'> &
        Partial<Pick<HoloObjectDecl, 'traits' | 'state'>> & { properties?: unknown },
      kind: ClickKind,
      handlers?: HoloObjectDecl['keptHandlers']
    ) => {
      const properties = (of.properties ?? []) as Properties;
      const moves = readMoves({ ...of, properties });
      const { whenThen, leftOut } = readSceneReactions(handlers);
      const thing: Thing = {
        name: of.name,
        kind,
        properties,
        moves,
        own: moves?.animations ?? [],
        rest: restOf(properties, kind === 'text'),
        reactions: whenThen,
        words: [],
        remembers: readMemories(of.state) ?? {},
      };
      if (!this.things.has(of.name)) this.things.set(of.name, thing);
      for (const on of leftOut) this.leaveOut(thing, on);
    };
    add({ name: SCENE, state: composition.state }, 'group');
    const object = (obj: HoloObjectDecl) => {
      const kind = clickKind(obj);
      // As in Studio, a click is for a thing one can see.
      add(obj, kind, kind === 'group' ? undefined : obj.keptHandlers);
      if (kind === 'group')
        for (const { on } of readSceneReactions(obj.keptHandlers).whenThen)
          this.leaveOut(this.things.get(obj.name)!, on);
      obj.children?.forEach(object);
    };
    const group = (one: HoloSpatialGroup) => {
      add({ name: one.name, properties: one.properties }, 'group');
      one.objects.forEach(object);
      one.groups?.forEach(group);
    };
    composition.objects?.forEach(object);
    composition.spatialGroups?.forEach(group);
    composition.lights?.forEach((light) =>
      add({ name: light.name, properties: light.properties }, 'light')
    );
  }

  private leaveOut({ name }: Thing, on: SceneMoment): void {
    const when = on === 'click' ? 'on a click' : 'when it is pointed at';
    // It goes in a comment, which ends where the line does.
    const called = name.replace(/[\r\n\u2028\u2029\u0085]+/g, ' ');
    const sentence = `what "${called}" does ${when} is not in this file`;
    if (!this.leftOut.includes(sentence)) this.leftOut.push(sentence);
  }

  private findWords(kept: { thing: Thing; reaction: SceneReaction }[]): void {
    for (const thing of this.things.values()) thing.words = [];
    for (const { thing, reaction } of kept)
      for (const step of everyStep(reaction.then)) {
        if (!('to' in step) || step.look !== 'animate') continue;
        const about = this.about(thing, step);
        if (!about) continue;
        const words = [this.wordNow(about), ...valuesOf(step.to).map(String), 'none'];
        about.words = [...new Set([...about.words, ...words])];
      }
  }

  private named(self: Thing, of: string): Thing | undefined {
    return of === 'this' ? self : this.things.get(of);
  }

  /** The thing that a step or a question is about, when it has that look or that memory. */
  private about(self: Thing, { of, look }: Pick<SceneAsk, 'of' | 'look'>): Thing | undefined {
    if (!isMemory(look)) {
      const found = this.named(self, of);
      return found && canHave(found, look) ? found : undefined;
    }
    const some = of === 'state' ? [self, this.things.get(SCENE)!] : [this.named(self, of)];
    return some.find((one) => one?.remembers[look.slice(6)] !== undefined);
  }

  private wordNow({ properties }: Thing): string {
    return String(readLook('animate', valueOf(properties, 'animate')) ?? 'none');
  }

  /** The clips of a thing whose `animate` a step changes: one for each word, and all that it does besides. */
  private clipsOf(thing: Thing): EngineClip[] {
    const { name, properties, rest, words, moves } = thing;
    const said = Object.fromEntries(properties.map(({ key, value }) => [key, value]));
    const still = !!moves?.still;
    const alone = (animations: SceneAnimation[], motion: Moves['motion']) =>
      engineClips({ of: thing, name, rest, moves: { animations, motion, still } });
    const made = words.map((word) => {
      const motion = still ? null : readSceneMotion({ ...said, animate: word });
      const lines = motion && motion.speed !== 0 ? (alone([], motion)[0]?.lines ?? []) : [];
      return { word, lines, seconds: lines.length ? alone([], motion)[0].seconds : 0 };
    });
    const all = [...new Set(made.flatMap(({ lines }) => lines.map(({ what }) => what)))];
    const resting = (what: EngineLine) => {
      const value =
        what === 'turn'
          ? quaternionOf(rest.rotation)
          : what === 'seen'
            ? (rest.opacity ?? [1])
            : rest[what as 'position' | 'scale'];
      return { what, track: { times: [0], values: [[...value]] } };
    };
    const first = this.wordNow(thing);
    return [
      ...made.map(({ word, lines, seconds }) => ({
        name: wordClip(name, word),
        seconds,
        starts: word === first && word !== 'none',
        loops: seconds > 0,
        // What the last word moved is put back by the next.
        lines: all.map((what) => lines.find((one) => one.what === what) ?? resting(what)),
      })),
      ...alone(thing.own, null),
      ...this.again(thing),
    ];
  }

  /** An animation that starts by itself, and is started again by a step. */
  private again(thing: Thing | undefined): EngineClip[] {
    if (!thing) return [];
    const { name, rest, own, moves } = thing;
    const asked = new Set<string>();
    for (const one of this.things.values())
      for (const { then } of one.reactions)
        for (const step of everyStep(then))
          if ('play' in step && typeof step.play === 'string' && this.named(one, step.of) === thing)
            asked.add(step.play);
    return own
      .filter((one) => one.starts && asked.has(one.name))
      .flatMap((one) =>
        engineClips({
          of: thing,
          name,
          rest,
          moves: { animations: [{ ...one, starts: false }], motion: null, still: !!moves?.still },
        })
      );
  }

  /** What a step may not change too: an animation writes all of a place or a colour. */
  private taken(thing: Thing): { byAnimations: Set<EngineLine>; byWords: Set<EngineLine> } {
    const { name, rest, moves, words, own } = thing;
    const still = !!moves?.still;
    const clips = (some: SceneAnimation[], motion: Moves['motion']) =>
      engineClips({ of: thing, name, rest, moves: { animations: some, motion, still } });
    const byWords = words.length
      ? linesOf(this.clipsOf({ ...thing, own: [] }))
      : linesOf(clips([], moves?.motion ?? null));
    return { byAnimations: linesOf(clips(own, null)), byWords };
  }

  /** What steps do, or null when something of it cannot be done. */
  private stepsOf(self: Thing, then: readonly SceneStep[]): ClickStep[] | null {
    const made = then.map((step) => {
      if ('yes' in step) {
        const ask = this.ask(self, step.ask);
        const [yes, no] = [step.yes, step.no].map((steps) => this.stepsOf(self, steps));
        return ask && yes && no && [{ ...ask, yes, no }];
      }
      if ('to' in step) {
        const about = this.about(self, step);
        return about ? this.choose(self, about, step.look, step.to) : null;
      }
      const about = this.named(self, step.of);
      return about ? play(about, step.play) : null;
    });
    return made.every((one) => one !== null) ? made.flat() : null;
  }

  private ask(self: Thing, ask: SceneAsk): { ask: Now; not: boolean } | null {
    const about = this.about(self, ask);
    if (!about || !staysOfItsKind(about, ask.look, ask.is)) return null;
    return { ask: nowOf(about, ask.look, ask.is), not: !!ask.not };
  }

  private choose(
    self: Thing,
    about: Thing,
    look: SceneLook | SceneMemory,
    to: SceneChoice
  ): ClickStep[] | null {
    if ('is' in to) {
      if (!isMemory(look)) return this.change(about, look, to.is);
      return staysOfItsKind(about, look, to.is) ? [{ now: nowOf(about, look, to.is) }] : null;
    }
    const ask = this.ask(self, to.ask);
    const [yes, no] = [to.yes, to.no].map((one) => this.choose(self, about, look, one));
    return ask && yes && no && [{ ...ask, yes, no }];
  }

  private change(about: Thing, look: SceneLook, value: unknown): ClickStep[] | null {
    const { name, kind } = about;
    const now = nowOf(about, look, value);
    const { byAnimations, byWords } = this.taken(about);
    if (look === 'animate') {
      const goesOn = about.own.some(({ starts, runs }) => starts && runs === Infinity);
      if (goesOn || [...byWords].some((one) => byAnimations.has(one))) return null;
      // One that goes on already does not begin again.
      return [
        { ask: now, not: false, yes: [], no: [{ play: wordClip(name, String(value)), now }] },
      ];
    }
    const set = CHANGE[look];
    const line = set && LINE[set];
    if (!set || (line && (byAnimations.has(line) || byWords.has(line)))) return null;
    const to =
      set === 'paint' || set === 'glow'
        ? colorNumbers(value)
        : set === 'visible'
          ? [Number(value)]
          : set === 'turn'
            ? quaternionOf(value as number[])
            : ([value].flat() as number[]);
    return to ? [{ set, of: name, kind, to, now }] : null;
  }

  private note(step: ClickStep): void {
    if ('ask' in step) {
      const { of, about, look } = step.ask;
      this.asked.set(look, this.atRest(this.things.get(of)!, about));
      [...step.yes, ...step.no].forEach((one) => this.note(one));
    } else if ('set' in step) {
      const { set, of, to } = step;
      const { rest } = this.things.get(of)!;
      const glow = [...(rest.emissive ?? [0, 0, 0]), ...(rest.emissiveIntensity ?? [1])];
      const [what, value]: [EngineLine, number[]] | [] =
        set === 'paint'
          ? ['color', [...to, 1]]
          : set === 'seen'
            ? ['seen', to]
            : set === 'glow' || set === 'strength'
              ? ['glow', glow]
              : set === 'scale'
                ? ['scale', to]
                : ['position', []];
      if (!value.length) return;
      this.looks.set(of, [
        ...(this.looks.get(of) ?? []),
        { what, track: { times: [0], values: [value] } },
      ]);
    }
  }

  /** How a look is before anything has happened, written as a step that asks writes it. */
  private atRest({ properties, remembers }: Thing, look: SceneLook | SceneMemory): string {
    if (isMemory(look)) return sameLook(remembers[look.slice(6)], look);
    const material = valueOf(properties, 'material') as Record<string, unknown> | undefined;
    const inMaterial = material && typeof material === 'object' ? material[look] : undefined;
    const own = readLook(look, valueOf(properties, look)) ?? readLook(look, inMaterial);
    const said = own ?? unsaidLook(look);
    return said === undefined ? '' : sameLook(said);
  }
}

/** All that some steps ask, in either way of each question. */
const asksOf = (steps: ClickStep[]): string[] =>
  steps.flatMap((step) =>
    'ask' in step ? [step.ask.look, ...asksOf(step.yes), ...asksOf(step.no)] : []
  );

/** Without what is remembered and never asked about, and the questions that then lead to nothing. */
function worthWriting(all: readonly ClickReaction[]): ClickReaction[] {
  const asked = new Set(all.flatMap(({ steps }) => asksOf(steps)));
  const without = (steps: ClickStep[]): ClickStep[] =>
    steps.flatMap((step): ClickStep[] => {
      if ('ask' in step) {
        const [yes, no] = [without(step.yes), without(step.no)];
        return yes.length || no.length ? [{ ...step, yes, no }] : [];
      }
      return 'set' in step || 'play' in step || asked.has(step.now.look) ? [step] : [];
    });
  const some = all.map((one) => ({ ...one, steps: without(one.steps) }));
  // A question less may leave something else unasked.
  const fewer = new Set(some.flatMap(({ steps }) => asksOf(steps))).size < asked.size;
  return fewer ? worthWriting(some) : some;
}

const nowOf = ({ name }: Thing, about: SceneLook | SceneMemory, value: unknown): Now => ({
  look: `${name}.${about}`,
  is: sameLook(readLook(about, value)!, about),
  of: name,
  about,
});

/** What is remembered stays of its kind: a yes or no does not become a word. */
const staysOfItsKind = ({ remembers }: Thing, look: string, value: unknown): boolean =>
  !isMemory(look) || typeof remembers[look.slice(6)] === typeof value;

const canHave = ({ kind }: Thing, look: SceneLook): boolean =>
  look === 'animate' ? kind !== 'light' : !!CHANGE[look] && CAN[kind].includes(CHANGE[look]);

const valuesOf = (to: SceneChoice): unknown[] =>
  'is' in to ? [to.is] : [...valuesOf(to.yes), ...valuesOf(to.no)];

/** A step that starts an animation the thing has. */
function play({ name, kind, own }: Thing, move: unknown): ClickStep[] | null {
  const found = typeof move === 'string' && own.find((one) => one.name === move);
  // One without a name is part of what the thing does by itself.
  if (!found || /^@?(?:animated)?$/.test(found.name)) return null;
  if (!found.tracks.every(({ property }) => canAnimate(ANIMATED_AS[kind], property))) return null;
  return [{ play: `${name}.${found.name}` }];
}

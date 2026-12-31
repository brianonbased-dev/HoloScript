/**
 * Does what a scene's `.hsplus` file says when something in it is clicked (core's SceneFiles.ts has
 * read it). An action runs in the engine's bounded runtime, and what it asks of a `.hs` rule is
 * answered by the UAAL machine. Neither can open a file or an address, keep time, or run for ever.
 *
 * All of an action happens or none of it. A rule that gives no answer stops it: no answer is made up.
 */
import type { SceneBehavior, SceneStateValues } from '@holoscript/core/compiler/scene-render-helpers';
import { DeterministicHsplusActionRuntime } from '@holoscript/engine/runtime/profiles/actions';
import { registerHoloScriptStdUaalExecHandler } from '@holoscript/std/uaal-abi';
import { UAALOpCode, UAALVirtualMachine } from '@holoscript/uaal';

type Answer = number | boolean;
/** The most steps a rule may take, and the most rules one action may ask. */
const MOST_STEPS = 20_000;
const MOST_ASKED = 100;

/** What a rule decides. The machine starts past the end of its steps, where it is told what to call. */
export async function decide({ steps, rules }: SceneBehavior, name: string, given: Answer[]): Promise<Answer> {
  const vm = new UAALVirtualMachine({ maxInstructions: MOST_STEPS });
  registerHoloScriptStdUaalExecHandler(vm, UAALOpCode.EXEC);
  const { file, at } = rules[name];
  const [, ...own] = steps[file];
  const { taskStatus, state, error } = await vm.execute({
    version: 1,
    instructions: [
      { opCode: UAALOpCode.JUMP, operands: [own.length + 1] },
      ...own,
      ...given.map((one) => ({ opCode: UAALOpCode.PUSH, operands: [one] })),
      { opCode: UAALOpCode.CALL, operands: [at] },
      { opCode: UAALOpCode.HALT },
    ],
  } as Parameters<UAALVirtualMachine['execute']>[0]);
  const [answer, ...more] = state.stack;
  if (taskStatus !== 'HALTED' || error || more.length || !(typeof answer === 'boolean' || Number.isFinite(answer)))
    throw new Error(`the rule "${name}" gave no answer (${error ?? taskStatus})`);
  return answer as Answer;
}

/** Answers `rehearse(part, setting, number, beats)`: does all that must stay true stay true in that changed copy? */
export type Rehearse = (part: string, property: string, value: number, beats: number) => Promise<boolean>;
/** What an action can ask of its own scene. `may` says whether a `mend` is allowed now, and `offer` puts it to the visitor. */
export interface OfItself {
  rehearse: Rehearse;
  may(part: string, property: string, value: number): boolean;
  offer(part: string, property: string, value: number): void;
}

/**
 * The state after an action. The runtime cannot wait for the machine, and an action that stops
 * changes nothing: so it runs until it needs an answer, gets it, and runs again from the start. The
 * scene goes on meanwhile, so each time it starts from the state as it is `now`.
 */
export async function act(behavior: SceneBehavior, now: () => SceneStateValues, name: string, args: Record<string, string> = {}, itself?: OfItself): Promise<SceneStateValues> {
  const known = new Map<string, Answer>();
  for (let asked = 0; asked <= MOST_ASKED; asked++) {
    let next: [string, unknown[]] | undefined;
    const ask = (rule: string) => (...given: unknown[]) => {
      const answer = known.get(JSON.stringify([rule, given]));
      if (answer === undefined) next = [rule, given];
      return answer;
    };
    let offered: [string, string, number] | undefined;
    const mend = (...given: unknown[]) => {
      const change = given as [string, string, number];
      if (!itself) throw new Error('a rehearsal cannot mend');
      const may = itself.may(...change);
      if (may) offered = change;
      return may;
    };
    const rules: Record<string, (...given: any[]) => unknown> = Object.fromEntries([...Object.keys(behavior.rules), 'rehearse'].map((rule) => [rule, ask(rule)]));
    const runtime = new DeterministicHsplusActionRuntime({ state: now(), actions: behavior.actions }, { numericBuiltins: true, localBindings: true, hostBindings: { rules: { ...rules, mend } } });
    try {
      const after = runtime.invoke({ kind: 'action', entrypoint: name, scheduleEntryId: name, args } as Parameters<typeof runtime.invoke>[0]).state as SceneStateValues;
      if (offered) itself!.offer(...offered); // only now, when all of the action has happened
      return after;
    } catch (stopped) {
      if (!next) throw stopped;
      known.set(JSON.stringify(next), next[0] === 'rehearse' ? await rehearsal(itself, next[1]) : await decide(behavior, next[0], next[1] as Answer[]));
    }
  }
  throw new Error(`"${name}" asks more than ${MOST_ASKED} things`);
}

function rehearsal(itself: OfItself | undefined, given: unknown[]): Promise<boolean> {
  if (!itself) throw new Error('a rehearsal cannot rehearse');
  return itself.rehearse(...(given as Parameters<Rehearse>));
}

/** Does one thing that must stay true hold in this state? A rule that gives no yes or no throws. */
export async function holdsIn(behavior: SceneBehavior, ask: SceneBehavior['actions'][number], state: SceneStateValues): Promise<boolean> {
  const { holds } = await act({ ...behavior, actions: [ask] }, () => ({ ...state, holds: false }), ask.name);
  if (typeof holds !== 'boolean') throw new Error('it is not yes or no');
  return holds;
}

/** Keeps an eye on what a scene says must stay so (its `sim_contract`), and says when one stops being so. */
export class Watch {
  private readonly was = new Map<string, boolean>();
  private readonly silent = new Set<string>();
  constructor(private readonly behavior: SceneBehavior, private readonly itself?: OfItself) {}

  /** The names of those that were so until now, and are not. One that was wrong before is not told again. */
  async stopped(state: SceneStateValues): Promise<string[]> {
    const names: string[] = [];
    for (const { name, ask } of this.behavior.watch?.must ?? []) {
      try {
        const holds = await holdsIn(this.behavior, ask, state);
        if (!holds && this.was.get(name) !== false) names.push(name);
        this.was.set(name, holds);
        this.silent.delete(name);
      } catch (error) {
        // No answer is made up: it is as it was until its rule answers again.
        if (!this.silent.has(name)) console.error(`"${name}" could not be looked at.`, error);
        this.silent.add(name);
      }
    }
    return names;
  }

  /** The state after a look at it: `on_wrong` is done once for each that has just stopped being so. */
  async look(state: SceneStateValues, now: () => SceneStateValues, keep: (state: SceneStateValues) => void): Promise<void> {
    const { does, told } = this.behavior.watch!;
    for (const name of await this.stopped(state)) keep(await act(this.behavior, now, does!, told ? { [told]: name } : {}, this.itself));
  }
}

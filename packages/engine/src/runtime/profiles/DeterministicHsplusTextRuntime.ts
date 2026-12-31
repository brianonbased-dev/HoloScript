/** DeterministicHsplusActionRuntime.ts with core's parsers, for a source that is still text. */
import { HoloScriptPlusParser, parseHolo } from '@holoscript/core';
import * as actions from './DeterministicHsplusActionRuntime';

export * from './DeterministicHsplusActionRuntime';
const READERS: actions.HsplusReaders = { HoloScriptPlusParser, parseHolo };

export class DeterministicHsplusActionRuntime extends actions.DeterministicHsplusActionRuntime {
  constructor(source: string, options?: actions.DeterministicHsplusActionRuntimeOptions) {
    super(source, options, READERS);
  }
}
export class DeterministicHsplusTraitRuntime extends actions.DeterministicHsplusTraitRuntime {
  constructor(source: string, traitName: string, options: actions.DeterministicHsplusTraitRuntimeOptions) {
    super(source, traitName, options, READERS);
  }
}
export const createDeterministicHsplusActionRuntime = (source: string, options?: actions.DeterministicHsplusActionRuntimeOptions) =>
  new DeterministicHsplusActionRuntime(source, options);
export const createDeterministicHsplusTraitRuntime = (source: string, traitName: string, options: actions.DeterministicHsplusTraitRuntimeOptions) =>
  new DeterministicHsplusTraitRuntime(source, traitName, options);

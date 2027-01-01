/**
 * What a pipeline asks for and its program would not do.
 *
 * `parsePipeline` passes over a step it does not know, and a compiler used to write a comment or a
 * warning where it had no code for one. The program then ran without it and said it was completed.
 * So each compiler asks here first, and makes nothing if a step would be left out.
 */

import { checkPipeline } from '../validation/PipelineCheck';
import type { Pipeline } from './PipelineParser';

/** The types a compiler has code for. */
export interface PipelineCarries {
  /** As its user knows it, for the message. */
  target: string;
  sources: readonly string[];
  transforms: readonly string[];
  sinks: readonly string[];
}

/**
 * What is not read in the source, with its line: a step with an unknown name, a mapping, a broken
 * bracket. What is wrong with a setting is for the check, for its step is still done.
 */
export function notRead(source: string): string[] {
  return checkPipeline(source)
    .filter(({ severity, setting }) => severity === 'error' && !setting)
    .map(
      ({ message, line, suggestion }) =>
        `${message} (line ${line}).${suggestion ? ` ${suggestion}` : ''}`
    );
}

/** The steps that were read and that the program of this compiler would not do. */
export function notCarried(pipeline: Pipeline, { target, ...carries }: PipelineCarries): string[] {
  const found: string[] = [];
  const say = (step: string, name: string, why: string) =>
    found.push(`The ${target} program would not do ${step} "${name}": ${why}`);

  for (const [step, steps, types] of [
    ['source', pipeline.sources, carries.sources],
    ['transform', pipeline.transforms, carries.transforms],
    ['sink', pipeline.sinks, carries.sinks],
  ] as const)
    for (const { name, type } of steps)
      if (type && !types.includes(type))
        say(step, name, `it has no code for type "${type}", only for ${types.join(', ')}.`);

  // The records of all sources are put together, and that is all a merge gets.
  for (const { name, dedup, strategy } of pipeline.merges) {
    if (dedup) say('merge', name, 'nothing takes out the records that come twice.');
    if (strategy && strategy !== 'concat')
      say('merge', name, `it has no code for strategy "${strategy}", only for concat.`);
  }
  return found;
}

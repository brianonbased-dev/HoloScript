import { expect, it } from 'vitest';
import { executePipelineSource } from '../pipeline-runner';

const plan = (step: string) => `pipeline "Plan" {
  source In {
    type: "list"
    items: [{ a: 1 }]
  }
${step}
  sink Out {
    type: "stdout"
  }
}`;

it.each(['default', 'deterministic-plan'] as const)(
  'does not run a pipeline that has a step nobody does (%s)',
  async (mode) => {
    await expect(
      executePipelineSource(plan('  lock Files { to: "age1" }'), { mode })
    ).rejects.toThrow('"lock" is not a step');
    await expect(executePipelineSource(plan(''), { mode })).resolves.toMatchObject({ count: 1 });
  }
);

/** What the converter does not turn into HoloScript must still be there, and be named. */
import { parseHolo } from '@holoscript/core';
import type { HoloObjectDecl } from '@holoscript/core';
import { expect, it } from 'vitest';
import { handleAbsorbTypescriptTool } from './absorb-typescript-tools';

interface Reply {
  success: boolean;
  holo: string;
  fullyConverted: boolean;
  keptAsCode: { lines: string; starts: string }[];
  note?: string;
  error?: string;
  detections: { endpoints: number; models: number; resiliencePatterns: string[] };
}
const convert = async (...lines: string[]): Promise<Reply> =>
  (await handleAbsorbTypescriptTool('absorb_typescript', { code: lines.join('\n') })) as Reply;

/** The texts a reader of the result gets, by object name. */
function read(holo: string): Record<string, string> {
  const parsed = parseHolo(holo);
  expect(parsed.errors).toEqual([]);
  const found: Record<string, string> = {};
  const visit = (one: HoloObjectDecl): void => {
    for (const { config } of one.traits)
      if (config.code ?? config.definition)
        found[one.name] = String(config.code ?? config.definition);
    one.children?.forEach(visit);
  };
  parsed.ast?.spatialGroups.forEach((group) => group.objects.forEach(visit));
  return found;
}

it('keeps the rules of a class word for word, and says they are not converted', async () => {
  const rule = [
    '// Over the limit, a person decides.',
    'export class RefundService {',
    '  constructor(private limit = 500) {}',
    '  approve(order: Order): Order {',
    '    if (order.total > this.limit) throw new Error("needs a \\"manager\\"\\n");',
    '    return { ...order, id: order.id.replace(/\\d+/, "") };',
    '  }',
    '}',
  ];
  const reply = await convert('export interface Order { id: string; total: number }', ...rule);
  expect(reply.success).toBe(true);
  expect(read(reply.holo)).toEqual({
    Order: 'id: string\ntotal: number',
    lines_2_9: rule.join('\n'),
  });
  expect(reply.fullyConverted).toBe(false);
  expect(reply.keptAsCode).toEqual([{ lines: '2-9', starts: rule[0] }]);
  expect(reply.note).toContain('does not check or run it');
});

it('keeps a whole route: what follows an inner block, and the checks before the handler', async () => {
  const pay = [
    "app.post('/pay', async (req, res) => {",
    '  if (!req.user) {',
    '    return res.status(401).end();',
    '  }',
    '  if (req.body.total > 500) throw new Error("needs a manager");',
    '});',
  ].join('\n');
  const remove = "app.delete('/users/:id', requireAdmin, removeUser);";
  const reply = await convert(pay, remove);
  expect(read(reply.holo)).toEqual({
    endpoint_POST__pay: pay,
    endpoint_DELETE__users__id: remove,
  });
  expect(reply.detections.endpoints).toBe(2);
  expect(reply.keptAsCode).toEqual([]);
  expect(reply.fullyConverted).toBe(false);
  expect(reply.note).toContain('2 route(s)');
});

it('calls a data shape converted only when nothing in it is left out', async () => {
  const whole = await convert('interface A {', '  at: { x: number };', '  name?: string;', '}');
  expect(whole).toMatchObject({ success: true, fullyConverted: true, keptAsCode: [] });
  expect(whole.note).toBeUndefined();
  expect(read(whole.holo)).toEqual({ A: 'at: { x: number }\nname?: string' });
  for (const line of [
    'interface A extends B { name: string }',
    'interface A { readonly name: string }',
    'interface A { name: string; save(): void }',
    'interface A { name: string /* at most 40 letters */ }',
  ])
    expect(read((await convert(line)).holo).lines_1_1).toBe(line);
});

it('keeps the rules of a Prisma model, and the blocks around it', async () => {
  const reply = await convert(
    ...['model User {', '  email String  @unique', '  posts Post[]', '  age   Int?'],
    ...['  @@index([email])', '}', 'enum Role {', '  ADMIN', '}']
  );
  expect(read(reply.holo)).toEqual({
    User: 'email: String @unique\nposts: Post[]\nage?: Int\n@@index([email])',
    lines_7_9: 'enum Role {\n  ADMIN\n}',
  });
});

it('takes no pattern from a comment', async () => {
  const reply = await convert('// no fallback here, no timeout() either', "app.get('/a', show);");
  expect(reply.detections.resiliencePatterns).toEqual([]);
});

it('does not call it a success when the source or the result cannot be read', async () => {
  const broken = await convert('export class A {', '  approve( {', '}');
  expect(broken.success).toBe(false);
  expect(broken.error).toContain('not valid TypeScript');
  expect(read(broken.holo).lines_1_3).toContain('approve( {');

  // HoloScript refuses a program with a private key in it, so this result is of no use.
  const refused = await convert(
    `const key = '-----BEGIN ${'PRIVATE'} KEY-----${'A1b2'.repeat(10)}';`
  );
  expect(refused.success).toBe(false);
  expect(refused.error).toContain('Do not use this result');
});

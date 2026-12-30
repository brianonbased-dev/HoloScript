import { expect, it } from 'vitest';
import { functionsIn } from '../functions';

const found = (file: string, text: string): string[] =>
  functionsIn(file, text.split('\n')).map(({ name, from, to }) => `${name} ${from}-${to}`);

it('reads the functions of Python code, nested ones and long signatures too', () => {
  const text = `class Files:
    def lookup(
        self,
        path: str,
    ) -> str:
        def inner():
            return 1

        return path

    async def close(self):
        pass

LIMIT = 3`;
  expect(found('a.py', text)).toEqual(['lookup 2-9', 'inner 6-7', 'close 11-12']);
  const [lookup, inner] = functionsIn('a.py', text.split('\n'));
  expect(lookup.own.join('\n')).toContain('return path');
  expect(lookup.own.join('\n')).not.toContain('return 1');
  expect(inner.own).toHaveLength(2);
});

it('reads the functions of JavaScript and TypeScript code however they are made', () => {
  const text = `export async function first(a) {
  if (a) {
    go();
  }
}
const second = async (b: number): Promise<void> => {
  while (b) {
    stop();
  }
};
res.third = function (c) {
\treturn c;
};
class Box {
  private static fourth(d: string): string {
    return d;
  }
}
const value = 3;`;
  expect(found('a.ts', text)).toEqual(['first 1-5', 'second 6-10', 'third 11-13', 'fourth 15-17']);
});

it('finds none in text, or in a line no person wrote', () => {
  expect(found('a.md', 'def lookup():\n    pass')).toEqual([]);
  expect(found('a.js', `function f() { ${'x'.repeat(400)} }`)).toEqual([]);
});

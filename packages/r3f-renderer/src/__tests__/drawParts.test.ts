import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import type { R3FNode } from '@holoscript/core';
import { drawParts } from '../utils/drawParts';

const mesh = (id: string): R3FNode => ({ type: 'mesh', id, props: {} }) as R3FNode;

describe('the parts of a shape', () => {
  it('are drawn, and a group of them is drawn where it stands', () => {
    const group = { type: 'group', props: { position: [1, 2, 3], rotation: [1, 0, 0] }, children: [mesh('In')] } as unknown as R3FNode;
    const parts = drawParts([mesh('A'), group, { type: 'Text', props: {} } as R3FNode], (node) =>
      createElement('mesh', { key: node.id, name: node.id })
    )!;
    expect(parts.map((part) => part.type)).toEqual(['mesh', 'group']);
    const held = parts[1].props as Record<string, any>;
    expect([held.position, held.rotation, 'scale' in held]).toEqual([[1, 2, 3], [1, 0, 0], false]);
    expect(held.children.map((part: any) => part.props.name)).toEqual(['In']);
  });
});

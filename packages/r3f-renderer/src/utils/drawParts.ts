/**
 * What is written inside a shape: more shapes, and groups that hold them where the shape stands
 * (core's SceneWorldMode.ts makes those). `draw` makes one shape.
 */
import { createElement, type ReactElement } from 'react';
import type { R3FNode } from '@holoscript/core';

export function drawParts(
  nodes: readonly R3FNode[] | undefined,
  draw: (node: R3FNode, key: string) => ReactElement
): ReactElement[] | undefined {
  return nodes
    ?.map((node, i) => {
      const key = node.id || `child-${i}`;
      if (node.type === 'mesh') return draw(node, key);
      if (node.type !== 'group') return null;
      const { position, rotation, scale } = (node.props ?? {}) as Record<string, unknown>;
      const place = Object.fromEntries(
        Object.entries({ position, rotation, scale }).filter(([, said]) => said !== undefined)
      );
      return createElement('group', { key, ...place }, drawParts(node.children, draw));
    })
    .filter((part): part is ReactElement => part !== null);
}

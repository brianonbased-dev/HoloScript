import { createElement, useMemo, type ReactElement } from 'react';
import type { R3FNode } from '@holoscript/core';
import { readSceneMotion } from '@holoscript/core/compiler/scene-render-helpers';
import { MeshNode } from './MeshNode';
import { ReactionsContext, useSceneReactions } from './SceneReactions';
import { SceneMotionGroup } from './SceneMotionGroup';
import { SceneSurroundings } from './SceneSurroundings';
import { TextSign } from './TextSign';
import { sceneForWindow } from '../utils/sceneForWindow';

export type SceneIRRenderableKind = 'mesh' | 'light' | 'group';

export interface HoloSceneIRRendererProps {
  node: R3FNode;
  onSelect?: (id: string | null) => void;
  onRemove?: (id: string) => void;
  onRef?: (id: string, ref: unknown) => void;
  selectedId?: string | null;
  isBreakMode?: boolean;
  draftMode?: boolean;
  draftColor?: string;
  /** Let the visitor turn the view and come closer by hand (utils/lookAround.ts). */
  lookAround?: boolean;
  /** Things with `@physics` fall and land (utils/falling.ts). */
  falls?: boolean;
  /** The visitor stands in the scene and walks, instead of looking at it from outside (utils/walkAround.ts). */
  walk?: boolean;
}

const LIGHT_NODE_TYPES = new Set([
  'ambientLight',
  'directionalLight',
  'pointLight',
  'spotLight',
  'hemisphereLight',
  'rectAreaLight',
]);

const RENDERABLE_PROP_KEYS = new Set([
  'position',
  'rotation',
  'scale',
  'color',
  'intensity',
  'distance',
  'decay',
  'angle',
  'penumbra',
  'groundColor',
  'width',
  'height',
  'castShadow',
  'receiveShadow',
  'visible',
  'shadow-normalBias',
  'userData',
]);

export function sceneIRRenderableKind(type: string): SceneIRRenderableKind {
  if (type === 'mesh') return 'mesh';
  if (LIGHT_NODE_TYPES.has(type)) return 'light';
  return 'group';
}

export function HoloSceneIRRenderer(props: HoloSceneIRRendererProps): ReactElement {
  const { scene, pointer } = useSceneReactions(props.node);
  const node = useMemo(() => sceneForWindow(scene), [scene]);
  const drawn = createElement(ReactionsContext.Provider, { value: pointer }, renderSceneIRNode(node, props));
  return createElement(SceneSurroundings, { node: props.node, byHand: props.lookAround, falls: props.falls, walk: props.walk }, drawn);
}

export function renderSceneIRNode(
  node: R3FNode,
  options: Omit<HoloSceneIRRendererProps, 'node'>,
  keyIndex = 0
): ReactElement {
  const kind = sceneIRRenderableKind(node.type);
  const children = (node.children ?? []).map((child: R3FNode, index: number) =>
    renderSceneIRNode(child, options, index)
  );

  if (kind === 'mesh') {
    return createElement(MeshNode, {
      key: node.id ?? stableKey(node, keyIndex),
      node,
      onSelect: options.onSelect,
      onRemove: options.onRemove,
      onRef: options.onRef,
      isSelected: options.selectedId === node.id,
      isBreakMode: options.isBreakMode,
      draftMode: options.draftMode,
      draftColor: options.draftColor,
    });
  }

  if (node.type === 'Text') {
    const key = node.id ?? stableKey(node, keyIndex);
    const sign = createElement(TextSign, { key, props: node.props, reacts: !!node.whenThen });
    return readSceneMotion(node.props)
      ? createElement(SceneMotionGroup, { key, motion: node.props }, sign)
      : sign;
  }

  const elementType = kind === 'light' ? node.type : 'group';
  const element = createElement(elementType, renderableProps(node, keyIndex), ...children);
  if (kind === 'group' && readSceneMotion(node.props)) {
    const key = node.id ?? stableKey(node, keyIndex);
    return createElement(SceneMotionGroup, { key, motion: node.props }, element);
  }
  return element;
}

function renderableProps(node: R3FNode, keyIndex: number): Record<string, unknown> {
  const props: Record<string, unknown> = { key: node.id ?? stableKey(node, keyIndex) };
  if (node.id) props.name = node.id;

  for (const [key, value] of Object.entries(node.props ?? {})) {
    if (value === undefined || key.startsWith('__')) continue;
    if (RENDERABLE_PROP_KEYS.has(key)) props[key] = value;
  }

  if (node.assetMaturity) {
    props.userData = {
      ...(isRecord(props.userData) ? props.userData : {}),
      holoscriptAssetMaturity: node.assetMaturity,
    };
  }

  return props;
}

function stableKey(node: R3FNode, index: number): string {
  return `${node.type}:${node.id ?? index}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

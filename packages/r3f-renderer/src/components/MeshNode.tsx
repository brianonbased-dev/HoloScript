/**
 * MeshNode — Renders a single HoloScript mesh with full PBR material support.
 *
 * Platform-agnostic: accepts callback props instead of depending on any
 * specific store (Studio, Hololand, etc.).
 */

import { bodyOf } from '../utils/sceneBodies';
import { warmthOf } from '../utils/heat';
import { windOf } from '../utils/wind';
import { drawParts } from '../utils/drawParts';
import { useRef, Suspense, useContext, useEffect } from 'react';
import type { R3FNode } from '@holoscript/core';
import { MeshReflectorMaterial } from '@react-three/drei';
import { FireEmbers, useKeyframeAnimation } from './ProceduralMesh';
import { getGeometry, getMaterialProps, isScaledBody, isFireMesh } from '../utils/materialUtils';
import { ReactionsContext } from './SceneReactions';
import { SurroundingsContext } from './SceneSurroundings';
import { useSceneAnimations } from '../hooks/useSceneAnimations';
import { useSceneMotion } from '../hooks/useSceneMotion';
import { hasMovingPlace, sizeOfParts } from '../utils/playing';
import { useHoloTextures, hasTextures } from '../hooks/useHoloTextures';
import { useProceduralTexture } from '../hooks/useProceduralTexture';

export interface MeshNodeProps {
  node: R3FNode;
  /** Called when the mesh is clicked with the node id */
  onSelect?: (id: string | null) => void;
  /** Called to remove a node (e.g. break mode) */
  onRemove?: (id: string) => void;
  /** Called to register a ref for the node */
  onRef?: (id: string, ref: any) => void;
  /** Whether this node is currently selected */
  isSelected?: boolean;
  /** Whether the editor is in break/delete mode */
  isBreakMode?: boolean;
  /**
   * Draft mode: render as blockout primitive with draft color.
   * Skips textures, procedural maps, and effects for cheapest rendering.
   * Also triggered when `node.props.draftMode` is set (e.g. compiler `draft` trait)
   * or when `node.assetMaturity === 'draft'`.
   */
  draftMode?: boolean;
  /** Override draft color (default: '#88aaff') */
  draftColor?: string;
}

/**
 * Inner material component that loads textures via useLoader (requires Suspense).
 * Only rendered when external textures are detected in material props.
 */
function TexturedMaterial({
  matProps,
  proceduralMaps,
  isBreakMode,
}: {
  matProps: Record<string, any>;
  proceduralMaps: Record<string, any>;
  isBreakMode: boolean;
}) {
  const textureMaps = useHoloTextures(matProps);

  return (
    <meshPhysicalMaterial
      {...matProps}
      {...proceduralMaps}
      {...textureMaps}
      emissive={isBreakMode ? '#ff4444' : matProps.emissive}
      emissiveIntensity={isBreakMode ? 0.3 : matProps.emissiveIntensity}
      color={matProps.color}
    />
  );
}

export function MeshNode({
  node,
  onSelect,
  onRemove,
  onRef,
  isSelected = false,
  isBreakMode = false,
  draftMode = false,
  draftColor = '#88aaff',
}: MeshNodeProps) {
  const meshRef = useRef<any>(null);
  const drawnRef = useRef<any>(null);
  const partsRef = useRef<any>(null);
  const pointer = useContext(ReactionsContext);

  const { props } = node;
  const hsType = props.hsType || 'box';
  const size = props.size || 1;
  const position = props.position || [0, 0, 0];
  const rotation = props.rotation || [0, 0, 0];
  const scale = props.scale || [1, 1, 1];
  const size3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
  const partsSize = sizeOfParts(props);
  const moving = hasMovingPlace(node);
  const body = bodyOf(props, moving);
  const wind = windOf(props);

  // Draft mode: either explicit prop or assetMaturity === 'draft'
  const isDraft =
    Boolean(draftMode) || Boolean(node.props?.draftMode) || node.assetMaturity === 'draft';
  const resolvedDraftColor =
    (typeof node.props?.draftColor === 'string' && node.props.draftColor) || draftColor;
  const geometryDetail = isDraft ? 'low' : 'high';

  useEffect(() => {
    if (meshRef.current && node.id && onRef) {
      onRef(node.id, meshRef.current);
    }
  }, [node.id, onRef]);

  const matProps = getMaterialProps(node);
  // Something for shiny metal and glass to reflect, where the page gives one. Other surfaces
  // keep the light the scene set.
  const surroundings = useContext(SurroundingsContext);
  if (
    surroundings &&
    !matProps.envMap &&
    (matProps.metalness >= 0.5 || matProps.transmission > 0)
  ) {
    matProps.envMap = surroundings;
  }

  // Generate procedural scale texture + normal map where the scene asks for scales
  const proceduralMaps = useProceduralTexture(isScaledBody(hsType, matProps) ? 'scaleFull' : null, {
    size: 512,
    tiling: [3, 3],
  });

  // Keyframe animation
  useKeyframeAnimation(meshRef, props.keyframes);

  // animate: "bounce" | "spin" | "sway", at animSpeed
  useSceneMotion(meshRef, props);

  // animation "open" { … }, on the thing itself and what is part of it
  useSceneAnimations(node, props.holds ? partsRef : drawnRef, partsRef, matProps);

  // Has fire effects? (skip in draft mode)
  const hasFire = !isDraft && isFireMesh(node) && (props.emissiveIntensity ?? 0) > 1.0;

  // Check if we need external texture loading (skip in draft mode)
  const needsTextures = !isDraft && hasTextures(matProps);

  // Recursively render nested children (native asset primitives)
  const childMeshes = drawParts(node.children, (child, key) => (
    <MeshNode
      key={key}
      node={child}
      onSelect={onSelect}
      onRemove={onRemove}
      onRef={onRef}
      isBreakMode={isBreakMode}
      draftMode={isDraft}
      draftColor={resolvedDraftColor}
    />
  ));

  // Draft material: flat color, no textures, cheapest rendering path
  const draftMaterial = isDraft ? (
    <meshBasicMaterial
      color={resolvedDraftColor}
      wireframe={props.draftWireframe || false}
      transparent={props.draftOpacity !== undefined && props.draftOpacity < 1}
      opacity={props.draftOpacity ?? 1.0}
    />
  ) : null;

  // Default material with procedural textures (no external texture loading)
  // Going from solid to see-through needs a new material: three.js fixes that when it is made.
  // So does skin with seeds or dimples in it.
  const see = `${matProps.transparent ? 'through' : 'solid'}${matProps.onBeforeCompile ? ` ${matProps.customProgramCacheKey()}` : ''}`;
  const defaultMaterial = (
    <meshPhysicalMaterial
      key={see}
      {...matProps}
      {...proceduralMaps}
      emissive={isBreakMode ? '#ff4444' : matProps.emissive}
      emissiveIntensity={isBreakMode ? 0.3 : matProps.emissiveIntensity}
      color={matProps.color}
    />
  );

  return (
    <group ref={meshRef} userData={props.holds || props.works || wind ? { ...(props.holds ? { holds: body, warmth: warmthOf(props), nodeId: node.id, sceneKey: props.sceneKey, viewable: props.viewable } : {}), ...(props.works ? { works: props.works, key: props.sceneKey, moves: true } : {}), ...(wind ? { wind } : {}) } : undefined}>
      {!props.holds && <mesh
        ref={drawnRef}
        position={position}
        rotation={rotation}
        scale={size3}
        userData={{ nodeId: node.id, sceneKey: props.sceneKey, body, warmth: warmthOf(props), bounces: props.animate === 'bounce', viewable: props.viewable, onePiece: props.onePiece, ...(moving && { rest: { position, rotation, scale: size3 } }) }}
        castShadow={props.sceneShadow?.cast ?? false}
        receiveShadow={props.sceneShadow?.receive ?? false}
        onClick={(e: any) => {
          e.stopPropagation();
          if (isBreakMode && node.id) {
            onRemove?.(node.id);
          } else {
            onSelect?.(node.id || null);
            pointer?.click(props.sceneKey as string);
          }
        }}
        onPointerDown={
          pointer && !isBreakMode
            ? (e: any) => {
                e.stopPropagation();
                pointer.down(props.sceneKey as string, e.pointerType);
              }
            : undefined
        }
        onPointerOver={(e: any) => {
          if (isBreakMode) {
            e.stopPropagation();
            document.body.style.cursor = 'crosshair';
          } else if (pointer) {
            e.stopPropagation(); // what is behind it is not pointed at
            pointer.over(props.sceneKey as string);
          }
        }}
        onPointerOut={() => {
          if (isBreakMode) {
            document.body.style.cursor = 'default';
          } else pointer?.out(props.sceneKey as string);
        }}
      >
        {getGeometry(hsType, size, props, geometryDetail, node)}
        {isDraft ? (
          draftMaterial
        ) : props.reflective && !isBreakMode ? (
          // Generic reflective surface (e.g. a compiled water plane): a mirror material
          // so the scene above reflects in it. Activates only when a node opts in.
          <MeshReflectorMaterial
            color={matProps.color ?? '#0a1a14'}
            resolution={512}
            mirror={0.55}
            blur={[300, 100]}
            mixBlur={8}
            mixStrength={1.2}
            roughness={matProps.roughness ?? 0.4}
            metalness={matProps.metalness ?? 0.6}
            depthScale={1}
            minDepthThreshold={0.4}
            maxDepthThreshold={1.2}
          />
        ) : needsTextures ? (
          <Suspense fallback={defaultMaterial}>
            <TexturedMaterial
              matProps={matProps}
              proceduralMaps={proceduralMaps}
              isBreakMode={isBreakMode}
            />
          </Suspense>
        ) : (
          defaultMaterial
        )}
        {isSelected && !isBreakMode && (
          <mesh>
            {getGeometry(hsType, size * 1.05, props, geometryDetail, node)}
            <meshBasicMaterial color="#3b82f6" wireframe transparent opacity={0.4} />
          </mesh>
        )}
      </mesh>}
      {/* Fire ember particles */}
      {hasFire && <FireEmbers position={position} />}
      {/* Parts are placed from what they belong to, and turn with it. A size is its own, but for scale_parts. */}
      {childMeshes && childMeshes.length > 0 && (
        <group
          ref={partsRef}
          position={position}
          rotation={props.partsTurn ?? [0, 0, 0]}
          scale={partsSize}
          userData={moving ? { rest: { position, rotation: props.partsTurn ?? [0, 0, 0], scale: partsSize } } : undefined}
        >
          {childMeshes}
        </group>
      )}
    </group>
  );
}

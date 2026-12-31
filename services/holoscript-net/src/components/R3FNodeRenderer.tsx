'use client';

import { Component, Suspense, type ComponentProps, type ReactNode } from 'react';
import type { R3FNode } from '@holoscript/core';
import { Text, Sparkles, Environment } from '@react-three/drei';
import {
  MeshNode,
  ShaderMeshNode,
  hasShaderTrait,
  AnimatedMeshNode,
  LODMeshNode,
  hasLOD,
  DraftMeshNode,
  partitionStudioChildren,
  buildScatterMesh,
  resolveEnvironmentPreset,
} from '@holoscript/r3f-renderer';
import { PostProcessingNode } from './PostProcessingNode';
import { GLTFModelNode } from './GLTFModelNode';
import { CompiledLotusMeshNode } from './scene/CompiledLotusMeshNode';
import { TimelineDriver } from './scene/TimelineDriver';
import { AnimatedTransformGroup } from './scene/AnimatedTransformGroup';

interface R3FNodeRendererProps {
  node: R3FNode;
}

/**
 * Keeps a lighting picture that fails to load from taking the page down.
 *
 * drei's <Environment preset> fetches an .hdr file from another host. When that one file is
 * blocked, missing or broken, the load throws while React draws. With nothing to catch it, the
 * error leaves the 3D canvas and React removes the whole page: a blank site, for a decoration.
 * This catches it at the lighting itself. The scene goes on with its own lamps.
 */
export class LightingBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn(
      '[holoscript.net] A lighting picture did not load. The scene keeps its own lamps.',
      error instanceof Error ? error.message : error,
    );
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * The only way this service mounts a lighting picture: drei's <Environment>, fenced off twice.
 * The boundary takes a load that fails. The Suspense of its own takes a load that is slow or
 * never finishes, so the rest of the scene does not wait on a decoration.
 * src/components/__tests__/lighting-failure-stays-in-the-scene.test.tsx fails when a scene
 * mounts <Environment> any other way.
 */
export function SceneLighting(props: ComponentProps<typeof Environment>) {
  return (
    <LightingBoundary>
      <Suspense fallback={null}>
        <Environment {...props} />
      </Suspense>
    </LightingBoundary>
  );
}

function renderNetChildList(rest: R3FNode[]) {
  return rest.map((child: R3FNode, i: number) => (
    <R3FNodeRenderer key={child.id || `child-${i}`} node={child} />
  ));
}

export function R3FNodeRenderer({ node }: R3FNodeRendererProps) {
  const { props } = node;

  switch (node.type) {
    case 'mesh': {
      // I.007: a node carrying a compiled-from-.holo material spec renders via
      // CompiledLotusMeshNode (material built from the declaration, not hand-authored).
      // Its scaffold nodes (water + lily pads) are emitted as generic mesh children.
      if (props.__compiledMaterial) {
        const scaffoldNodes = (props.__scaffoldNodes as R3FNode[] | undefined) ?? [];
        return (
          <group
            position={props.position as [number, number, number] | undefined}
            rotation={props.rotation as [number, number, number] | undefined}
            scale={props.scale as [number, number, number] | number | undefined}
          >
            <CompiledLotusMeshNode node={node} />
            {scaffoldNodes.map((n, i) => (
              <R3FNodeRenderer key={n.id || `scaffold-${i}`} node={n} />
            ))}
          </group>
        );
      }

      // Check if this mesh has a custom shader trait
      const isShaderMesh = hasShaderTrait(node);
      // Check if this mesh has LOD configuration
      const isLODMesh = hasLOD(node);
      // Check if this mesh has keyframe animations
      const hasKeyframes =
        props.keyframes && Array.isArray(props.keyframes) && props.keyframes.length > 0;
      // Non-mesh children (lights, effects) still render via R3FNodeRenderer
      const nonMeshChildren = node.children
        ?.filter((c: R3FNode) => c.type !== 'mesh')
        .map((child: R3FNode, i: number) => (
          <R3FNodeRenderer key={child.id || `non-mesh-${i}`} node={child} />
        ));

      let meshComponent;
      // Draft maturity: render as geometric primitive (blockout / collision proxy)
      if (node.assetMaturity === 'draft') {
        meshComponent = (
          <DraftMeshNode
            node={node}
            shape={(props.draftShape || props.hsType || 'box') as any}
            showWireframe={props.draftWireframe}
            color={props.draftColor}
          />
        );
      } else if (isShaderMesh) {
        meshComponent = <ShaderMeshNode node={node} />;
      } else if (isLODMesh) {
        const distances = props.lodDistances || [0, 25, 50];
        meshComponent = <LODMeshNode node={node} distances={distances} />;
      } else if (hasKeyframes) {
        meshComponent = <AnimatedMeshNode node={node} />;
      } else {
        meshComponent = <MeshNode node={node} />;
      }

      return (
        <group>
          {meshComponent}
          {nonMeshChildren}
        </group>
      );
    }

    case 'group': {
      const { batchableDraftMeshes, rest } = partitionStudioChildren(node.children);
      const inner = (
        <>
          {batchableDraftMeshes.length > 0 && (
            <DraftMeshNode
              key="r3f-draft-batch"
              nodes={batchableDraftMeshes}
              wireframe={batchableDraftMeshes.some((n) => n.props.draftWireframe)}
            />
          )}
          {renderNetChildList(rest)}
        </>
      );
      // A compiled node may declare its transform is timeline-driven (a stem that
      // rises, a leaf that unfurls): play those channels generically.
      if (props.__animatedTransform) {
        return <AnimatedTransformGroup node={node}>{inner}</AnimatedTransformGroup>;
      }
      return (
        <group position={props.position} rotation={props.rotation} scale={props.scale}>
          {inner}
        </group>
      );
    }

    // Compiled `.holo` `timeline` block — drives developmentalTime + other animated
    // targets that compiled mesh nodes read via timelineRuntime.
    case 'Timeline':
      return <TimelineDriver node={node} />;
    case 'TimelineEntry':
      // Data node consumed by TimelineDriver; renders nothing standalone.
      return null;

    case 'directionalLight':
      return (
        <directionalLight
          color={props.color}
          intensity={props.intensity ?? 1}
          position={props.position || [5, 10, 5]}
          castShadow={props.shadows ?? false}
        />
      );

    case 'ambientLight':
      return <ambientLight color={props.color} intensity={props.intensity ?? 0.4} />;

    case 'pointLight':
      return (
        <pointLight
          color={props.color}
          intensity={props.intensity ?? 1}
          position={props.position || [0, 5, 0]}
          distance={props.distance}
          decay={props.decay ?? 2}
        />
      );

    case 'spotLight':
      return (
        <spotLight
          color={props.color}
          intensity={props.intensity ?? 1}
          position={props.position || [0, 10, 0]}
          angle={props.angle ?? 0.3}
          penumbra={props.penumbra ?? 0.5}
          castShadow={props.shadows ?? false}
        />
      );

    case 'hemisphereLight':
      return (
        <hemisphereLight
          color={props.color || '#ffffff'}
          groundColor={props.groundColor || '#444444'}
          intensity={props.intensity ?? 0.5}
        />
      );

    case 'Text':
      return (
        <Text
          position={props.position}
          rotation={props.rotation}
          fontSize={props.fontSize ?? 0.5}
          color={props.color || '#ffffff'}
          anchorX="center"
          anchorY="middle"
        >
          {props.text || props.content || ''}
        </Text>
      );

    case 'Sparkles':
      return (
        <Sparkles
          count={props.count ?? 50}
          size={props.size ?? 2}
          scale={props.scale ?? 5}
          color={props.color}
          speed={props.speed ?? 0.5}
        />
      );

    case 'Environment':
      return (
        <SceneLighting
          preset={resolveEnvironmentPreset(props)}
          background={props.background ?? false}
        />
      );

    case 'fog':
      return (
        <fog attach="fog" args={[props.color || '#cccccc', props.near ?? 10, props.far ?? 100]} />
      );

    case 'EffectComposer':
      return <PostProcessingNode node={node} />;

    case 'gltfModel': {
      const animTrait = node.traits?.get('animation' as any);
      const action = animTrait ? (animTrait.properties?.state as string ?? 'idle') : 'idle';
      return (
        <GLTFModelNode
          node={node}
          src={props.src || props.model || ''}
          position={props.position}
          rotation={props.rotation}
          scale={props.scale}
          action={action}
        />
      );
    }

    case 'rectAreaLight':
      return (
        <rectAreaLight
          color={props.color || '#ffffff'}
          intensity={props.intensity ?? 1}
          width={props.width ?? 4}
          height={props.height ?? 4}
          position={props.position || [0, 5, 0]}
          rotation={props.rotation}
        />
      );

    case 'scatter': {
      const scatterMesh = buildScatterMesh(node);
      return scatterMesh ? <primitive object={scatterMesh} dispose={null} /> : null;
    }

    default: {
      // Unknown type — wrap in group and render children
      const { batchableDraftMeshes, rest } = partitionStudioChildren(node.children);
      return (
        <group position={props.position} rotation={props.rotation} scale={props.scale}>
          {batchableDraftMeshes.length > 0 && (
            <DraftMeshNode
              key="r3f-draft-batch"
              nodes={batchableDraftMeshes}
              wireframe={batchableDraftMeshes.some((n) => n.props.draftWireframe)}
            />
          )}
          {renderNetChildList(rest)}
        </group>
      );
    }
  }
}

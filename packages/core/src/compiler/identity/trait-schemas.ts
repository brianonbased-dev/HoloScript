/**
 * The hand-written trait schemas and their ranges, apart from `ConfabulationValidator` so that
 * reading a scene does not load the validator and the schemas generated for it.
 */

/**
 * Allowed types for trait property values.
 */
export type TraitPropertyType =
  'string' | 'number' | 'boolean' | 'array' | 'object' | 'color' | 'vector3' | 'enum' | 'any';

/**
 * Schema definition for a single trait property.
 */
export interface TraitPropertySchema {
  /** Property name */
  name: string;

  /** Expected type */
  type: TraitPropertyType;

  /** Whether the property is required */
  required?: boolean;

  /** Default value (if any) */
  defaultValue?: unknown;

  /** Minimum value (for numbers) */
  min?: number;

  /** Maximum value (for numbers) */
  max?: number;

  /** Allowed enum values (for enum type) */
  enumValues?: string[];

  /** Description for diagnostics */
  description?: string;

  // ── Authoring affordances (derived from a trait's `ui:` block) ──────────────
  // These carry no enforcement weight: they tell an editor how to PRESENT the
  // property. A property that declares none of them still validates identically.

  /** Human-readable field name for editors, e.g. "Walk Speed" for `walkSpd`. */
  label?: string;

  /** Increment an editor should step a numeric control by (slider/number input). */
  step?: number;

  /** True when a property is implementation detail and must not be offered for editing. */
  hidden?: boolean;
}

/**
 * Schema definition for a complete trait.
 */
export interface TraitSchema {
  /** Canonical trait name (e.g., 'grabbable', 'physics') */
  name: string;

  /** Trait category (e.g., 'interaction', 'physics', 'visual') */
  category: string;

  /** Property schemas for this trait */
  properties: TraitPropertySchema[];

  /** Traits that conflict with this one (mutually exclusive) */
  conflictsWith?: string[];

  /** Traits that this one requires as prerequisites */
  requires?: string[];
}

/** What is wrong with a number outside its property's range, or null. */
export function outOfRange(
  property: TraitPropertySchema,
  value: unknown,
  traitName: string
): { message: string; suggestion: string } | null {
  if (typeof value !== 'number') return null;
  const has = `Property "${property.name}" on "@${traitName}" has value ${value}`;
  if (property.min !== undefined && value < property.min)
    return {
      message: `${has} but minimum is ${property.min}`,
      suggestion: `Use a value >= ${property.min}`,
    };
  if (property.max !== undefined && value > property.max)
    return {
      message: `${has} but maximum is ${property.max}`,
      suggestion: `Use a value <= ${property.max}`,
    };
  return null;
}

// =============================================================================
// BUILT-IN TRAIT SCHEMA REGISTRY
// =============================================================================

/**
 * Built-in trait schemas derived from @holoscript/core's 1,800+ traits.
 *
 * This registry contains schema definitions for the most commonly used
 * traits. Schemas are derived from:
 * - VRTraitSystem handler defaultConfig objects
 * - TRAIT_DOCS parameter definitions
 * - TraitHandler<TConfig> generic type parameters
 *
 * The registry is extensible via ConfabulationValidatorConfig.customSchemas.
 */
export const BUILT_IN_TRAIT_SCHEMAS: TraitSchema[] = [
  // =========================================================================
  // INTERACTION TRAITS
  // =========================================================================
  {
    name: 'grabbable',
    category: 'interaction',
    properties: [
      {
        name: 'snap_to_hand',
        type: 'boolean',
        defaultValue: true,
        description: 'Snap object to hand when grabbed',
      },
      {
        name: 'two_handed',
        type: 'boolean',
        defaultValue: false,
        description: 'Require two hands to grab',
      },
      {
        name: 'haptic_on_grab',
        type: 'number',
        defaultValue: 0.5,
        min: 0,
        max: 1,
        description: 'Haptic intensity on grab',
      },
      {
        name: 'grab_points',
        type: 'array',
        defaultValue: [],
        description: 'Specific grab point positions',
      },
      {
        name: 'preserve_rotation',
        type: 'boolean',
        defaultValue: false,
        description: 'Preserve rotation on grab',
      },
      {
        name: 'highlight',
        type: 'boolean',
        defaultValue: true,
        description: 'Highlight when in grab range',
      },
    ],
  },
  {
    name: 'throwable',
    category: 'interaction',
    requires: ['grabbable'],
    properties: [
      {
        name: 'velocity_multiplier',
        type: 'number',
        defaultValue: 1,
        min: 0,
        max: 100,
        description: 'Multiplier for throw velocity',
      },
      {
        name: 'gravity',
        type: 'boolean',
        defaultValue: true,
        description: 'Apply gravity after throw',
      },
      {
        name: 'max_velocity',
        type: 'number',
        defaultValue: 50,
        min: 0,
        description: 'Maximum throw velocity',
      },
      { name: 'spin', type: 'boolean', defaultValue: true, description: 'Apply spin on throw' },
      { name: 'bounce', type: 'boolean', defaultValue: false, description: 'Bounce on impact' },
    ],
  },
  {
    name: 'holdable',
    category: 'interaction',
    requires: ['grabbable'],
    properties: [
      {
        name: 'offset',
        type: 'array',
        defaultValue: [0, 0, 0],
        description: 'Position offset when held',
      },
      {
        name: 'rotation',
        type: 'array',
        defaultValue: [0, 0, 0],
        description: 'Rotation offset when held',
      },
    ],
  },
  {
    name: 'clickable',
    category: 'interaction',
    properties: [
      { name: 'highlight', type: 'boolean', defaultValue: true, description: 'Highlight on hover' },
      {
        name: 'debounce',
        type: 'number',
        defaultValue: 200,
        min: 0,
        description: 'Debounce time in ms',
      },
    ],
  },
  {
    name: 'hoverable',
    category: 'interaction',
    properties: [
      {
        name: 'highlight_color',
        type: 'string',
        defaultValue: '#ffffff',
        description: 'Color when hovered',
      },
      {
        name: 'scale_on_hover',
        type: 'number',
        defaultValue: 1.1,
        min: 0,
        description: 'Scale multiplier on hover',
      },
      {
        name: 'show_tooltip',
        type: 'boolean',
        defaultValue: false,
        description: 'Show tooltip on hover',
      },
      {
        name: 'tooltip_offset',
        type: 'array',
        defaultValue: [0, 0.2, 0],
        description: 'Tooltip offset from object',
      },
      { name: 'glow', type: 'boolean', defaultValue: false, description: 'Glow effect on hover' },
    ],
  },
  {
    name: 'draggable',
    category: 'interaction',
    properties: [
      {
        name: 'axis',
        type: 'enum',
        enumValues: ['x', 'y', 'z', 'xy', 'xz', 'yz', 'all'],
        defaultValue: 'all',
        description: 'Constrain to axis',
      },
      { name: 'bounds', type: 'object', description: 'Movement bounds' },
    ],
  },
  {
    name: 'pointable',
    category: 'interaction',
    properties: [
      {
        name: 'highlight_on_point',
        type: 'boolean',
        defaultValue: true,
        description: 'Highlight when pointed at',
      },
      {
        name: 'highlight_color',
        type: 'string',
        defaultValue: '#00ff00',
        description: 'Highlight color',
      },
      {
        name: 'cursor_style',
        type: 'enum',
        enumValues: ['pointer', 'crosshair', 'grab', 'default'],
        defaultValue: 'pointer',
        description: 'Cursor style',
      },
    ],
  },
  {
    name: 'scalable',
    category: 'interaction',
    properties: [
      {
        name: 'min_scale',
        type: 'number',
        defaultValue: 0.1,
        min: 0,
        description: 'Minimum scale',
      },
      { name: 'max_scale', type: 'number', defaultValue: 10, min: 0, description: 'Maximum scale' },
      { name: 'uniform', type: 'boolean', defaultValue: true, description: 'Uniform scaling' },
      { name: 'pivot', type: 'array', defaultValue: [0, 0, 0], description: 'Scale pivot point' },
    ],
  },
  {
    name: 'rotatable',
    category: 'interaction',
    properties: [
      {
        name: 'axis',
        type: 'enum',
        enumValues: ['x', 'y', 'z', 'all'],
        defaultValue: 'all',
        description: 'Rotation axis constraint',
      },
      { name: 'snap_angles', type: 'array', defaultValue: [], description: 'Snap rotation angles' },
      {
        name: 'speed',
        type: 'number',
        defaultValue: 1,
        min: 0,
        description: 'Rotation speed multiplier',
      },
    ],
  },
  {
    name: 'snappable',
    category: 'interaction',
    properties: [
      {
        name: 'snap_points',
        type: 'array',
        defaultValue: [],
        description: 'Snap target positions',
      },
      {
        name: 'snap_distance',
        type: 'number',
        defaultValue: 0.3,
        min: 0,
        description: 'Snap activation distance',
      },
      {
        name: 'snap_rotation',
        type: 'boolean',
        defaultValue: false,
        description: 'Snap rotation as well',
      },
      {
        name: 'magnetic',
        type: 'boolean',
        defaultValue: false,
        description: 'Magnetic snap effect',
      },
    ],
  },

  // =========================================================================
  // PHYSICS TRAITS
  // =========================================================================
  {
    name: 'collidable',
    category: 'physics',
    properties: [
      {
        name: 'shape',
        type: 'enum',
        enumValues: ['box', 'sphere', 'capsule', 'mesh', 'auto'],
        defaultValue: 'auto',
        description: 'Collision shape',
      },
      { name: 'layer', type: 'string', defaultValue: 'default', description: 'Collision layer' },
      { name: 'trigger', type: 'boolean', defaultValue: false, description: 'Is trigger collider' },
    ],
  },
  {
    name: 'physics',
    category: 'physics',
    properties: [
      { name: 'mass', type: 'number', defaultValue: 1, min: 0, description: 'Object mass in kg' },
      {
        name: 'restitution',
        type: 'number',
        defaultValue: 0.5,
        min: 0,
        max: 1,
        description: 'Bounciness (0-1)',
      },
      {
        name: 'friction',
        type: 'number',
        defaultValue: 0.5,
        min: 0,
        max: 1,
        description: 'Surface friction (0-1)',
      },
      { name: 'gravity', type: 'boolean', defaultValue: true, description: 'Affected by gravity' },
      {
        name: 'linear_damping',
        type: 'number',
        defaultValue: 0,
        min: 0,
        max: 1,
        description: 'Linear velocity damping',
      },
      {
        name: 'angular_damping',
        type: 'number',
        defaultValue: 0.05,
        min: 0,
        max: 1,
        description: 'Angular velocity damping',
      },
    ],
  },
  {
    name: 'rigid',
    category: 'physics',
    properties: [
      {
        name: 'type',
        type: 'enum',
        enumValues: ['dynamic', 'static', 'kinematic'],
        defaultValue: 'dynamic',
        description: 'Rigid body type',
      },
      { name: 'mass', type: 'number', defaultValue: 1, min: 0, description: 'Mass in kg' },
    ],
  },
  {
    name: 'kinematic',
    category: 'physics',
    properties: [
      {
        name: 'interpolation',
        type: 'boolean',
        defaultValue: true,
        description: 'Interpolate movement',
      },
    ],
  },
  {
    name: 'trigger',
    category: 'physics',
    properties: [
      {
        name: 'shape',
        type: 'enum',
        enumValues: ['box', 'sphere', 'capsule'],
        defaultValue: 'box',
        description: 'Trigger zone shape',
      },
      { name: 'size', type: 'array', description: 'Trigger zone size' },
    ],
  },
  {
    name: 'gravity',
    category: 'physics',
    properties: [
      { name: 'strength', type: 'number', defaultValue: 9.81, description: 'Gravity strength' },
      {
        name: 'direction',
        type: 'array',
        defaultValue: [0, -1, 0],
        description: 'Gravity direction vector',
      },
    ],
  },

  // =========================================================================
  // VISUAL TRAITS
  // =========================================================================
  {
    name: 'glowing',
    category: 'visual',
    properties: [
      { name: 'color', type: 'string', defaultValue: '#ffffff', description: 'Glow color' },
      { name: 'intensity', type: 'number', defaultValue: 1, min: 0, description: 'Glow intensity' },
      { name: 'radius', type: 'number', defaultValue: 1, min: 0, description: 'Glow radius' },
    ],
  },
  {
    name: 'emissive',
    category: 'visual',
    properties: [
      { name: 'color', type: 'string', defaultValue: '#ffffff', description: 'Emissive color' },
      {
        name: 'intensity',
        type: 'number',
        defaultValue: 1,
        min: 0,
        description: 'Emission intensity',
      },
    ],
  },
  {
    name: 'transparent',
    category: 'visual',
    properties: [
      {
        name: 'opacity',
        type: 'number',
        defaultValue: 0.5,
        min: 0,
        max: 1,
        description: 'Opacity value (0-1)',
      },
    ],
  },
  {
    name: 'reflective',
    category: 'visual',
    properties: [
      {
        name: 'roughness',
        type: 'number',
        defaultValue: 0.1,
        min: 0,
        max: 1,
        description: 'Surface roughness (0-1)',
      },
      {
        name: 'metalness',
        type: 'number',
        defaultValue: 1,
        min: 0,
        max: 1,
        description: 'Metalness (0-1)',
      },
    ],
  },
  {
    name: 'animated',
    category: 'visual',
    properties: [
      { name: 'clip', type: 'string', description: 'Animation clip name' },
      { name: 'loop', type: 'boolean', defaultValue: true, description: 'Loop animation' },
      { name: 'speed', type: 'number', defaultValue: 1, min: 0, description: 'Playback speed' },
      { name: 'autoplay', type: 'boolean', defaultValue: true, description: 'Auto-play on load' },
    ],
  },
  {
    name: 'billboard',
    category: 'visual',
    properties: [
      {
        name: 'axis',
        type: 'enum',
        enumValues: ['all', 'y'],
        defaultValue: 'all',
        description: 'Billboard axis constraint',
      },
    ],
  },
  {
    name: 'color',
    category: 'visual',
    properties: [
      { name: 'value', type: 'string', description: 'Color value (hex, named, or rgb)' },
    ],
  },
  {
    name: 'material',
    category: 'visual',
    properties: [
      {
        name: 'type',
        type: 'enum',
        enumValues: ['pbr', 'standard', 'unlit', 'transparent', 'volumetric', 'custom', 'neural'],
        defaultValue: 'pbr',
        description: 'Material type',
      },
      { name: 'color', type: 'string', description: 'Base color' },
      {
        name: 'metallic',
        type: 'number',
        defaultValue: 0,
        min: 0,
        max: 1,
        description: 'Metalness (0-1)',
      },
      {
        name: 'roughness',
        type: 'number',
        defaultValue: 0.5,
        min: 0,
        max: 1,
        description: 'Roughness (0-1)',
      },
      {
        name: 'opacity',
        type: 'number',
        defaultValue: 1,
        min: 0,
        max: 1,
        description: 'Opacity (0-1)',
      },
      { name: 'emissive', type: 'string', description: 'Emissive color' },
      {
        name: 'emissive_intensity',
        type: 'number',
        defaultValue: 0,
        min: 0,
        description: 'Emissive intensity',
      },
    ],
  },
  {
    name: 'texture',
    category: 'visual',
    properties: [
      { name: 'path', type: 'string', required: true, description: 'Texture file path or URL' },
      {
        name: 'channel',
        type: 'enum',
        enumValues: [
          'baseColor',
          'normalMap',
          'roughnessMap',
          'metallicMap',
          'ambientOcclusionMap',
          'emissionMap',
          'heightMap',
          'displacementMap',
        ],
        defaultValue: 'baseColor',
        description: 'Texture channel',
      },
      { name: 'scale', type: 'object', description: 'UV tiling scale' },
      { name: 'offset', type: 'object', description: 'UV offset' },
    ],
  },

  // =========================================================================
  // NETWORKING TRAITS
  // =========================================================================
  {
    name: 'networked',
    category: 'networking',
    properties: [
      {
        name: 'mode',
        type: 'enum',
        enumValues: ['owner', 'shared', 'server'],
        defaultValue: 'owner',
        description: 'Sync authority mode',
      },
      { name: 'syncProperties', type: 'array', description: 'Properties to synchronize' },
      {
        name: 'syncRate',
        type: 'number',
        defaultValue: 20,
        min: 1,
        max: 120,
        description: 'Sync rate in Hz',
      },
      {
        name: 'interpolation',
        type: 'boolean',
        defaultValue: true,
        description: 'Enable interpolation',
      },
      {
        name: 'channel',
        type: 'enum',
        enumValues: ['reliable', 'unreliable', 'ordered'],
        defaultValue: 'reliable',
        description: 'Network channel',
      },
    ],
  },
  {
    name: 'synced',
    category: 'networking',
    properties: [
      { name: 'properties', type: 'array', description: 'Properties to sync' },
      { name: 'rate', type: 'number', defaultValue: 30, min: 1, description: 'Sync rate' },
    ],
  },
  {
    name: 'persistent',
    category: 'networking',
    properties: [
      {
        name: 'storage',
        type: 'enum',
        enumValues: ['local', 'cloud', 'blockchain'],
        defaultValue: 'local',
        description: 'Persistence backend',
      },
      { name: 'key', type: 'string', description: 'Storage key' },
    ],
  },
  {
    name: 'owned',
    category: 'networking',
    properties: [
      {
        name: 'transferable',
        type: 'boolean',
        defaultValue: true,
        description: 'Can ownership be transferred',
      },
    ],
  },
  {
    name: 'host_only',
    category: 'networking',
    properties: [],
  },

  // =========================================================================
  // BEHAVIOR TRAITS
  // =========================================================================
  {
    name: 'stackable',
    category: 'behavior',
    properties: [
      {
        name: 'stack_axis',
        type: 'enum',
        enumValues: ['x', 'y', 'z'],
        defaultValue: 'y',
        description: 'Stacking axis',
      },
      {
        name: 'stack_offset',
        type: 'number',
        defaultValue: 0,
        description: 'Offset between stacked objects',
      },
      {
        name: 'max_stack',
        type: 'number',
        defaultValue: 10,
        min: 1,
        description: 'Maximum stack height',
      },
      {
        name: 'snap_distance',
        type: 'number',
        defaultValue: 0.5,
        min: 0,
        description: 'Snap distance for stacking',
      },
    ],
  },
  {
    name: 'attachable',
    category: 'behavior',
    properties: [
      { name: 'attach_point', type: 'string', description: 'Named attachment point' },
      { name: 'detachable', type: 'boolean', defaultValue: true, description: 'Can be detached' },
    ],
  },
  {
    name: 'equippable',
    category: 'behavior',
    requires: ['grabbable'],
    properties: [
      {
        name: 'slot',
        type: 'enum',
        enumValues: ['head', 'hand_left', 'hand_right', 'body', 'back', 'hip'],
        description: 'Equipment slot',
      },
      { name: 'offset', type: 'array', description: 'Position offset when equipped' },
      { name: 'rotation', type: 'array', description: 'Rotation offset when equipped' },
    ],
  },
  {
    name: 'consumable',
    category: 'behavior',
    properties: [
      { name: 'uses', type: 'number', defaultValue: 1, min: 1, description: 'Number of uses' },
      {
        name: 'destroy_on_use',
        type: 'boolean',
        defaultValue: true,
        description: 'Destroy after last use',
      },
    ],
  },
  {
    name: 'destructible',
    category: 'behavior',
    properties: [
      { name: 'health', type: 'number', defaultValue: 100, min: 0, description: 'Hit points' },
      {
        name: 'fragments',
        type: 'number',
        defaultValue: 8,
        min: 1,
        description: 'Number of fragments',
      },
    ],
  },
  {
    name: 'breakable',
    category: 'behavior',
    properties: [
      {
        name: 'break_velocity',
        type: 'number',
        defaultValue: 5,
        min: 0,
        description: 'Velocity threshold to break',
      },
      {
        name: 'fragments',
        type: 'number',
        defaultValue: 8,
        min: 1,
        description: 'Number of fragments',
      },
      { name: 'fragment_mesh', type: 'string', description: 'Custom fragment mesh' },
      { name: 'sound_on_break', type: 'string', description: 'Sound effect on break' },
      { name: 'respawn', type: 'boolean', defaultValue: false, description: 'Respawn after break' },
      {
        name: 'respawn_time',
        type: 'number',
        defaultValue: 5,
        min: 0,
        description: 'Respawn delay in seconds',
      },
    ],
  },
  {
    name: 'character',
    category: 'behavior',
    properties: [
      {
        name: 'height',
        type: 'number',
        defaultValue: 1.8,
        min: 0,
        description: 'Character height',
      },
      { name: 'speed', type: 'number', defaultValue: 5, min: 0, description: 'Movement speed' },
    ],
  },

  // =========================================================================
  // SPATIAL TRAITS
  // =========================================================================
  {
    name: 'anchor',
    category: 'spatial',
    properties: [
      {
        name: 'type',
        type: 'enum',
        enumValues: ['plane', 'point', 'image', 'face', 'body'],
        defaultValue: 'plane',
        description: 'Anchor type',
      },
      {
        name: 'tracking',
        type: 'boolean',
        defaultValue: true,
        description: 'Enable tracking updates',
      },
    ],
  },
  {
    name: 'tracked',
    category: 'spatial',
    properties: [
      {
        name: 'source',
        type: 'enum',
        enumValues: ['hand', 'head', 'controller', 'eye', 'body'],
        description: 'Tracking source',
      },
    ],
  },
  {
    name: 'world_locked',
    category: 'spatial',
    properties: [
      {
        name: 'drift_correction',
        type: 'boolean',
        defaultValue: true,
        description: 'Correct tracking drift',
      },
    ],
  },
  {
    name: 'hand_tracked',
    category: 'spatial',
    properties: [
      {
        name: 'hand',
        type: 'enum',
        enumValues: ['left', 'right', 'both'],
        defaultValue: 'both',
        description: 'Which hand to track',
      },
      { name: 'joint', type: 'string', description: 'Specific hand joint to track' },
    ],
  },
  {
    name: 'eye_tracked',
    category: 'spatial',
    properties: [
      {
        name: 'dwell_time',
        type: 'number',
        defaultValue: 1.0,
        min: 0,
        description: 'Dwell activation time in seconds',
      },
      { name: 'highlight', type: 'boolean', defaultValue: true, description: 'Highlight on gaze' },
    ],
  },
  {
    name: 'position',
    category: 'spatial',
    properties: [
      { name: 'x', type: 'number', defaultValue: 0, description: 'X position' },
      { name: 'y', type: 'number', defaultValue: 0, description: 'Y position' },
      { name: 'z', type: 'number', defaultValue: 0, description: 'Z position' },
    ],
  },
  {
    name: 'rotation',
    category: 'spatial',
    properties: [
      { name: 'x', type: 'number', defaultValue: 0, description: 'X rotation (degrees)' },
      { name: 'y', type: 'number', defaultValue: 0, description: 'Y rotation (degrees)' },
      { name: 'z', type: 'number', defaultValue: 0, description: 'Z rotation (degrees)' },
    ],
  },
  {
    name: 'scale',
    category: 'spatial',
    properties: [
      { name: 'x', type: 'number', defaultValue: 1, min: 0, description: 'X scale' },
      { name: 'y', type: 'number', defaultValue: 1, min: 0, description: 'Y scale' },
      { name: 'z', type: 'number', defaultValue: 1, min: 0, description: 'Z scale' },
    ],
  },

  // =========================================================================
  // AUDIO TRAITS
  // =========================================================================
  {
    name: 'spatial_audio',
    category: 'audio',
    properties: [
      { name: 'src', type: 'string', description: 'Audio source file' },
      {
        name: 'volume',
        type: 'number',
        defaultValue: 1,
        min: 0,
        max: 1,
        description: 'Volume (0-1)',
      },
      {
        name: 'rolloff',
        type: 'enum',
        enumValues: ['linear', 'logarithmic', 'inverse'],
        defaultValue: 'logarithmic',
        description: 'Distance rolloff model',
      },
      {
        name: 'refDistance',
        type: 'number',
        defaultValue: 1,
        min: 0,
        description: 'Reference distance',
      },
      {
        name: 'maxDistance',
        type: 'number',
        defaultValue: 100,
        min: 0,
        description: 'Max audible distance',
      },
    ],
  },
  {
    name: 'ambient',
    category: 'audio',
    properties: [
      { name: 'src', type: 'string', description: 'Audio source file' },
      {
        name: 'volume',
        type: 'number',
        defaultValue: 0.5,
        min: 0,
        max: 1,
        description: 'Volume (0-1)',
      },
      { name: 'loop', type: 'boolean', defaultValue: true, description: 'Loop playback' },
    ],
  },
  {
    name: 'voice_activated',
    category: 'audio',
    properties: [
      {
        name: 'threshold',
        type: 'number',
        defaultValue: 0.3,
        min: 0,
        max: 1,
        description: 'Voice activation threshold',
      },
      { name: 'keyword', type: 'string', description: 'Activation keyword' },
    ],
  },
  {
    name: 'sound',
    category: 'audio',
    properties: [
      { name: 'src', type: 'string', description: 'Sound file path' },
      { name: 'volume', type: 'number', defaultValue: 1, min: 0, max: 1, description: 'Volume' },
      { name: 'loop', type: 'boolean', defaultValue: false, description: 'Loop playback' },
    ],
  },

  // =========================================================================
  // STATE TRAITS
  // =========================================================================
  {
    name: 'state',
    category: 'state',
    properties: [{ name: 'initial', type: 'object', description: 'Initial state values' }],
  },
  {
    name: 'reactive',
    category: 'state',
    properties: [{ name: 'bindings', type: 'array', description: 'Data bindings' }],
  },
  {
    name: 'observable',
    category: 'state',
    properties: [{ name: 'properties', type: 'array', description: 'Observable property names' }],
  },
  {
    name: 'computed',
    category: 'state',
    properties: [
      { name: 'expression', type: 'string', description: 'Computed expression' },
      { name: 'dependencies', type: 'array', description: 'Dependency property names' },
    ],
  },

  // =========================================================================
  // ADVANCED TRAITS
  // =========================================================================
  {
    name: 'teleport',
    category: 'advanced',
    properties: [
      { name: 'target', type: 'string', description: 'Teleport target position/name' },
      {
        name: 'fade_duration',
        type: 'number',
        defaultValue: 0.3,
        min: 0,
        description: 'Fade transition duration',
      },
    ],
  },
  {
    name: 'ui_panel',
    category: 'advanced',
    properties: [
      {
        name: 'width',
        type: 'number',
        defaultValue: 1,
        min: 0,
        description: 'Panel width in meters',
      },
      {
        name: 'height',
        type: 'number',
        defaultValue: 0.75,
        min: 0,
        description: 'Panel height in meters',
      },
      { name: 'curved', type: 'boolean', defaultValue: false, description: 'Curved panel' },
    ],
  },
  {
    name: 'particle_system',
    category: 'advanced',
    properties: [
      { name: 'count', type: 'number', defaultValue: 100, min: 1, description: 'Particle count' },
      {
        name: 'lifetime',
        type: 'number',
        defaultValue: 2,
        min: 0,
        description: 'Particle lifetime in seconds',
      },
      { name: 'speed', type: 'number', defaultValue: 1, min: 0, description: 'Emission speed' },
      { name: 'color', type: 'string', defaultValue: '#ffffff', description: 'Particle color' },
      {
        name: 'shape',
        type: 'enum',
        enumValues: ['point', 'sphere', 'cone', 'box'],
        defaultValue: 'point',
        description: 'Emitter shape',
      },
    ],
  },
  {
    name: 'weather',
    category: 'advanced',
    properties: [
      {
        name: 'type',
        type: 'enum',
        enumValues: ['rain', 'snow', 'fog', 'wind', 'storm'],
        description: 'Weather type',
      },
      {
        name: 'intensity',
        type: 'number',
        defaultValue: 0.5,
        min: 0,
        max: 1,
        description: 'Weather intensity (0-1)',
      },
    ],
  },
  {
    name: 'day_night',
    category: 'advanced',
    properties: [
      {
        name: 'cycle_duration',
        type: 'number',
        defaultValue: 300,
        min: 1,
        description: 'Full cycle duration in seconds',
      },
      {
        name: 'start_time',
        type: 'number',
        defaultValue: 0.5,
        min: 0,
        max: 1,
        description: 'Start time (0=midnight, 0.5=noon)',
      },
    ],
  },
  {
    name: 'lod',
    category: 'advanced',
    properties: [
      { name: 'distances', type: 'array', description: 'LOD distance thresholds' },
      { name: 'meshes', type: 'array', description: 'Mesh paths for each LOD level' },
    ],
  },
  {
    name: 'hand_tracking',
    category: 'advanced',
    properties: [
      {
        name: 'gesture_recognition',
        type: 'boolean',
        defaultValue: true,
        description: 'Enable gesture recognition',
      },
      {
        name: 'mesh_visualization',
        type: 'boolean',
        defaultValue: false,
        description: 'Show hand mesh',
      },
    ],
  },
  {
    name: 'haptic',
    category: 'advanced',
    properties: [
      {
        name: 'intensity',
        type: 'number',
        defaultValue: 0.5,
        min: 0,
        max: 1,
        description: 'Haptic intensity (0-1)',
      },
      {
        name: 'duration',
        type: 'number',
        defaultValue: 100,
        min: 0,
        description: 'Duration in milliseconds',
      },
      {
        name: 'pattern',
        type: 'enum',
        enumValues: ['pulse', 'buzz', 'click', 'custom'],
        defaultValue: 'pulse',
        description: 'Haptic pattern',
      },
    ],
  },
  {
    name: 'portal',
    category: 'advanced',
    properties: [
      {
        name: 'destination',
        type: 'string',
        required: true,
        description: 'Target scene/composition',
      },
      {
        name: 'size',
        type: 'number',
        defaultValue: 2,
        min: 0,
        description: 'Portal size in meters',
      },
      {
        name: 'shape',
        type: 'enum',
        enumValues: ['circle', 'rectangle'],
        defaultValue: 'circle',
        description: 'Portal shape',
      },
    ],
  },
  {
    name: 'mirror',
    category: 'advanced',
    properties: [
      { name: 'size', type: 'number', defaultValue: 2, min: 0, description: 'Mirror plane size' },
      { name: 'tint', type: 'string', defaultValue: '#ffffff', description: 'Reflection tint' },
      {
        name: 'orientation',
        type: 'enum',
        enumValues: ['vertical', 'horizontal', 'face_camera'],
        defaultValue: 'vertical',
        description: 'Mirror orientation',
      },
    ],
  },
];

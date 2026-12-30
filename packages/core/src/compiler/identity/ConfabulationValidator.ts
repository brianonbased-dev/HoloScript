/**
 * HoloScript Confabulation Risk Layer
 *
 * Schema validation gate that runs AFTER AgentRBAC permission checks to
 * validate AI-generated trait properties against 1,800+ known trait schemas
 * in @holoscript/core before any compiler target emits output.
 *
 * Confabulation (AI hallucination in a code generation context) is detected
 * when an AI agent produces trait configurations that:
 * 1. Reference non-existent traits
 * 2. Use invalid property names for a known trait
 * 3. Assign values of the wrong type to known trait properties
 * 4. Use impossible value ranges (e.g., negative mass, opacity > 1)
 * 5. Combine mutually exclusive traits
 *
 * This layer acts as a schema firewall between the RBAC permission check
 * ("are you allowed?") and the compiler output emission ("is what you
 * generated structurally valid?").
 *
 * @version 1.0.0
 * @module @holoscript/core/compiler/identity/ConfabulationValidator
 */

import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import type { Extensible } from '../../types/utility-types';
// Schemas derived from the .holo trait tree (opt-in via config.includeDerivedSchemas).
// The generated module imports only `type { TraitSchema }` from here, so the cycle is
// type-only and erased at runtime. Regenerate: pnpm gen:trait-schemas.
import { DERIVED_TRAIT_SCHEMAS } from './derived-trait-schemas.generated';
import {
  BUILT_IN_TRAIT_SCHEMAS,
  outOfRange,
  type TraitPropertySchema,
  type TraitPropertyType,
  type TraitSchema,
} from './trait-schemas';

export type { TraitPropertySchema, TraitPropertyType, TraitSchema };

// =============================================================================
// TYPES
// =============================================================================

/**
 * Result of confabulation validation.
 */
export interface ConfabulationValidationResult {
  /** Whether the composition passed validation */
  valid: boolean;

  /** Confabulation risk score (0-100, higher = more likely confabulated) */
  riskScore: number;

  /** Validation errors (blocking) */
  errors: ConfabulationError[];

  /** Validation warnings (non-blocking) */
  warnings: ConfabulationWarning[];

  /** Number of traits validated */
  traitsChecked: number;

  /** Number of properties validated */
  propertiesChecked: number;

  /** Validation time in milliseconds */
  validationTimeMs: number;
}

/**
 * A confabulation error (blocks compiler output).
 */
export interface ConfabulationError {
  /** Error code for programmatic handling */
  code: ConfabulationErrorCode;

  /** Human-readable error message */
  message: string;

  /** Object name where the error occurred */
  objectName?: string;

  /** Trait name where the error occurred */
  traitName?: string;

  /** Property name where the error occurred */
  propertyName?: string;

  /** Suggestion for fixing the error */
  suggestion?: string;

  /** Risk contribution to the overall score */
  riskContribution: number;
}

/**
 * A confabulation warning (does not block compiler output).
 */
export interface ConfabulationWarning {
  /** Warning code */
  code: string;

  /** Human-readable warning message */
  message: string;

  /** Object/trait context */
  objectName?: string;
  traitName?: string;

  /** Risk contribution */
  riskContribution: number;
}

/**
 * Error codes for confabulation detection.
 */
export enum ConfabulationErrorCode {
  /** Trait does not exist in the schema registry */
  UNKNOWN_TRAIT = 'CONFAB_UNKNOWN_TRAIT',

  /** Property does not exist on the trait */
  UNKNOWN_PROPERTY = 'CONFAB_UNKNOWN_PROPERTY',

  /** Property value has wrong type */
  TYPE_MISMATCH = 'CONFAB_TYPE_MISMATCH',

  /** Property value is out of valid range */
  VALUE_OUT_OF_RANGE = 'CONFAB_VALUE_OUT_OF_RANGE',

  /** Enum value is not in allowed set */
  INVALID_ENUM_VALUE = 'CONFAB_INVALID_ENUM_VALUE',

  /** Two mutually exclusive traits applied to same object */
  CONFLICTING_TRAITS = 'CONFAB_CONFLICTING_TRAITS',

  /** Required prerequisite trait is missing */
  MISSING_REQUIRED_TRAIT = 'CONFAB_MISSING_REQUIRED_TRAIT',

  /** Required property is missing */
  MISSING_REQUIRED_PROPERTY = 'CONFAB_MISSING_REQUIRED_PROPERTY',
}

/**
 * Configuration for the ConfabulationValidator.
 */
export interface ConfabulationValidatorConfig {
  /** Risk score threshold above which validation fails (default: 50) */
  riskThreshold?: number;

  /** Whether to validate unknown properties as errors or warnings (default: 'warning') */
  unknownPropertySeverity?: 'error' | 'warning';

  /** Whether to validate trait prerequisites (default: true) */
  validatePrerequisites?: boolean;

  /** Whether to validate trait conflicts (default: true) */
  validateConflicts?: boolean;

  /** Whether to validate value ranges (default: true) */
  validateRanges?: boolean;

  /** Additional custom trait schemas to merge with built-in ones */
  customSchemas?: TraitSchema[];

  /** Strict mode: treat warnings as errors (default: false) */
  strict?: boolean;

  /**
   * Register the schemas derived from the `.holo` trait tree
   * (`DERIVED_TRAIT_SCHEMAS`, ~1000 traits) in addition to the hand-written
   * built-ins. Off by default so existing callers keep the 63-schema behavior;
   * the shared prop-schema fold point opts in to enforce enum/type across every
   * trait authors actually declared. Hand-written built-ins win on name conflict
   * (they carry richer range/default info the `.holo` grammar does not declare).
   * Default: false.
   */
  includeDerivedSchemas?: boolean;
}

// =============================================================================
// CONFABULATION VALIDATOR CLASS
// =============================================================================

/**
 * ConfabulationValidator — Schema validation gate for AI-generated compositions.
 *
 * Sits between AgentRBAC permission check and compiler output emission.
 * Validates that AI-generated trait properties conform to known schemas,
 * preventing confabulated (hallucinated) properties from reaching compiler
 * targets.
 *
 * @example
 * ```typescript
 * const validator = new ConfabulationValidator({ riskThreshold: 40 });
 *
 * // Validate a composition before compilation
 * const result = validator.validateComposition(composition);
 * if (!result.valid) {
 *   throw new ConfabulationDetectedError(result);
 * }
 *
 * // Or validate individual trait properties
 * const traitResult = validator.validateTraitProperties('grabbable', {
 *   snap_to_hand: true,
 *   ai_powered: true,      // <-- confabulated property
 *   haptic_on_grab: 2.5,   // <-- out of range (0-1)
 * });
 * ```
 */
export class ConfabulationValidator {
  private config: Required<ConfabulationValidatorConfig>;
  private schemaRegistry: Map<string, TraitSchema>;

  constructor(config: ConfabulationValidatorConfig = {}) {
    this.config = {
      riskThreshold: config.riskThreshold ?? 50,
      unknownPropertySeverity: config.unknownPropertySeverity ?? 'warning',
      validatePrerequisites: config.validatePrerequisites ?? true,
      validateConflicts: config.validateConflicts ?? true,
      validateRanges: config.validateRanges ?? true,
      customSchemas: config.customSchemas ?? [],
      strict: config.strict ?? false,
      includeDerivedSchemas: config.includeDerivedSchemas ?? false,
    };

    // Build the schema registry. Precedence (later wins): derived-from-.holo <
    // hand-written built-ins < caller custom schemas. Derived schemas (opt-in)
    // close the ~770-trait coverage gap; built-ins keep priority because they
    // carry range/default info the .holo grammar does not declare.
    this.schemaRegistry = new Map();
    if (this.config.includeDerivedSchemas) {
      for (const schema of DERIVED_TRAIT_SCHEMAS) {
        this.schemaRegistry.set(schema.name, schema);
      }
    }
    for (const schema of BUILT_IN_TRAIT_SCHEMAS) {
      this.schemaRegistry.set(schema.name, schema);
    }
    for (const schema of this.config.customSchemas) {
      this.schemaRegistry.set(schema.name, schema);
    }
  }

  // =========================================================================
  // PUBLIC API
  // =========================================================================

  /**
   * Validate an entire HoloComposition against trait schemas.
   *
   * Iterates over all objects in the composition, extracts their traits
   * and properties, and validates against the schema registry.
   */
  validateComposition(composition: HoloComposition): ConfabulationValidationResult {
    const startTime = Date.now();
    const errors: ConfabulationError[] = [];
    const warnings: ConfabulationWarning[] = [];
    let traitsChecked = 0;
    let propertiesChecked = 0;

    // Validate each object's traits
    for (const obj of composition.objects || []) {
      const objResult = this.validateObject(obj);
      errors.push(...objResult.errors);
      warnings.push(...objResult.warnings);
      traitsChecked += objResult.traitsChecked;
      propertiesChecked += objResult.propertiesChecked;
    }

    // Validate user-defined trait definitions
    if (composition.traitDefinitions) {
      for (const traitDef of composition.traitDefinitions) {
        if (traitDef.base) {
          // Validate base trait exists
          const baseSchema = this.schemaRegistry.get(traitDef.base);
          if (!baseSchema) {
            warnings.push({
              code: 'CONFAB_UNKNOWN_BASE_TRAIT',
              message: `Trait "${traitDef.name}" extends unknown base trait "${traitDef.base}"`,
              traitName: traitDef.name,
              riskContribution: 10,
            });
          }
        }
      }
    }

    // Calculate risk score
    const riskScore = this.calculateRiskScore(errors, warnings);
    const valid = this.config.strict
      ? errors.length === 0 && warnings.length === 0 && riskScore <= this.config.riskThreshold
      : errors.length === 0 && riskScore <= this.config.riskThreshold;

    return {
      valid,
      riskScore,
      errors,
      warnings,
      traitsChecked,
      propertiesChecked,
      validationTimeMs: Date.now() - startTime,
    };
  }

  /**
   * Validate a single trait's properties against its schema.
   *
   * @param traitName - Trait name (without @ prefix)
   * @param properties - Property key-value pairs to validate
   * @param objectName - Optional object context for error messages
   */
  validateTraitProperties(
    traitName: string,
    properties: Record<string, unknown>,
    objectName?: string
  ): { errors: ConfabulationError[]; warnings: ConfabulationWarning[] } {
    const errors: ConfabulationError[] = [];
    const warnings: ConfabulationWarning[] = [];

    // Normalize trait name (remove @ prefix if present)
    const normalizedName = traitName.startsWith('@') ? traitName.slice(1) : traitName;

    const schema = this.schemaRegistry.get(normalizedName);
    if (!schema) {
      // Unknown trait is a confabulation risk but NOT always an error
      // because the system has 1800+ traits and we only have schemas for the core ones
      warnings.push({
        code: ConfabulationErrorCode.UNKNOWN_TRAIT,
        message: `Trait "@${normalizedName}" not found in schema registry (${this.schemaRegistry.size} schemas loaded)`,
        objectName,
        traitName: normalizedName,
        riskContribution: 5,
      });
      return { errors, warnings };
    }

    // Validate each property
    for (const [key, value] of Object.entries(properties)) {
      const propSchema = schema.properties.find((p) => p.name === key);

      if (!propSchema) {
        // Unknown property on a known trait
        const entry: ConfabulationError | ConfabulationWarning = {
          code: ConfabulationErrorCode.UNKNOWN_PROPERTY,
          message: `Unknown property "${key}" on trait "@${normalizedName}". Known properties: ${schema.properties.map((p) => p.name).join(', ')}`,
          objectName,
          traitName: normalizedName,
          propertyName: key,
          riskContribution: 15,
        };

        if (this.config.unknownPropertySeverity === 'error') {
          errors.push({ ...entry, suggestion: `Remove "${key}" or check spelling` });
        } else {
          warnings.push(entry);
        }
        continue;
      }

      // Type validation
      const typeError = this.validatePropertyType(propSchema, value, normalizedName, objectName);
      if (typeError) {
        errors.push(typeError);
        continue;
      }

      // Range validation
      if (this.config.validateRanges) {
        const rangeError = this.validatePropertyRange(
          propSchema,
          value,
          normalizedName,
          objectName
        );
        if (rangeError) {
          errors.push(rangeError);
        }
      }

      // Enum validation
      if (propSchema.type === 'enum' && propSchema.enumValues) {
        if (typeof value === 'string' && !propSchema.enumValues.includes(value)) {
          errors.push({
            code: ConfabulationErrorCode.INVALID_ENUM_VALUE,
            message: `Invalid value "${value}" for property "${key}" on trait "@${normalizedName}". Allowed values: ${propSchema.enumValues.join(', ')}`,
            objectName,
            traitName: normalizedName,
            propertyName: key,
            suggestion: `Use one of: ${propSchema.enumValues.join(', ')}`,
            riskContribution: 20,
          });
        }
      }
    }

    // Check required properties
    for (const propSchema of schema.properties) {
      if (propSchema.required && !(propSchema.name in properties)) {
        errors.push({
          code: ConfabulationErrorCode.MISSING_REQUIRED_PROPERTY,
          message: `Missing required property "${propSchema.name}" on trait "@${normalizedName}"`,
          objectName,
          traitName: normalizedName,
          propertyName: propSchema.name,
          suggestion: `Add property "${propSchema.name}" (${propSchema.type})`,
          riskContribution: 20,
        });
      }
    }

    return { errors, warnings };
  }

  /**
   * Check if a trait name is in the schema registry.
   */
  isKnownTrait(traitName: string): boolean {
    const normalized = traitName.startsWith('@') ? traitName.slice(1) : traitName;
    return this.schemaRegistry.has(normalized);
  }

  /**
   * Get the schema for a trait.
   */
  getTraitSchema(traitName: string): TraitSchema | undefined {
    const normalized = traitName.startsWith('@') ? traitName.slice(1) : traitName;
    return this.schemaRegistry.get(normalized);
  }

  /**
   * Get all registered trait names.
   */
  getRegisteredTraits(): string[] {
    return Array.from(this.schemaRegistry.keys());
  }

  /**
   * Get the number of registered schemas.
   */
  get schemaCount(): number {
    return this.schemaRegistry.size;
  }

  /**
   * Register additional trait schemas at runtime.
   */
  registerSchema(schema: TraitSchema): void {
    this.schemaRegistry.set(schema.name, schema);
  }

  /**
   * Register multiple trait schemas at runtime.
   */
  registerSchemas(schemas: TraitSchema[]): void {
    for (const schema of schemas) {
      this.schemaRegistry.set(schema.name, schema);
    }
  }

  // =========================================================================
  // PRIVATE METHODS
  // =========================================================================

  /**
   * Validate a single object's traits.
   */
  private validateObject(obj: import('../../parser/HoloCompositionTypes').HoloObjectDecl): {
    errors: ConfabulationError[];
    warnings: ConfabulationWarning[];
    traitsChecked: number;
    propertiesChecked: number;
  } {
    const errors: ConfabulationError[] = [];
    const warnings: ConfabulationWarning[] = [];
    let traitsChecked = 0;
    let propertiesChecked = 0;
    const objectTraitNames: string[] = [];

    // Authority override bypass
    // Note: Can't easily use dynamic import if we need it synchronously,
    // but validateComposition/validateObject is sync.
    // Let's rely on checking the string value of authority to avoid sync/async issues,
    // or import it at the top level and use it.
    // Wait, obj.provenance can be checked directly here.
    const authority = (obj.provenance?.context as Extensible<Record<string, unknown>> | undefined)
      ?.authority as string | undefined;
    if (authority === 'system' || authority === 'verified') {
      return { errors, warnings, traitsChecked: 0, propertiesChecked: 0 };
    }

    // Extract traits from object
    if (obj.traits) {
      for (const trait of obj.traits) {
        traitsChecked++;
        const traitName = trait.name.startsWith('@') ? trait.name.slice(1) : trait.name;
        objectTraitNames.push(traitName);

        // Build property map from trait arguments
        const properties: Record<string, unknown> = {};
        const traitExt = trait as Extensible<typeof trait>;
        if (traitExt.args) {
          for (const arg of traitExt.args as Array<{ key: string; value: unknown }>) {
            properties[arg.key] = arg.value;
            propertiesChecked++;
          }
        } else if (trait.config) {
          for (const [key, value] of Object.entries(trait.config)) {
            properties[key] = value;
            propertiesChecked++;
          }
        }

        // Validate trait properties against schema
        const result = this.validateTraitProperties(traitName, properties, obj.name);
        errors.push(...result.errors);
        warnings.push(...result.warnings);
      }
    }

    // Validate trait prerequisites
    if (this.config.validatePrerequisites) {
      for (const traitName of objectTraitNames) {
        const schema = this.schemaRegistry.get(traitName);
        if (schema?.requires) {
          for (const req of schema.requires) {
            if (!objectTraitNames.includes(req)) {
              errors.push({
                code: ConfabulationErrorCode.MISSING_REQUIRED_TRAIT,
                message: `Trait "@${traitName}" requires "@${req}" but it is not present on object "${obj.name}"`,
                objectName: obj.name,
                traitName,
                suggestion: `Add @${req} to object "${obj.name}"`,
                riskContribution: 15,
              });
            }
          }
        }
      }
    }

    // Validate trait conflicts
    if (this.config.validateConflicts) {
      for (const traitName of objectTraitNames) {
        const schema = this.schemaRegistry.get(traitName);
        if (schema?.conflictsWith) {
          for (const conflict of schema.conflictsWith) {
            if (objectTraitNames.includes(conflict)) {
              errors.push({
                code: ConfabulationErrorCode.CONFLICTING_TRAITS,
                message: `Traits "@${traitName}" and "@${conflict}" are mutually exclusive on object "${obj.name}"`,
                objectName: obj.name,
                traitName,
                suggestion: `Remove either @${traitName} or @${conflict}`,
                riskContribution: 25,
              });
            }
          }
        }
      }
    }

    // Validate child objects recursively
    if (obj.children) {
      for (const child of obj.children) {
        const childResult = this.validateObject(child);
        errors.push(...childResult.errors);
        warnings.push(...childResult.warnings);
        traitsChecked += childResult.traitsChecked;
        propertiesChecked += childResult.propertiesChecked;
      }
    }

    return { errors, warnings, traitsChecked, propertiesChecked };
  }

  /**
   * Validate that a property value matches its expected type.
   */
  private validatePropertyType(
    propSchema: TraitPropertySchema,
    value: unknown,
    traitName: string,
    objectName?: string
  ): ConfabulationError | null {
    if (value === null || value === undefined) return null;
    if (propSchema.type === 'any') return null;

    const actualType = typeof value;

    switch (propSchema.type) {
      case 'string':
      case 'color':
        if (actualType !== 'string') {
          return {
            code: ConfabulationErrorCode.TYPE_MISMATCH,
            message: `Property "${propSchema.name}" on "@${traitName}" expects ${propSchema.type} but got ${actualType}`,
            objectName,
            traitName,
            propertyName: propSchema.name,
            suggestion: `Convert value to a string`,
            riskContribution: 20,
          };
        }
        break;

      case 'number':
        if (actualType !== 'number') {
          return {
            code: ConfabulationErrorCode.TYPE_MISMATCH,
            message: `Property "${propSchema.name}" on "@${traitName}" expects number but got ${actualType}`,
            objectName,
            traitName,
            propertyName: propSchema.name,
            suggestion: `Use a numeric value`,
            riskContribution: 20,
          };
        }
        break;

      case 'boolean':
        if (actualType !== 'boolean') {
          return {
            code: ConfabulationErrorCode.TYPE_MISMATCH,
            message: `Property "${propSchema.name}" on "@${traitName}" expects boolean but got ${actualType}`,
            objectName,
            traitName,
            propertyName: propSchema.name,
            suggestion: `Use true or false`,
            riskContribution: 20,
          };
        }
        break;

      case 'array':
      case 'vector3':
        if (!Array.isArray(value)) {
          return {
            code: ConfabulationErrorCode.TYPE_MISMATCH,
            message: `Property "${propSchema.name}" on "@${traitName}" expects ${propSchema.type} but got ${actualType}`,
            objectName,
            traitName,
            propertyName: propSchema.name,
            suggestion: `Use an array value, e.g., [0, 0, 0]`,
            riskContribution: 20,
          };
        }
        break;

      case 'object':
        if (actualType !== 'object' || Array.isArray(value)) {
          return {
            code: ConfabulationErrorCode.TYPE_MISMATCH,
            message: `Property "${propSchema.name}" on "@${traitName}" expects object but got ${Array.isArray(value) ? 'array' : actualType}`,
            objectName,
            traitName,
            propertyName: propSchema.name,
            suggestion: `Use an object value, e.g., { key: value }`,
            riskContribution: 20,
          };
        }
        break;

      case 'enum':
        // Enum type validation is handled separately
        if (actualType !== 'string') {
          return {
            code: ConfabulationErrorCode.TYPE_MISMATCH,
            message: `Property "${propSchema.name}" on "@${traitName}" expects enum (string) but got ${actualType}`,
            objectName,
            traitName,
            propertyName: propSchema.name,
            suggestion: propSchema.enumValues
              ? `Use one of: ${propSchema.enumValues.join(', ')}`
              : `Use a string value`,
            riskContribution: 20,
          };
        }
        break;
    }

    return null;
  }

  /**
   * Validate that a numeric property value is within its allowed range.
   */
  private validatePropertyRange(
    propSchema: TraitPropertySchema,
    value: unknown,
    traitName: string,
    objectName?: string
  ): ConfabulationError | null {
    const problem = outOfRange(propSchema, value, traitName);
    return (
      problem && {
        code: ConfabulationErrorCode.VALUE_OUT_OF_RANGE,
        ...problem,
        objectName,
        traitName,
        propertyName: propSchema.name,
        riskContribution: 15,
      }
    );
  }

  /**
   * Calculate the overall confabulation risk score.
   */
  private calculateRiskScore(
    errors: ConfabulationError[],
    warnings: ConfabulationWarning[]
  ): number {
    let score = 0;

    for (const error of errors) {
      score += error.riskContribution;
    }
    for (const warning of warnings) {
      score += warning.riskContribution;
    }

    // Normalize to 0-100 range
    return Math.min(100, score);
  }
}

// =============================================================================
// ERROR CLASS
// =============================================================================

/**
 * Error thrown when confabulation is detected in a compiler pipeline.
 *
 * This error is thrown by the RBAC confabulation gate to prevent
 * hallucinated trait properties from reaching compiler output.
 */
export class ConfabulationDetectedError extends Error {
  constructor(
    public readonly result: ConfabulationValidationResult,
    public readonly compilerName?: string
  ) {
    const errorSummary = result.errors.map((e) => `  - ${e.message}`).join('\n');
    super(
      `[${compilerName ?? 'ConfabulationValidator'}] Confabulation detected (risk score: ${result.riskScore}/100):\n` +
        `${result.errors.length} error(s), ${result.warnings.length} warning(s)\n` +
        errorSummary
    );
    this.name = 'ConfabulationDetectedError';
  }
}

// =============================================================================
// SINGLETON
// =============================================================================

let globalConfabulationValidator: ConfabulationValidator | null = null;

/**
 * Get or create the global ConfabulationValidator instance.
 */
export function getConfabulationValidator(
  config?: ConfabulationValidatorConfig
): ConfabulationValidator {
  if (!globalConfabulationValidator) {
    globalConfabulationValidator = new ConfabulationValidator(config);
  }
  return globalConfabulationValidator;
}

/**
 * Reset the global ConfabulationValidator (for testing).
 */
export function resetConfabulationValidator(): void {
  globalConfabulationValidator = null;
}

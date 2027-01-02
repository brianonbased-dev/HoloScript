//! HoloScript WASM Compiler — `.hs` subset parser
//!
//! High-performance parser for the **structural `.hs` dialect** of HoloScript,
//! compiled to WebAssembly.  This is a *subset* parser — it covers the
//! object-graph surface but not the full HoloScript grammar:
//!
//! **Supported**: `composition`, `world`, `orb`, `entity`, `object`, `template`,
//! `group`, `environment`, `logic`, `npc`, `quest`, `ability`, `dialogue`,
//! `state_machine`, `achievement`, `talent_tree`, `import`, `export`, `function`,
//! `move`, `action`, `on_*` event blocks, and the standard expression grammar
//! (binary ops, lambda expressions, call expressions, member access, arrays, object literals).
//!
//! **Not supported** (use `HoloScriptPlusParser` / `HoloCompositionParser` in TS):
//! - `.hsplus` constructs: `brain` declarations, cognitive actions (`@llm_call`,
//!   `@recall`, `@rag_query`, `@plan`, `@reflect`), pipelines, `hs_connect`,
//!   `hs_execute`, `@safe_daemon`, `@goal`, `@escalation`, `@provider_policy`,
//!   React blocks.
//! - `HoloCompositionParser` constructs: spatial groups, lights, audio, camera,
//!   timelines, themes, scenes, spawn groups, waypoints, constraints, terrain,
//!   loot tables, world chunks, game triggers, movement paths, reaction triggers,
//!   world layers, dungeon instances, world shards, domain blocks, norm / metanorm
//!   / contract / topic / channel blocks, connection statements, shape declarations,
//!   platform constraints.
//! - `HoloScriptCodeParser` features: TypeScript companion code, expression
//!   interpolation, incremental parsing.
//!
//! On the canonical fixtures (research/2026-04-19_todo-r2-wasm-bench-results.md),
//! the WASM parser is currently SLOWER than the JS parser due to
//! JS↔linear-memory string marshalling overhead. Native Rust (no
//! WASM boundary) is ~1.3-1.4x faster than JS. Use WASM only when
//! the V8 JIT is not available (mobile WebViews, edge workers, sandboxed
//! runtimes). The `WasmParserBridge` falls back to `HoloScriptPlusParser`
//! (full-grammar TS parser) automatically when WASM is unavailable.

pub mod ast;
pub mod eval;
pub mod hs_project;
mod kotlin_emit;
mod lexer;
pub mod modules;
mod parser;
mod semantic_types;
mod token;
pub mod types;
mod uaal_emit;

use wasm_bindgen::prelude::*;

/// Stable parser diagnostic shared by non-WASM compiler backends.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParseDiagnostic {
    pub message: String,
    pub line: usize,
    pub column: usize,
}

/// Parse HoloScript into the canonical Rust AST without crossing a JSON or WASM boundary.
///
/// Target backends use this entry point so native, WASM, and future machine targets share
/// one lexer and parser rather than creating target-specific grammar islands.
pub fn parse_ast(source: &str) -> Result<ast::Ast, Vec<ParseDiagnostic>> {
    parser::Parser::new(source).parse().map_err(|errors| {
        errors
            .into_iter()
            .map(|error| ParseDiagnostic {
                message: error.message,
                line: error.line,
                column: error.column,
            })
            .collect()
    })
}

/// Native-only re-export of the parser entry point for the
/// `parser_bench` binary. NOT exported to WASM — `__bench_parse`
/// stays out of the JS surface so it can't be called from the browser.
///
/// Returns `Ok(())` on success, `Err(usize)` with the error count on
/// failure. We discard the AST and the error details so the benchmark
/// measures pure parser throughput, not serialization.
#[cfg(not(target_arch = "wasm32"))]
#[doc(hidden)]
pub fn __bench_parse(source: &str) -> Result<(), usize> {
    match parser::Parser::new(source).parse() {
        Ok(_ast) => Ok(()),
        Err(errs) => Err(errs.len()),
    }
}

// Initialize panic hook for better error messages in browser console
#[wasm_bindgen(start)]
pub fn init() {
    #[cfg(feature = "console_error_panic_hook")]
    console_error_panic_hook::set_once();
}

/// Parse HoloScript source code and return AST as JSON.
///
/// # Arguments
/// * `source` - The HoloScript source code to parse
///
/// # Returns
/// A JSON string containing the AST or an error object
#[wasm_bindgen]
pub fn parse(source: &str) -> String {
    match parser::Parser::new(source).parse() {
        Ok(ast) => serde_json::to_string(&ast)
            .unwrap_or_else(|e| format!(r#"{{"error": "Serialization error: {}"}}"#, e)),
        Err(errors) => {
            let error_json: Vec<_> = errors
                .iter()
                .map(|e| {
                    serde_json::json!({
                        "message": e.message,
                        "line": e.line,
                        "column": e.column,
                    })
                })
                .collect();
            serde_json::to_string(&serde_json::json!({
                "errors": error_json
            }))
            .unwrap_or_else(|_| r#"{"error": "Unknown error"}"#.to_string())
        }
    }
}

/// Parse HoloScript and return a pretty-printed JSON AST.
#[wasm_bindgen]
pub fn parse_pretty(source: &str) -> String {
    match parser::Parser::new(source).parse() {
        Ok(ast) => serde_json::to_string_pretty(&ast)
            .unwrap_or_else(|e| format!(r#"{{"error": "Serialization error: {}"}}"#, e)),
        Err(errors) => {
            let error_json: Vec<_> = errors
                .iter()
                .map(|e| {
                    serde_json::json!({
                        "message": e.message,
                        "line": e.line,
                        "column": e.column,
                    })
                })
                .collect();
            serde_json::to_string_pretty(&serde_json::json!({
                "errors": error_json
            }))
            .unwrap_or_else(|_| r#"{"error": "Unknown error"}"#.to_string())
        }
    }
}

/// Validate HoloScript source code without returning the full AST.
///
/// # Returns
/// `true` if the source is valid, `false` otherwise
#[wasm_bindgen]
pub fn validate(source: &str) -> bool {
    parser::Parser::new(source)
        .parse()
        .is_ok_and(|ast| kotlin_emit::check_semantics(&ast).is_ok())
}

/// Get detailed validation results as JSON.
#[wasm_bindgen]
pub fn validate_detailed(source: &str) -> String {
    match parser::Parser::new(source).parse() {
        Ok(ast) => match kotlin_emit::check_semantics(&ast) {
            Ok(()) => r#"{"valid": true, "errors": []}"#.to_string(),
            Err(error) => serde_json::to_string(&serde_json::json!({
                "valid": false,
                "errors": [{
                    "message": error.message,
                    "line": error.line,
                    "column": error.column,
                }]
            }))
            .unwrap_or_else(|_| r#"{"valid": false, "errors": []}"#.to_string()),
        },
        Err(errors) => {
            let error_json: Vec<_> = errors
                .iter()
                .map(|e| {
                    serde_json::json!({
                        "message": e.message,
                        "line": e.line,
                        "column": e.column,
                    })
                })
                .collect();
            serde_json::to_string(&serde_json::json!({
                "valid": false,
                "errors": error_json
            }))
            .unwrap_or_else(|_| r#"{"valid": false, "errors": []}"#.to_string())
        }
    }
}

/// Get the version of the WASM compiler.
#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Compile the top-level `function`s in a `.hs` source string to Kotlin.
///
/// This is the first target-language backend in the crate: it parses `source` with the
/// canonical `.hs` grammar (the only parser that produces a real logic AST — the TS
/// parser keeps function bodies as raw strings) and emits Kotlin function declarations
/// for the `compile_to_quest` target.
///
/// # Arguments
/// * `source` - `.hs` source containing one or more top-level `function` declarations.
/// * `indent` - leading indentation applied to each emitted function (e.g. `"  "` when
///   the functions are nested inside a Kotlin `object`).
///
/// # Returns
/// The emitted Kotlin on success, or a JSON error object `{"error": "..."}` on a parse
/// or emit failure — same convention as [`parse`], so the TS bridge can branch on it.
#[wasm_bindgen]
pub fn compile_to_kotlin(source: &str, indent: &str) -> String {
    match kotlin_emit::compile_source_to_kotlin(source, indent) {
        Ok(kotlin) => kotlin,
        Err(e) => serde_json::to_string(&serde_json::json!({ "error": e.message }))
            .unwrap_or_else(|_| r#"{"error": "Unknown emit error"}"#.to_string()),
    }
}

/// Native-only re-export of the Kotlin emitter for tests and the `parser_bench`-style
/// tooling. NOT exported to WASM.
#[cfg(not(target_arch = "wasm32"))]
#[doc(hidden)]
pub fn __compile_to_kotlin(source: &str, indent: &str) -> Result<String, String> {
    kotlin_emit::compile_source_to_kotlin(source, indent).map_err(|e| e.message)
}

/// Evaluate one `@on_<handler>` trait-handler body deterministically — the
/// WebAssembly execution leg of the std ABI conformance suite.
///
/// Executes the BODY of the `@on_*` handler named `handler_name` inside the
/// top-level `@trait <trait_name> { … }` definition in `source`, binding the
/// handler parameters BY NAME from `args_json` (a JSON object). The admitted
/// semantics are the deterministic subset mirrored from the engine runtime
/// (`holoscript-engine-hsplus-deterministic-action-subset-v1`): f64 IEEE-754
/// arithmetic, source-ordered evaluation, no function calls, fail closed on
/// division by zero, non-finite results, negative zero, unknown identifiers,
/// and any node outside the subset. See `eval.rs` for the full contract.
///
/// # Returns
/// Always a JSON string: `{"ok":true,"value":<json>}` on success, or
/// `{"ok":false,"error":{"code":"…","message":"…"}}` on any failure — same
/// always-JSON boundary convention as [`parse`] and [`validate_detailed`].
#[wasm_bindgen]
pub fn evaluate_trait_handler(
    source: &str,
    trait_name: &str,
    handler_name: &str,
    args_json: &str,
) -> String {
    eval::evaluate_trait_handler_json(source, trait_name, handler_name, args_json)
}

/// Evaluate one `@on_<handler>` trait-handler body in the v2 deterministic
/// subset (`holoscript-engine-hsplus-deterministic-action-subset-v2-numeric-builtins`).
///
/// Identical contract to [`evaluate_trait_handler`] with exactly ONE extension:
/// calls whose callee is a BARE identifier in the whitelisted numeric builtin
/// table `{sqrt, sin, cos, acos, min, max, abs, floor}` (exact arity, every
/// argument a number) are computed in f64 via Rust std and pass through the
/// same checked-number gate — non-finite and negative-zero results fail closed,
/// so `sqrt(-1)` / `acos(2)` are structured errors. Member calls
/// (`math.sqrt(x)`) and callees outside the table remain `unsupported-call`.
/// Everything outside `CallExpression` behaves byte-for-byte as in v1.
#[wasm_bindgen]
pub fn evaluate_trait_handler_v2(
    source: &str,
    trait_name: &str,
    handler_name: &str,
    args_json: &str,
) -> String {
    eval::evaluate_trait_handler_v2_json(source, trait_name, handler_name, args_json)
}

/// Evaluate one `@on_<handler>` trait-handler body under the v3 deterministic
/// subset id (`holoscript-engine-hsplus-deterministic-action-subset-v3-local-bindings`).
///
/// v3 is an HONEST ALIAS of [`evaluate_trait_handler_v2`]: identical internals
/// and evaluation mode (numeric builtin table ON). This lane's statement
/// walker has admitted the v3 grammar's bounded local bindings — bare
/// `name = expr` assignment, reassignment including inside if/else branches,
/// use-before-assign fail-closed as `unknown-identifier` — since v1, so the
/// v2 build already implements the v3 grammar. The engine lane is only now
/// gaining local bindings under the shared v3 id; this export exists so
/// receipts on both lanes pin ONE shared subset id
/// (`eval::DETERMINISTIC_SUBSET_V3`) through an honestly-named export.
#[wasm_bindgen]
pub fn evaluate_trait_handler_v3(
    source: &str,
    trait_name: &str,
    handler_name: &str,
    args_json: &str,
) -> String {
    eval::evaluate_trait_handler_v3_json(source, trait_name, handler_name, args_json)
}

/// Evaluate one `@on_<handler>` trait-handler body under the v4 deterministic
/// subset (`holoscript-engine-hsplus-deterministic-action-subset-v4-host-bindings`).
///
/// v4 admits the v3 grammar PLUS host-binding calls: a `CallExpression` whose
/// callee is a NON-COMPUTED member expression `ns.fn`, where `ns` is a bare
/// identifier naming a namespace OWN-present on `host_bindings` (the
/// `{ math, list_lib, map_lib, set_lib }` object produced by
/// createStdHostBindings() in
/// `packages/std/conformance/host-abi/std-host-binding.mjs`) and `fn` a
/// function on it. Every evaluated argument marshals guest→host as canonical
/// strict JSON (`JSON.parse` of the serde serialization), the host is invoked
/// via `Reflect.get` + `Function.apply`, and the result marshals back through
/// `JSON.stringify` before re-entering the evaluator's rails (finite numbers,
/// no negative zero, safe keys, strict JSON only). A host-side throw becomes
/// `{"ok":false,"error":{"code":"host-binding-error",…}}` carrying the thrown
/// message text; unknown namespaces/functions are `unknown-host-binding`; an
/// undefined or non-JSON-serializable host result is `invalid-host-result` —
/// structured errors, never panics. Bare-identifier calls stay builtins-only,
/// namespaces are never values, and bound parameters/locals take precedence
/// over namespaces in callee-root position. The v1/v2/v3 exports are untouched.
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
pub fn evaluate_trait_handler_v4(
    source: &str,
    trait_name: &str,
    handler_name: &str,
    args_json: &str,
    host_bindings: JsValue,
) -> String {
    eval::evaluate_trait_handler_v4_js(source, trait_name, handler_name, args_json, &host_bindings)
}

/// Evaluate one `@on_<handler>` trait-handler body under the v5 deterministic
/// subset (`holoscript-engine-hsplus-deterministic-action-subset-v5-packaged-factories`).
///
/// v5 admits the v4 grammar PLUS everything the REAL packaged `@holoscript/std`
/// sources (`packages/std/src/math.hsplus`, `collections.hsplus`) need to
/// execute as authored:
///
/// - **Factory calls**: bare-identifier zero-argument calls
///   `get_std_math_lib()` / `get_std_collections_lib()` evaluate to an opaque
///   namespace handle — the injected `math` namespace, respectively the UNION
///   of the injected `list_lib` + `map_lib` + `set_lib` namespaces (one handle
///   exposing all their functions; a function-name collision across the three
///   is a structured `namespace-collision` error at handle construction).
/// - **Handle locals**: a member-callee whose root identifier resolves to a
///   handle-valued local dispatches the named function on that handle, with
///   the same canonical-JSON marshalling and error mapping as v4; v4 ambient
///   namespaces still work when the root is unbound (params → locals →
///   namespaces precedence).
/// - **Handles never escape**: returning a handle, embedding one in an
///   object/array, comparing one, or passing one as a host-call argument is a
///   structured `namespace-handle-escape` error; handles never serialize.
/// - **@on_spawn factory pre-pass**: if the trait has an `@on_spawn` whose
///   body contains statements of the exact shape `<alias> = <factory>()`, the
///   aliases are pre-bound as handle locals before the invoked handler runs.
///   on_spawn side effects are not executed; only factory-alias bindings are
///   statically lifted — `emit(...)` and every other on_spawn statement are
///   ignored by the pre-pass.
///
/// The v1–v4 exports are untouched; everything outside the factory constructs
/// behaves byte-for-byte as v4.
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
pub fn evaluate_trait_handler_v5(
    source: &str,
    trait_name: &str,
    handler_name: &str,
    args_json: &str,
    host_bindings: JsValue,
) -> String {
    eval::evaluate_trait_handler_v5_js(source, trait_name, handler_name, args_json, &host_bindings)
}

/// Evaluate one `@on_<handler>` trait-handler body under the v6 deterministic
/// subset (`holoscript-engine-hsplus-deterministic-action-subset-v6-null-coalescing`).
///
/// v6 is cumulative over v5 and admits exactly one new expression operator:
/// `left ?? right`. The left operand is evaluated once; if it is `null`, the
/// right operand is evaluated and returned. Every other strict-JSON value —
/// including `false`, `0`, and `""` — is returned without evaluating the
/// right operand. The v1–v5 exports remain behaviorally pinned.
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
pub fn evaluate_trait_handler_v6(
    source: &str,
    trait_name: &str,
    handler_name: &str,
    args_json: &str,
    host_bindings: JsValue,
) -> String {
    eval::evaluate_trait_handler_v6_js(source, trait_name, handler_name, args_json, &host_bindings)
}

/// Evaluate one packaged trait's `@on_spawn` body into an inert lifecycle
/// effect-intent envelope.
///
/// The v8 lifecycle boundary validates and records source-ordered packaged
/// factory bindings plus `emit(event, payload)` operations. It never invokes a
/// host function, dispatches an event, starts a timer, performs I/O, or mutates
/// runtime state. The injected host bindings are inspected only to validate
/// namespace custody and collision-free packaged factory handles.
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
pub fn evaluate_trait_spawn_v1(source: &str, trait_name: &str, host_bindings: JsValue) -> String {
    eval::evaluate_trait_spawn_v1_js(source, trait_name, &host_bindings)
}

/// Compile top-level `.hs` functions to a UAAL bytecode packet.
///
/// This mirrors [`compile_to_kotlin`]'s JSON boundary but targets the stack-based
/// UAAL VM: success returns `{"version":1,"instructions":[...]}`, failure returns
/// `{"error":"..."}`.
#[wasm_bindgen]
pub fn compile_to_uaal(source: &str) -> String {
    match uaal_emit::compile_source_to_uaal(source) {
        Ok(bytecode) => serde_json::to_string(&bytecode)
            .unwrap_or_else(|e| format!(r#"{{"error": "Serialization error: {}"}}"#, e)),
        Err(e) => serde_json::to_string(&serde_json::json!({ "error": e.message }))
            .unwrap_or_else(|_| r#"{"error": "Unknown UAAL emit error"}"#.to_string()),
    }
}

/// Compile functions of a `.hs` file, with everything it imports, to UAAL bytecode packets.
///
/// `request` is JSON: `{"entry": "a.hs", "sources": {"a.hs": "..."}, "functions": ["main"]}`.
/// Paths are relative to the entry's folder. The reply is JSON with either `needs` (a module the
/// host must read and pass in next time), `error`, or `functions`, `skipped` and `programs`.
#[wasm_bindgen]
pub fn compile_hs_project(request: &str) -> String {
    hs_project::compile_hs_project_json(request)
}

/// Native-only re-export of the UAAL emitter for tests and local validation.
#[cfg(not(target_arch = "wasm32"))]
#[doc(hidden)]
pub fn __compile_to_uaal(source: &str) -> Result<String, String> {
    uaal_emit::compile_source_to_uaal_json(source).map_err(|e| e.message)
}

#[cfg(test)]
mod tests {
    use super::*;

    // ===== parse() tests =====

    #[test]
    fn test_parse_simple_orb() {
        let source = r#"orb test { color: "red" }"#;
        let result = parse(source);
        assert!(!result.contains("error"));
    }

    #[test]
    fn test_parse_composition() {
        let source = r#"
            composition "VR Game" {
                environment {
                    skybox: "nebula"
                    ambient_light: 0.5
                }
                orb player {
                    @grabbable
                    position: [0, 1.6, 0]
                }
            }
        "#;
        let result = parse(source);
        assert!(!result.contains("\"error\""));
        assert!(result.contains("VR Game"));
    }

    #[test]
    fn test_parse_multiple_traits() {
        let source = r#"orb cube { @grabbable @physics @networked color: "blue" }"#;
        let result = parse(source);
        assert!(!result.contains("\"error\""));
    }

    #[test]
    fn test_parse_returns_json() {
        let source = r#"orb test { position: [1, 2, 3] }"#;
        let result = parse(source);
        // Should be valid JSON
        let parsed: Result<serde_json::Value, _> = serde_json::from_str(&result);
        assert!(parsed.is_ok(), "Result should be valid JSON: {}", result);
    }

    #[test]
    fn test_parse_syntax_error_returns_error_json() {
        let source = r#"orb { missing name }"#;
        let result = parse(source);
        assert!(result.contains("errors"));
    }

    // ===== parse_pretty() tests =====

    #[test]
    fn test_parse_pretty_formatting() {
        let source = r#"orb test { color: "red" }"#;
        let result = parse_pretty(source);
        // Pretty printed JSON should have newlines
        assert!(result.contains("\n"));
    }

    #[test]
    fn test_parse_pretty_valid_json() {
        let source = r#"orb cube { position: [0, 0, 0] }"#;
        let result = parse_pretty(source);
        let parsed: Result<serde_json::Value, _> = serde_json::from_str(&result);
        assert!(parsed.is_ok());
    }

    // ===== validate() tests =====

    #[test]
    fn test_validate_valid_source() {
        let source = r#"orb cube { @grabbable position: [0, 1, 0] }"#;
        assert!(validate(source));
    }

    #[test]
    fn test_validate_invalid_source() {
        let source = r#"orb { missing name }"#;
        assert!(!validate(source));
    }

    #[test]
    fn test_validate_empty_source() {
        let source = "";
        // Empty source should be valid (empty AST)
        assert!(validate(source));
    }

    #[test]
    fn test_validate_unbalanced_braces() {
        let source = r#"orb test { color: "red" "#;
        assert!(!validate(source));
    }

    #[test]
    fn test_validate_unclosed_brace_eof() {
        // consume_braced_body_raw must return Err when depth > 0 at EOF
        let source = r#"orb test { name: "x""#; // missing closing }
        assert!(!validate(source));
        let detail = validate_detailed(source);
        assert!(
            detail.contains("\"valid\":false"),
            "expected valid:false got: {detail}"
        );
    }

    #[test]
    fn test_validate_nested_unclosed_brace() {
        let source = r#"orb test { props: { x: 1 }"#; // outer brace unclosed
        assert!(!validate(source));
    }

    // ===== validate_detailed() tests =====

    #[test]
    fn test_validate_detailed_valid() {
        let source = r#"orb test { color: "blue" }"#;
        let result = validate_detailed(source);
        assert!(result.contains("\"valid\": true"));
    }

    #[test]
    fn test_validate_detailed_rejects_immutable_reassignment() {
        let source = r#"function f() {
  let x = 1
  x = x + 1
  return x
}"#;
        let result = validate_detailed(source);
        assert!(result.contains("\"valid\":false"), "{result}");
        assert!(
            result.contains("cannot assign to immutable binding `x`"),
            "{result}"
        );
    }

    #[test]
    fn test_validation_rejects_explicit_return_type_mismatch() {
        let source = r#"function main(): i32 { return true }"#;

        assert!(!validate(source));
        let result = validate_detailed(source);
        assert!(result.contains("\"valid\":false"), "{result}");
        assert!(result.contains("[HS-TYPE-RETURN-001]"), "{result}");
        assert!(result.contains("expected `i32`, found `bool`"), "{result}");
    }

    #[test]
    fn test_validation_rejects_null_at_primitive_type_boundary() {
        let source = r#"function main(): i32 { return null }"#;

        assert!(!validate(source));
        let result = validate_detailed(source);
        assert!(result.contains("\"valid\":false"), "{result}");
        assert!(result.contains("[HS-TYPE-RETURN-001]"), "{result}");
        assert!(result.contains("expected `i32`, found `null`"), "{result}");
    }

    #[test]
    fn test_validation_accepts_explicit_any_boundary() {
        let source = r#"function identity(value: any): any { return value }
function main(): any { return identity(true) }"#;

        assert!(validate(source));
        let result = validate_detailed(source);
        assert!(result.contains("\"valid\": true"), "{result}");
    }

    #[test]
    fn test_validate_detailed_rejects_explicit_local_assignment_type_mismatch() {
        let source = r#"function main(): i32 {
  var decision: i32 = 1
  decision = false
  return decision
}"#;

        let result = validate_detailed(source);
        assert!(result.contains("\"valid\":false"), "{result}");
        assert!(result.contains("[HS-TYPE-ASSIGN-001]"), "{result}");
        assert!(result.contains("binding `decision`"), "{result}");
        assert!(result.contains("expected `i32`, found `bool`"), "{result}");
    }

    #[test]
    fn test_validate_detailed_rejects_explicit_call_argument_type_mismatch() {
        let source = r#"function decide(score: i32): i32 { return score }
function main(): i32 { return decide(true) }"#;

        let result = validate_detailed(source);
        assert!(result.contains("\"valid\":false"), "{result}");
        assert!(result.contains("[HS-TYPE-ARG-001]"), "{result}");
        assert!(result.contains("argument 1 to `decide`"), "{result}");
        assert!(result.contains("expected `i32`, found `bool`"), "{result}");
    }

    #[test]
    fn test_wasm_uaal_export_preserves_stable_type_diagnostics() {
        for (source, diagnostic_code) in [
            (
                r#"function main(): i32 { return true }"#,
                "HS-TYPE-RETURN-001",
            ),
            (
                r#"function main(): i32 {
  var decision: i32 = 1
  decision = false
  return decision
}"#,
                "HS-TYPE-ASSIGN-001",
            ),
            (
                r#"function decide(score: i32): i32 { return score }
function main(): i32 { return decide(true) }"#,
                "HS-TYPE-ARG-001",
            ),
        ] {
            let result = compile_to_uaal(source);
            let parsed: serde_json::Value =
                serde_json::from_str(&result).expect("WASM export must return JSON");
            let message = parsed
                .get("error")
                .and_then(serde_json::Value::as_str)
                .expect("typed mismatch must return an error");
            assert!(message.contains(diagnostic_code), "{message}");
        }
    }

    #[test]
    fn test_validation_accepts_the_native_honesty_gate_example() {
        let source =
            include_str!("../../../examples/native/uncertain-steward-honesty-gate-exit-five.hs");

        let result = validate_detailed(source);
        assert!(result.contains("\"valid\": true"), "{result}");
        assert!(validate(source));
    }

    #[test]
    fn test_validation_accepts_each_unknown_state_query_on_its_own() {
        for query in [
            "if (isKnown(sensor.reading)) { return 1 } return 0",
            "return unknownReason(sensor.reading)",
        ] {
            let source = format!(
                r#"struct Sensor {{ @unknown reading: i32 }}
function main(): i32 {{
  slot sensor: Sensor = Sensor(unknown("underdetermined"))
  {query}
}}"#
            );

            let result = validate_detailed(&source);
            assert!(result.contains("\"valid\": true"), "{query}: {result}");
        }
    }

    #[test]
    fn test_validation_keeps_the_state_queries_when_the_name_is_only_mentioned() {
        let source = r#"struct Sensor { @unknown reading: i32, isKnown: bool }
function label(): string { return "isKnown" }
function main(): i32 {
  slot sensor: Sensor = Sensor(unknown("underdetermined"), true)
  if (isKnown(sensor.reading) && load(sensor.isKnown)) { return 1 }
  return 0
}"#;

        let result = validate_detailed(source);
        assert!(result.contains("\"valid\": true"), "{result}");
    }

    #[test]
    fn test_validation_still_rejects_bare_unknown_struct_field_reads() {
        for (label, prelude, body) in [
            ("bare load", "", "return load(sensor.reading)"),
            (
                "bare load behind a check",
                "",
                "if (isKnown(sensor.reading)) { return load(sensor.reading) } return 0",
            ),
            (
                "bare load nested inside a check",
                "",
                "if (isKnown(load(sensor.reading))) { return 1 } return 0",
            ),
            (
                "second argument of a check",
                "",
                "if (isKnown(sensor.reading, sensor.reading)) { return 1 } return 0",
            ),
            (
                "unknown field used as the index of a checked record",
                "",
                "if (isKnown(rows[sensor.reading].reading)) { return 1 } return 0",
            ),
            (
                "any other call",
                "function pass(value: i32): i32 { return value }",
                "return pass(sensor.reading)",
            ),
            (
                "the program's own isKnown",
                "function isKnown(value: i32): i32 { return value }",
                "return isKnown(sensor.reading)",
            ),
            (
                "the program's own exported unknownReason",
                "export function unknownReason(value: i32): i32 { return value }",
                "return unknownReason(sensor.reading)",
            ),
            (
                "an imported isKnown",
                r#"import { peek as isKnown } from "./peek.hs""#,
                "return isKnown(sensor.reading)",
            ),
            (
                "a struct named isKnown",
                "struct isKnown { value: i32 }",
                "slot copy: isKnown = isKnown(sensor.reading) return load(copy.value)",
            ),
            (
                "an exported struct named isKnown",
                "export struct isKnown { value: i32 }",
                "slot copy: isKnown = isKnown(sensor.reading) return load(copy.value)",
            ),
            (
                "an enum named isKnown",
                "enum isKnown { yes, no }",
                "return isKnown(sensor.reading)",
            ),
            (
                "a parameter named isKnown",
                "function peek(sensor: &Sensor, isKnown: i32): i32 { return isKnown(sensor.reading) }",
                "return 0",
            ),
            (
                "a local lambda named isKnown",
                "",
                "let isKnown = (value) => value return isKnown(sensor.reading)",
            ),
            (
                "a local lambda named unknownReason inside a block",
                "",
                "if (true) { let unknownReason = (value) => value return unknownReason(sensor.reading) } return 0",
            ),
            (
                "a slot named isKnown",
                "",
                "slot isKnown: i32 = 3 return isKnown(sensor.reading)",
            ),
            (
                "a loop variable named isKnown",
                "",
                "for (isKnown in 0..3) { return isKnown(sensor.reading) } return 0",
            ),
            (
                "a lambda parameter named isKnown",
                "",
                "let peek = (isKnown) => isKnown(sensor.reading) return 0",
            ),
        ] {
            let source = format!(
                r#"{prelude}
struct Sensor {{ @unknown reading: i32 }}
function main(): i32 {{
  slot sensor: Sensor = Sensor(unknown("underdetermined"))
  {body}
}}"#
            );

            let result = validate_detailed(&source);
            assert!(result.contains("\"valid\":false"), "{label}: {result}");
            assert!(
                result.contains("reads `@unknown` struct field `reading` without a fallback"),
                "{label}: {result}"
            );
        }
    }

    #[test]
    fn test_export_does_not_hide_a_bare_unknown_read() {
        for (on_struct, on_function) in [
            ("", ""),
            ("export ", ""),
            ("", "export "),
            ("export ", "export "),
        ] {
            let program = |body: &str| {
                format!(
                    r#"{on_struct}struct Sensor {{ @unknown reading: i32 }}
{on_function}function peek(sensor: &Sensor): i32 {{ {body} }}"#
                )
            };
            let label = format!("`{on_struct}struct`, `{on_function}function`");

            let bare = validate_detailed(&program("return load(sensor.reading)"));
            assert!(bare.contains("\"valid\":false"), "{label}: {bare}");
            assert!(
                bare.contains("function `peek` reads `@unknown` struct field `reading`"),
                "{label}: {bare}"
            );

            let guarded = validate_detailed(&program(
                "if (isKnown(sensor.reading)) { return load(sensor.reading) ?? 0 } return unknownReason(sensor.reading)",
            ));
            assert!(guarded.contains("\"valid\": true"), "{label}: {guarded}");
        }
    }

    #[test]
    fn test_export_does_not_hide_a_bare_unknown_trait_field_read() {
        for export in ["", "export "] {
            let trait_with = |display: &str| {
                format!(
                    "{export}@trait Sensor {{ @unknown reading: Temperature display: {display} }}"
                )
            };

            let bare = validate_detailed(&trait_with("reading"));
            assert!(bare.contains("\"valid\":false"), "{export}: {bare}");
            assert!(
                bare.contains(
                    "field `display` reads `@unknown` field `reading` without a fallback"
                ),
                "{export}: {bare}"
            );

            let guarded = validate_detailed(&trait_with("reading ?? 20.0"));
            assert!(guarded.contains("\"valid\": true"), "{export}: {guarded}");
        }
    }

    #[test]
    fn test_validate_detailed_enforces_hs010_lexical_firewall() {
        for source in [
            r#"function main(): i32 { return process(5) }"#,
            r#"function main(): i32 { return worker.process(5) }"#,
        ] {
            let result = validate_detailed(source);

            assert!(result.contains("\"valid\":false"), "{result}");
            assert!(result.contains("HS010"), "{result}");
            assert!(result.contains("process"), "{result}");
        }
    }

    #[test]
    fn test_hs010_ignores_comments_and_string_literals() {
        let source = r#"// process require eval
orb documentation { note: "process require eval" }
function main(): i32 {
  let note: i32 = 5
  return note
}"#;

        assert!(validate(source));
    }

    #[test]
    fn test_validate_detailed_invalid() {
        let source = r#"{{{{ invalid syntax"#;
        let result = validate_detailed(source);
        // Either valid=false or has errors
        let has_errors = result.contains("\"valid\": false") || result.contains("error");
        assert!(
            has_errors,
            "Expected validation to fail for invalid syntax: {}",
            result
        );
    }

    #[test]
    fn test_validate_detailed_error_has_location() {
        let source = "orb { }";
        let result = validate_detailed(source);
        // Should include line and column info
        assert!(result.contains("line"));
        assert!(result.contains("column"));
    }

    // ===== version() tests =====

    #[test]
    fn test_version_returns_string() {
        let v = version();
        assert!(!v.is_empty());
        // Should be semver-like
        assert!(v.contains('.'));
    }

    // ===== Complex parsing tests =====

    #[test]
    fn test_parse_nested_objects() {
        let source = r#"
            composition "Nested" {
                group "Room" {
                    orb light { color: "white" }
                    orb table {
                        @collidable
                        geometry: "cube"
                    }
                }
            }
        "#;
        let result = parse(source);
        assert!(!result.contains("\"error\""));
    }

    #[test]
    fn test_parse_state_machine() {
        let source = r#"
            state_machine "AI" {
                initialState: "idle"
                states: { "idle": { entry: "wait" } }
            }
        "#;
        let result = parse(source);
        assert!(!result.contains("\"error\""));
    }

    #[test]
    fn test_parse_template_usage() {
        let source = r#"
            composition "Demo" {
                template "Cube" { geometry: "cube" color: "red" }
                object "MyCube" using "Cube" { position: [0, 0, 0] }
            }
        "#;
        let result = parse(source);
        assert!(!result.contains("\"error\""));
    }

    #[test]
    fn test_parse_logic_block() {
        let source = r#"
            composition "Game" {
                logic {
                    on_start: { console.log("Started") }
                }
            }
        "#;
        let result = parse(source);
        assert!(!result.contains("\"error\""));
    }

    #[test]
    fn test_parse_npc_dialogue() {
        let source = r#"
            npc "Merchant" {
                @llm_agent
                personality: "friendly"
                dialogue {
                    greeting: "Welcome to my shop!"
                }
            }
        "#;
        let result = parse(source);
        assert!(!result.contains("\"error\""));
    }
}

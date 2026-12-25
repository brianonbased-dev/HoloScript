use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use holoscript_wasm::ast::{Ast, AstNode, ImportNode};
use holoscript_wasm::modules::{merge_modules, LinkImport, LinkModule};

use crate::NativeCompileError;

#[derive(Debug)]
struct LoadedModule {
    relative_path: String,
    ast: Ast,
    imports: Vec<ResolvedImport>,
}

#[derive(Debug, Clone)]
struct ResolvedImport {
    declaration: ImportNode,
    target: PathBuf,
}

pub(crate) fn uses_module_syntax(ast: &Ast) -> bool {
    ast.body
        .iter()
        .any(|node| matches!(node, AstNode::Import(_) | AstNode::Export(_)))
}

pub(crate) fn load_project_ast(entry: &Path) -> Result<Ast, NativeCompileError> {
    let (entry, modules) = load_project_modules(entry)?;
    merge_modules(&entry, &modules)
        .map_err(|message| NativeCompileError::new(format!("hs-machine-v33 {message}")))
}

/// Read `entry` and everything it imports, dependencies first, for the shared module linker.
pub(crate) fn load_project_modules(
    entry: &Path,
) -> Result<(String, Vec<LinkModule>), NativeCompileError> {
    let entry = canonical_source_path(entry, "entry module")?;
    require_holoscript_extension(&entry, "entry module")?;
    let project_root = entry
        .parent()
        .ok_or_else(|| NativeCompileError::new("entry module has no parent directory"))?
        .to_path_buf();

    let mut modules = HashMap::new();
    let mut order = Vec::new();
    let mut visiting = Vec::new();
    load_module(
        &entry,
        &project_root,
        &mut modules,
        &mut order,
        &mut visiting,
    )?;

    let linked = order
        .iter()
        .map(|path| {
            let module = modules
                .remove(path)
                .ok_or_else(|| NativeCompileError::new("internal module graph inconsistency"))?;
            Ok(LinkModule {
                path: module.relative_path,
                ast: module.ast,
                imports: module
                    .imports
                    .into_iter()
                    .map(|import| LinkImport {
                        declaration: import.declaration,
                        target: display_relative(&project_root, &import.target),
                    })
                    .collect(),
            })
        })
        .collect::<Result<Vec<_>, NativeCompileError>>()?;
    Ok((display_relative(&project_root, &entry), linked))
}

fn canonical_source_path(path: &Path, label: &str) -> Result<PathBuf, NativeCompileError> {
    fs::canonicalize(path).map_err(|error| {
        NativeCompileError::new(format!(
            "failed to resolve {label} {}: {error}",
            path.display()
        ))
    })
}

fn require_holoscript_extension(path: &Path, label: &str) -> Result<(), NativeCompileError> {
    if path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("hs"))
    {
        return Ok(());
    }
    Err(NativeCompileError::new(format!(
        "{label} {} must use the canonical `.hs` extension",
        path.display()
    )))
}

fn load_module(
    path: &Path,
    project_root: &Path,
    modules: &mut HashMap<PathBuf, LoadedModule>,
    order: &mut Vec<PathBuf>,
    visiting: &mut Vec<PathBuf>,
) -> Result<(), NativeCompileError> {
    if modules.contains_key(path) {
        return Ok(());
    }
    if let Some(index) = visiting.iter().position(|candidate| candidate == path) {
        let cycle = visiting[index..]
            .iter()
            .map(PathBuf::as_path)
            .chain(std::iter::once(path))
            .map(|candidate| display_relative(project_root, candidate))
            .collect::<Vec<_>>()
            .join(" -> ");
        return Err(NativeCompileError::new(format!(
            "hs-machine-v33 module cycle detected: {cycle}"
        )));
    }

    if !path.starts_with(project_root) {
        return Err(NativeCompileError::new(format!(
            "module {} escapes project root {}",
            path.display(),
            project_root.display()
        )));
    }
    let source = fs::read_to_string(path).map_err(|error| {
        NativeCompileError::new(format!("failed to read module {}: {error}", path.display()))
    })?;
    let ast = holoscript_wasm::parse_ast(&source).map_err(|diagnostics| {
        let rendered = diagnostics
            .into_iter()
            .map(|diagnostic| {
                format!(
                    "{}:{}: {}",
                    diagnostic.line, diagnostic.column, diagnostic.message
                )
            })
            .collect::<Vec<_>>()
            .join("; ");
        NativeCompileError::new(format!(
            "HoloScript parse failed in {}: {rendered}",
            display_relative(project_root, path)
        ))
    })?;

    let mut imports = Vec::new();
    for node in &ast.body {
        let AstNode::Import(import) = node else {
            continue;
        };
        let target = resolve_import(path, project_root, import)?;
        imports.push(ResolvedImport {
            declaration: import.clone(),
            target,
        });
    }

    visiting.push(path.to_path_buf());
    for import in &imports {
        load_module(&import.target, project_root, modules, order, visiting)?;
    }
    visiting.pop();

    modules.insert(
        path.to_path_buf(),
        LoadedModule {
            relative_path: display_relative(project_root, path),
            ast,
            imports,
        },
    );
    order.push(path.to_path_buf());
    Ok(())
}

fn resolve_import(
    importer: &Path,
    project_root: &Path,
    import: &ImportNode,
) -> Result<PathBuf, NativeCompileError> {
    let source = import.source.trim();
    let relative = source.starts_with("./")
        || source.starts_with("../")
        || source.starts_with(".\\")
        || source.starts_with("..\\");
    if !relative || Path::new(source).is_absolute() {
        return Err(NativeCompileError::new(format!(
            "hs-machine-v33 import `{source}` in {} must be an explicit relative `.hs` path",
            display_relative(project_root, importer)
        )));
    }

    let unresolved = importer
        .parent()
        .ok_or_else(|| NativeCompileError::new("importer has no parent directory"))?
        .join(source);
    require_holoscript_extension(&unresolved, "import target")?;
    let target = canonical_source_path(&unresolved, "import target")?;
    if !target.starts_with(project_root) {
        return Err(NativeCompileError::new(format!(
            "hs-machine-v33 import `{source}` in {} escapes project root {}",
            display_relative(project_root, importer),
            project_root.display()
        )));
    }
    Ok(target)
}

fn display_relative(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

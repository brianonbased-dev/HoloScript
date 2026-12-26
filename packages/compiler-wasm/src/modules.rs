//! Module linking shared by every `.hs` backend.
//!
//! Loading sources is the host's job: the native compiler reads the file system and the WASM host
//! passes sources in. Name resolution, visibility and symbol isolation live here once, so a
//! multi-file policy means the same thing on every engine.

use std::collections::{HashMap, HashSet};

use sha2::{Digest, Sha256};

use crate::ast::{Ast, AstNode, ImportNode};

/// One parsed module. `path` is relative to the project root and uses `/` separators.
#[derive(Debug, Clone)]
pub struct LinkModule {
    pub path: String,
    pub ast: Ast,
    pub imports: Vec<LinkImport>,
}

/// One import statement and the module path it resolved to.
#[derive(Debug, Clone)]
pub struct LinkImport {
    pub declaration: ImportNode,
    pub target: String,
}

/// The names one module can use, and the symbols they stand for in the merged program.
#[derive(Debug, Clone, Default)]
pub(crate) struct ModuleNames {
    /// Declared and imported names to merged symbols.
    pub renames: HashMap<String, String>,
}

/// Merge `modules`, dependencies first, into one program rooted at `entry`.
///
/// Named exports are the only cross-module interface. Each dependency gets a stable symbol prefix
/// derived from its path, so private names that repeat across modules cannot collide.
pub fn merge_modules(entry: &str, modules: &[LinkModule]) -> Result<Ast, String> {
    let names = resolve_names(entry, modules)?;
    let mut merged = Ast::default();
    for module in modules {
        let names = names
            .get(&module.path)
            .ok_or_else(|| "internal module graph inconsistency".to_string())?;
        merged.directives.extend(module.ast.directives.clone());
        for node in &module.ast.body {
            let mut declaration = match node {
                AstNode::Import(_) => continue,
                AstNode::Export(export) => export.declaration.as_ref().clone(),
                other => other.clone(),
            };
            rewrite_node(&mut declaration, &names.renames);
            merged.body.push(declaration);
        }
    }
    Ok(merged)
}

/// Resolve every module's declarations and imports to merged symbols.
pub(crate) fn resolve_names(
    entry: &str,
    modules: &[LinkModule],
) -> Result<HashMap<String, ModuleNames>, String> {
    let mut declarations_by_module = HashMap::<&str, HashMap<String, String>>::new();
    let mut exports_by_module = HashMap::<&str, HashMap<String, String>>::new();

    for module in modules {
        let prefix = module_prefix(&module.path);
        let mut declarations = HashMap::new();
        let mut exports = HashMap::new();
        for node in &module.ast.body {
            let (declaration, exported) = match node {
                AstNode::Export(export) => (export.declaration.as_ref(), true),
                other => (other, false),
            };
            let Some(name) = declaration_name(declaration) else {
                if exported {
                    return Err(format!(
                        "export in {} must wrap a named function, struct, or enum",
                        module.path
                    ));
                }
                continue;
            };
            let qualified = if module.path == entry {
                name.to_string()
            } else {
                format!("{prefix}_{name}")
            };
            if declarations
                .insert(name.to_string(), qualified.clone())
                .is_some()
            {
                return Err(format!(
                    "module {} declares `{name}` more than once",
                    module.path
                ));
            }
            if exported {
                exports.insert(name.to_string(), qualified);
            }
        }
        declarations_by_module.insert(&module.path, declarations);
        exports_by_module.insert(&module.path, exports);
    }

    let mut names = HashMap::new();
    for module in modules {
        let mut renames = declarations_by_module
            .get(module.path.as_str())
            .cloned()
            .unwrap_or_default();
        let mut imported_locals = HashSet::new();
        for import in &module.imports {
            if import.declaration.specifiers.is_empty() {
                return Err(format!(
                    "import `{}` in {} must name at least one export",
                    import.declaration.source, module.path
                ));
            }
            let target_exports = exports_by_module
                .get(import.target.as_str())
                .ok_or_else(|| "internal export graph inconsistency".to_string())?;
            for specifier in &import.declaration.specifiers {
                let qualified = target_exports.get(&specifier.imported).ok_or_else(|| {
                    let declared = declarations_by_module
                        .get(import.target.as_str())
                        .is_some_and(|names| names.contains_key(&specifier.imported));
                    let fix = if declared {
                        "; it is declared there, so write `export` in front of it"
                    } else {
                        ""
                    };
                    format!(
                        "module {} does not export `{}` imported by {}{fix}",
                        import.target, specifier.imported, module.path
                    )
                })?;
                if renames.contains_key(&specifier.local)
                    || !imported_locals.insert(specifier.local.clone())
                {
                    return Err(format!(
                        "import binding `{}` collides in {}",
                        specifier.local, module.path
                    ));
                }
                renames.insert(specifier.local.clone(), qualified.clone());
            }
        }
        names.insert(module.path.clone(), ModuleNames { renames });
    }
    Ok(names)
}

pub(crate) fn declaration_name(node: &AstNode) -> Option<&str> {
    match node {
        AstNode::Function(function) => Some(&function.name),
        AstNode::StructDeclaration(structure) => Some(&structure.name),
        AstNode::EnumDeclaration(enumeration) => Some(&enumeration.name),
        _ => None,
    }
}

fn module_prefix(relative_path: &str) -> String {
    let digest = Sha256::digest(relative_path.as_bytes());
    format!("__hsmod_{}", &format!("{digest:x}")[..12])
}

/// Point every declared name, call and type annotation in `node` at its merged symbol.
pub(crate) fn rewrite_node(node: &mut AstNode, renames: &HashMap<String, String>) {
    let rename = |name: &mut String| {
        if let Some(replacement) = renames.get(name) {
            name.clone_from(replacement);
        }
    };
    let retype =
        |annotation: &mut String| *annotation = rewrite_type_annotation(annotation, renames);
    match node {
        AstNode::Function(function) => {
            rename(&mut function.name);
            function.param_types.iter_mut().flatten().for_each(retype);
            function.return_type.iter_mut().for_each(retype);
        }
        AstNode::StructDeclaration(structure) => {
            rename(&mut structure.name);
            structure.field_types.iter_mut().flatten().for_each(retype);
        }
        AstNode::EnumDeclaration(enumeration) => rename(&mut enumeration.name),
        AstNode::VariableDeclaration(variable) => {
            variable.type_annotation.iter_mut().for_each(retype);
        }
        AstNode::StackSlotDeclaration(slot) => retype(&mut slot.type_annotation),
        AstNode::CallExpression(call) => {
            if let AstNode::Identifier(callee) = call.callee.as_mut() {
                rename(&mut callee.name);
            }
        }
        _ => {}
    }
    for child in policy_children_mut(node) {
        rewrite_node(child, renames);
    }
}

/// The nodes directly inside a declaration, statement or expression that policy code can hold.
/// Scene and behavior nodes have none here: a rule cannot contain them.
pub(crate) fn policy_children_mut(node: &mut AstNode) -> Vec<&mut AstNode> {
    match node {
        AstNode::Function(function) => function.body.iter_mut().collect(),
        AstNode::Export(export) => vec![export.declaration.as_mut()],
        AstNode::Return(ret) => ret.argument.iter_mut().map(Box::as_mut).collect(),
        AstNode::VariableDeclaration(variable) => vec![variable.value.as_mut()],
        AstNode::StackSlotDeclaration(slot) => vec![slot.value.as_mut()],
        AstNode::Assignment(assignment) => {
            vec![assignment.target.as_mut(), assignment.value.as_mut()]
        }
        AstNode::If(if_node) => std::iter::once(if_node.test.as_mut())
            .chain(&mut if_node.consequent)
            .chain(if_node.alternate.iter_mut().flatten())
            .collect(),
        AstNode::While(while_node) => std::iter::once(while_node.test.as_mut())
            .chain(&mut while_node.body)
            .collect(),
        AstNode::For(for_node) => [&mut for_node.init, &mut for_node.test, &mut for_node.update]
            .into_iter()
            .flatten()
            .map(Box::as_mut)
            .chain(&mut for_node.body)
            .collect(),
        AstNode::ForOf(for_node) => std::iter::once(for_node.range.as_mut())
            .chain(&mut for_node.body)
            .collect(),
        AstNode::LexicalScope(scope) => scope.body.iter_mut().collect(),
        AstNode::BinaryExpression(binary) => vec![binary.left.as_mut(), binary.right.as_mut()],
        AstNode::UnaryExpression(unary) => vec![unary.argument.as_mut()],
        AstNode::CallExpression(call) => std::iter::once(call.callee.as_mut())
            .chain(&mut call.arguments)
            .collect(),
        AstNode::MemberExpression(member) => {
            vec![member.object.as_mut(), member.property.as_mut()]
        }
        AstNode::LambdaExpression(lambda) => vec![lambda.body.as_mut()],
        AstNode::SpreadElement(spread) => vec![spread.argument.as_mut()],
        AstNode::Array(array) => array.elements.iter_mut().collect(),
        AstNode::ObjectLiteral(object) => object
            .properties
            .iter_mut()
            .map(|property| property.value.as_mut())
            .collect(),
        _ => Vec::new(),
    }
}

pub(crate) fn rewrite_type_annotation(
    annotation: &str,
    renames: &HashMap<String, String>,
) -> String {
    let mut rewritten = String::with_capacity(annotation.len());
    let mut token = String::new();
    let flush = |token: &mut String, rewritten: &mut String| {
        if token.is_empty() {
            return;
        }
        if let Some(replacement) = renames.get(token) {
            rewritten.push_str(replacement);
        } else {
            rewritten.push_str(token);
        }
        token.clear();
    };

    for character in annotation.chars() {
        if character.is_ascii_alphanumeric() || character == '_' {
            token.push(character);
        } else {
            flush(&mut token, &mut rewritten);
            rewritten.push(character);
        }
    }
    flush(&mut token, &mut rewritten);
    rewritten
}

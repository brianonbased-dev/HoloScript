//! Run and test `.hs` policy files: load, lower the short spellings, and pick one entry function.
//!
//! The reader accepts short spellings that the engines do not lower themselves: a record held in a
//! `let`, `record.field` without `load`, a named choice, a state machine beside the rules. This
//! module rewrites those to the explicit forms both engines already run, once, so the portable
//! and the native engine start from the same program. It never guesses: a form it cannot rewrite
//! is left for the engine to refuse by name, and every part that will not run is reported.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::ast::{
    Ast, AstNode, CallExpression, FunctionNode, IdentifierNode, MemberExpression, NumberLiteral,
    StackSlotDeclarationNode,
};
use crate::kotlin_emit::UNKNOWN_STATE_QUERIES;
use crate::modules::{
    merge_modules, policy_children_mut, resolve_names, rewrite_node, rewrite_type_annotation,
    LinkImport, LinkModule,
};

/// A top-level part of a file that is not policy, such as a scene or a state machine. It is
/// accepted, but nothing in it runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SkippedPart {
    pub path: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u64>,
}

/// A function declared in the entry file, as its author wrote it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FunctionSummary {
    pub name: String,
    pub exported: bool,
    pub params: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub return_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<u64>,
}

/// One linked program in explicit forms, ready for either engine.
#[derive(Debug, Clone)]
pub struct RunnableProject {
    ast: Ast,
    pub functions: Vec<FunctionSummary>,
    pub skipped: Vec<SkippedPart>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ProjectError {
    /// The host must supply this module and try again.
    NeedsModule { path: String, importer: String },
    Refused {
        message: String,
        path: String,
        line: Option<u64>,
        column: Option<u64>,
    },
}

impl ProjectError {
    fn refused(path: &str, message: impl Into<String>) -> Self {
        Self::Refused {
            message: message.into(),
            path: path.to_string(),
            line: None,
            column: None,
        }
    }
}

/// Resolve `specifier` as written in `importer` to a module path under the project root.
fn resolve_module_path(importer: &str, specifier: &str) -> Result<String, String> {
    let specifier = specifier.trim().replace('\\', "/");
    if !specifier.starts_with("./") && !specifier.starts_with("../") {
        return Err(format!(
            "import `{specifier}` in {importer} must be an explicit relative `.hs` path"
        ));
    }
    if !specifier.to_ascii_lowercase().ends_with(".hs") {
        return Err(format!(
            "import `{specifier}` in {importer} must use the canonical `.hs` extension"
        ));
    }
    let mut segments = importer.split('/').collect::<Vec<_>>();
    segments.pop();
    for segment in specifier.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                if segments.pop().is_none() {
                    return Err(format!(
                        "import `{specifier}` in {importer} escapes the project folder, which is the folder of the file you run"
                    ));
                }
            }
            name => segments.push(name),
        }
    }
    Ok(segments.join("/"))
}

/// Parse `entry` and everything it imports from `sources`, dependencies first.
pub fn load_from_sources(
    entry: &str,
    sources: &BTreeMap<String, String>,
) -> Result<Vec<LinkModule>, ProjectError> {
    fn visit(
        path: &str,
        importer: &str,
        sources: &BTreeMap<String, String>,
        visiting: &mut Vec<String>,
        modules: &mut Vec<LinkModule>,
    ) -> Result<(), ProjectError> {
        if modules.iter().any(|module| module.path == path) {
            return Ok(());
        }
        if let Some(index) = visiting.iter().position(|candidate| candidate == path) {
            let mut cycle = visiting[index..].to_vec();
            cycle.push(path.to_string());
            return Err(ProjectError::refused(
                importer,
                format!("module cycle detected: {}", cycle.join(" -> ")),
            ));
        }
        let source = sources.get(path).ok_or_else(|| ProjectError::NeedsModule {
            path: path.to_string(),
            importer: importer.to_string(),
        })?;
        let ast = crate::parse_ast(source).map_err(|diagnostics| {
            let first = diagnostics.into_iter().next();
            ProjectError::Refused {
                message: first
                    .as_ref()
                    .map(|diagnostic| diagnostic.message.clone())
                    .unwrap_or_else(|| "unknown parse error".to_string()),
                path: path.to_string(),
                line: first.as_ref().map(|diagnostic| diagnostic.line as u64),
                column: first.as_ref().map(|diagnostic| diagnostic.column as u64),
            }
        })?;
        crate::kotlin_emit::check_semantics(&ast).map_err(|error| ProjectError::Refused {
            message: error.message,
            path: path.to_string(),
            line: Some(error.line as u64),
            column: Some(error.column as u64),
        })?;

        let mut imports = Vec::new();
        for node in &ast.body {
            if let AstNode::Import(import) = node {
                let target = resolve_module_path(path, &import.source)
                    .map_err(|message| ProjectError::refused(path, message))?;
                imports.push(LinkImport {
                    declaration: import.clone(),
                    target,
                });
            }
        }
        visiting.push(path.to_string());
        for import in &imports {
            visit(&import.target, path, sources, visiting, modules)?;
        }
        visiting.pop();
        modules.push(LinkModule {
            path: path.to_string(),
            ast,
            imports,
        });
        Ok(())
    }

    let mut modules = Vec::new();
    visit(entry, entry, sources, &mut Vec::new(), &mut modules)?;
    Ok(modules)
}

/// Link `modules` and lower the short spellings.
pub fn lower_project(
    entry: &str,
    mut modules: Vec<LinkModule>,
) -> Result<RunnableProject, ProjectError> {
    let functions = modules
        .iter()
        .find(|module| module.path == entry)
        .map(|module| summarize_functions(&module.ast))
        .unwrap_or_default();
    let mut skipped = Vec::new();
    for module in &mut modules {
        let path = module.path.clone();
        module.ast.body.retain(|node| {
            let declaration = match node {
                AstNode::Export(export) => export.declaration.as_ref(),
                other => other,
            };
            match declaration {
                AstNode::Function(_)
                | AstNode::StructDeclaration(_)
                | AstNode::EnumDeclaration(_)
                | AstNode::Import(_)
                | AstNode::Comment(_) => true,
                other => {
                    skipped.push(describe_skipped(&path, other));
                    false
                }
            }
        });
    }

    let names =
        resolve_names(entry, &modules).map_err(|message| ProjectError::refused(entry, message))?;
    let enums = modules
        .iter()
        .flat_map(|module| {
            let renames = &names[&module.path].renames;
            declarations(&module.ast).filter_map(move |node| match node {
                AstNode::EnumDeclaration(enumeration) => Some((
                    renames[&enumeration.name].clone(),
                    enumeration.members.clone(),
                )),
                _ => None,
            })
        })
        .collect::<BTreeMap<_, _>>();
    for module in &mut modules {
        let visible = names[&module.path]
            .renames
            .iter()
            .filter(|(_, symbol)| enums.contains_key(*symbol))
            .map(|(local, symbol)| (local.clone(), symbol.clone()))
            .collect::<BTreeMap<_, _>>();
        if visible.is_empty() {
            continue;
        }
        let choices = ChoiceNames::new(&visible, &enums);
        for node in &mut module.ast.body {
            if let Some(function) = function_mut(node) {
                choices
                    .qualify_function(function)
                    .map_err(|message| ProjectError::refused(&module.path, message))?;
            }
        }
    }

    let mut ast =
        merge_modules(entry, &modules).map_err(|message| ProjectError::refused(entry, message))?;
    // The author's named choices are still typed here, so mismatches across files are caught.
    crate::kotlin_emit::check_semantics(&ast)
        .map_err(|error| ProjectError::refused(entry, error.message))?;
    Lowering::new(&ast, enums)
        .lower(&mut ast)
        .map_err(|message| ProjectError::refused(entry, message))?;
    Ok(RunnableProject {
        ast,
        functions,
        skipped,
    })
}

impl RunnableProject {
    /// The program with only `entry` and what it reaches, so a rule that one engine cannot run
    /// stops the checks that use it and no others.
    pub fn select(&self, entry: &str) -> Result<Ast, String> {
        let mut functions = HashMap::new();
        for node in &self.ast.body {
            if let AstNode::Function(function) = node {
                functions.insert(function.name.as_str(), function);
            }
        }
        let mut reached = HashSet::new();
        let mut used = HashSet::new();
        let mut pending = vec![entry.to_string()];
        while let Some(name) = pending.pop() {
            let Some(function) = functions.get(name.as_str()) else {
                continue;
            };
            if !reached.insert(name) {
                continue;
            }
            let value = serde_json::to_value(function)
                .map_err(|error| format!("failed to serialize function: {error}"))?;
            let mut mentioned = HashSet::new();
            collect_mentions(&value, &mut mentioned);
            pending.extend(mentioned.iter().cloned());
            used.extend(mentioned);
        }
        if !reached.contains(entry) {
            return Err(format!("function `{entry}` is not declared in this file"));
        }

        let structs = self
            .ast
            .body
            .iter()
            .filter_map(|node| match node {
                AstNode::StructDeclaration(structure) => Some((structure.name.as_str(), structure)),
                _ => None,
            })
            .collect::<HashMap<_, _>>();
        let mut kept_structs = HashSet::new();
        let mut pending = used.into_iter().collect::<Vec<_>>();
        while let Some(name) = pending.pop() {
            if let Some(structure) = structs.get(name.as_str()) {
                if kept_structs.insert(name) {
                    for annotation in structure.field_types.iter().flatten() {
                        pending.extend(annotation_names(annotation));
                    }
                }
            }
        }

        let mut selected = self.ast.clone();
        selected.body.retain(|node| match node {
            AstNode::Function(function) => reached.contains(&function.name),
            AstNode::StructDeclaration(structure) => kept_structs.contains(&structure.name),
            _ => false,
        });
        Ok(selected)
    }
}

/// How a check states its result.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CheckReturn {
    /// `true` passes.
    Bool,
    /// `0` passes.
    I32,
}

impl FunctionSummary {
    /// The result type of a check: an exported `test_*` function with no inputs that returns
    /// `bool` or `i32`.
    pub fn check_return(&self) -> Option<CheckReturn> {
        if !self.exported || self.params != 0 || !self.name.starts_with("test_") {
            return None;
        }
        self.verdict_return()
    }

    /// The result type, when the function takes no inputs and its result can be a verdict.
    pub fn verdict_return(&self) -> Option<CheckReturn> {
        match self.return_type.as_deref().map(str::trim) {
            _ if self.params != 0 => None,
            Some("bool" | "Boolean") => Some(CheckReturn::Bool),
            Some("i32") => Some(CheckReturn::I32),
            _ => None,
        }
    }
}

impl RunnableProject {
    /// A program whose `main` runs the check `function` and returns 0 only when it passed.
    ///
    /// The check's own number never becomes an exit code: systems keep only part of it, so a
    /// check that returned 256 would look like one that returned 0.
    pub fn check_program(&self, function: &str, returns: CheckReturn) -> Result<Ast, String> {
        const ORIGINAL_MAIN: &str = "__hs_original_main";
        let mut ast = self.select(function)?;
        let renames = HashMap::from([("main".to_string(), ORIGINAL_MAIN.to_string())]);
        for node in &mut ast.body {
            rewrite_node(node, &renames);
        }
        let function = renames.get(function).map_or(function, String::as_str);
        let passed = match returns {
            CheckReturn::Bool => format!("{function}()"),
            CheckReturn::I32 => format!("{function}() == 0"),
        };
        let wrapper = crate::parse_ast(&format!(
            "function main(): i32 {{ if ({passed}) {{ return 0 }} return 1 }}"
        ))
        .map_err(|_| format!("internal check wrapper for `{function}` did not parse"))?;
        ast.body.extend(wrapper.body);
        Ok(ast)
    }
}

/// Function names called and type names written anywhere in a serialized function.
fn collect_mentions(value: &Value, mentioned: &mut HashSet<String>) {
    match value {
        Value::Array(values) => values
            .iter()
            .for_each(|value| collect_mentions(value, mentioned)),
        Value::Object(object) => {
            if let Some(callee) = object.get("callee") {
                if let Some(name) = callee.get("name").and_then(Value::as_str) {
                    mentioned.insert(name.to_string());
                }
            }
            for field in ["param_types", "return_type", "type_annotation"] {
                match object.get(field) {
                    Some(Value::String(annotation)) => {
                        mentioned.extend(annotation_names(annotation))
                    }
                    Some(Value::Array(annotations)) => annotations
                        .iter()
                        .filter_map(Value::as_str)
                        .for_each(|annotation| mentioned.extend(annotation_names(annotation))),
                    _ => {}
                }
            }
            object
                .values()
                .for_each(|value| collect_mentions(value, mentioned));
        }
        _ => {}
    }
}

fn annotation_names(annotation: &str) -> Vec<String> {
    annotation
        .split(|character: char| !character.is_ascii_alphanumeric() && character != '_')
        .filter(|token| !token.is_empty())
        .map(str::to_string)
        .collect()
}

fn declarations(ast: &Ast) -> impl Iterator<Item = &AstNode> {
    ast.body.iter().map(|node| match node {
        AstNode::Export(export) => export.declaration.as_ref(),
        other => other,
    })
}

fn function_mut(node: &mut AstNode) -> Option<&mut FunctionNode> {
    match node {
        AstNode::Function(function) => Some(function),
        AstNode::Export(export) => match export.declaration.as_mut() {
            AstNode::Function(function) => Some(function),
            _ => None,
        },
        _ => None,
    }
}

fn summarize_functions(ast: &Ast) -> Vec<FunctionSummary> {
    ast.body
        .iter()
        .filter_map(|node| {
            let (declaration, exported) = match node {
                AstNode::Export(export) => (export.declaration.as_ref(), true),
                other => (other, false),
            };
            let AstNode::Function(function) = declaration else {
                return None;
            };
            Some(FunctionSummary {
                name: function.name.clone(),
                exported,
                params: function.params.len(),
                return_type: function.return_type.clone(),
                line: function.loc.as_ref().map(|loc| loc.start.line as u64),
            })
        })
        .collect()
}

fn describe_skipped(path: &str, node: &AstNode) -> SkippedPart {
    let value = serde_json::to_value(node).unwrap_or(Value::Null);
    SkippedPart {
        path: path.to_string(),
        kind: value
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or("Unknown")
            .to_string(),
        name: value
            .get("name")
            .and_then(Value::as_str)
            .map(str::to_string),
        line: value.pointer("/loc/start/line").and_then(Value::as_u64),
    }
}

/// Separates an enum symbol from its member. It cannot occur in a source identifier, so a
/// qualified choice never collides with a name its author wrote.
const CHOICE_SEPARATOR: &str = "::";

/// Resolves `Member` and `Enum.Member` to one qualified symbol, respecting local names.
struct ChoiceNames<'a> {
    enums: &'a BTreeMap<String, Vec<String>>,
    by_enum: &'a BTreeMap<String, String>,
    by_member: HashMap<&'a str, Vec<&'a str>>,
}

impl<'a> ChoiceNames<'a> {
    fn new(
        by_enum: &'a BTreeMap<String, String>,
        enums: &'a BTreeMap<String, Vec<String>>,
    ) -> Self {
        let mut by_member = HashMap::<&str, Vec<&str>>::new();
        for symbol in by_enum.values() {
            for member in &enums[symbol] {
                let owners = by_member.entry(member.as_str()).or_default();
                if !owners.contains(&symbol.as_str()) {
                    owners.push(symbol);
                }
            }
        }
        Self {
            enums,
            by_enum,
            by_member,
        }
    }

    fn qualify_function(&self, function: &mut FunctionNode) -> Result<(), String> {
        let mut locals = vec![function.params.iter().cloned().collect::<HashSet<_>>()];
        self.block(&mut function.body, &mut locals)
    }

    fn block(&self, body: &mut [AstNode], locals: &mut Vec<HashSet<String>>) -> Result<(), String> {
        locals.push(HashSet::new());
        for node in body {
            self.node(node, locals)?;
        }
        locals.pop();
        Ok(())
    }

    fn node(&self, node: &mut AstNode, locals: &mut Vec<HashSet<String>>) -> Result<(), String> {
        let is_local = |name: &str, locals: &[HashSet<String>]| {
            locals.iter().any(|scope| scope.contains(name))
        };
        match node {
            AstNode::Identifier(identifier) => {
                if is_local(&identifier.name, locals) {
                    return Ok(());
                }
                if let Some(owners) = self.by_member.get(identifier.name.as_str()) {
                    let [owner] = owners.as_slice() else {
                        return Err(format!(
                            "`{}` is a choice in more than one enum; write `Name.{}` to say which",
                            identifier.name, identifier.name
                        ));
                    };
                    identifier.name = format!("{owner}{CHOICE_SEPARATOR}{}", identifier.name);
                }
                Ok(())
            }
            AstNode::MemberExpression(member) => {
                if let (false, AstNode::Identifier(root), AstNode::Identifier(property)) = (
                    member.computed,
                    member.object.as_ref(),
                    member.property.as_ref(),
                ) {
                    if let Some(symbol) = self
                        .by_enum
                        .get(&root.name)
                        .filter(|_| !is_local(&root.name, locals))
                    {
                        if !self.enums[symbol].contains(&property.name) {
                            return Err(format!(
                                "`{}` has no choice named `{}`",
                                root.name, property.name
                            ));
                        }
                        *node = AstNode::Identifier(IdentifierNode {
                            name: format!("{symbol}{CHOICE_SEPARATOR}{}", property.name),
                            loc: member.loc.clone(),
                        });
                        return Ok(());
                    }
                }
                self.node(&mut member.object, locals)?;
                if member.computed {
                    self.node(&mut member.property, locals)?;
                }
                Ok(())
            }
            AstNode::VariableDeclaration(variable) => {
                self.node(&mut variable.value, locals)?;
                declare(locals, &variable.name);
                Ok(())
            }
            AstNode::StackSlotDeclaration(slot) => {
                self.node(&mut slot.value, locals)?;
                declare(locals, &slot.name);
                Ok(())
            }
            AstNode::Return(ret) => match &mut ret.argument {
                Some(argument) => self.node(argument, locals),
                None => Ok(()),
            },
            AstNode::Assignment(assignment) => self.node(&mut assignment.value, locals),
            AstNode::CallExpression(call) => call
                .arguments
                .iter_mut()
                .try_for_each(|argument| self.node(argument, locals)),
            AstNode::BinaryExpression(binary) => {
                self.node(&mut binary.left, locals)?;
                self.node(&mut binary.right, locals)
            }
            AstNode::UnaryExpression(unary) => self.node(&mut unary.argument, locals),
            AstNode::If(if_node) => {
                self.node(&mut if_node.test, locals)?;
                self.block(&mut if_node.consequent, locals)?;
                match &mut if_node.alternate {
                    Some(alternate) => self.block(alternate, locals),
                    None => Ok(()),
                }
            }
            AstNode::While(while_node) => {
                self.node(&mut while_node.test, locals)?;
                self.block(&mut while_node.body, locals)
            }
            AstNode::LexicalScope(scope) => self.block(&mut scope.body, locals),
            _ => Ok(()),
        }
    }
}

fn declare(locals: &mut [HashSet<String>], name: &str) {
    if let Some(scope) = locals.last_mut() {
        scope.insert(name.to_string());
    }
}

/// How a record name is stored, which decides whether naming it whole may copy it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Storage {
    /// A parameter or a `let`. It cannot change, so a copy cannot be told apart from the original.
    Fixed,
    /// A `slot` or `var`. Copying one is a decision the author must write.
    Changeable,
}

#[derive(Debug, Clone)]
struct Binding {
    annotation: Option<String>,
    storage: Storage,
}

struct Lowering {
    params: HashMap<String, Vec<Option<String>>>,
    returns: HashMap<String, Option<String>>,
    structs: HashMap<String, Vec<(String, Option<String>)>>,
    enums: BTreeMap<String, Vec<String>>,
    scopes: Vec<HashMap<String, Binding>>,
    current_function: String,
}

impl Lowering {
    fn new(ast: &Ast, enums: BTreeMap<String, Vec<String>>) -> Self {
        let mut params = HashMap::new();
        let mut returns = HashMap::new();
        let mut structs = HashMap::new();
        for node in declarations(ast) {
            match node {
                AstNode::Function(function) => {
                    let mut types = function.param_types.clone();
                    types.resize(function.params.len(), None);
                    params.insert(function.name.clone(), types);
                    returns.insert(function.name.clone(), function.return_type.clone());
                }
                AstNode::StructDeclaration(structure) => {
                    let mut types = structure.field_types.clone();
                    types.resize(structure.fields.len(), None);
                    structs.insert(
                        structure.name.clone(),
                        structure.fields.iter().cloned().zip(types).collect(),
                    );
                }
                _ => {}
            }
        }
        Self {
            params,
            returns,
            structs,
            enums,
            scopes: Vec::new(),
            current_function: String::new(),
        }
    }

    fn lower(mut self, ast: &mut Ast) -> Result<(), String> {
        for node in &mut ast.body {
            let AstNode::Function(function) = node else {
                continue;
            };
            self.current_function = function.name.clone();
            let types = self.params[&function.name].clone();
            self.scopes = vec![function
                .params
                .iter()
                .cloned()
                .zip(types)
                .map(|(name, annotation)| {
                    (
                        name,
                        Binding {
                            annotation,
                            storage: Storage::Fixed,
                        },
                    )
                })
                .collect()];
            self.block(&mut function.body)?;
        }

        // A named choice is its position in the list. Every use was checked above, so its type
        // can now be written as the number both engines already carry.
        let numbers = self
            .enums
            .keys()
            .map(|symbol| (symbol.clone(), "i32".to_string()))
            .collect::<HashMap<_, _>>();
        ast.body
            .retain(|node| !matches!(node, AstNode::EnumDeclaration(_)));
        if !numbers.is_empty() {
            for node in &mut ast.body {
                erase_choice_types(node, &numbers);
            }
        }
        Ok(())
    }

    fn block(&mut self, body: &mut [AstNode]) -> Result<(), String> {
        self.scopes.push(HashMap::new());
        for node in body {
            self.statement(node)?;
        }
        self.scopes.pop();
        Ok(())
    }

    fn declare(&mut self, name: &str, annotation: Option<String>, storage: Storage) {
        if let Some(scope) = self.scopes.last_mut() {
            scope.insert(
                name.to_string(),
                Binding {
                    annotation,
                    storage,
                },
            );
        }
    }

    fn statement(&mut self, node: &mut AstNode) -> Result<(), String> {
        match node {
            AstNode::VariableDeclaration(variable) => {
                let inferred = self.type_of(&variable.value);
                let annotation = variable.type_annotation.clone().or(inferred);
                self.value(&mut variable.value, annotation.as_deref())?;
                let storage = if variable.mutable {
                    Storage::Changeable
                } else {
                    Storage::Fixed
                };
                self.declare(&variable.name, annotation.clone(), storage);
                let Some(annotation) = annotation else {
                    return Ok(());
                };
                if self.structs.contains_key(&annotation) && !variable.mutable {
                    let value = std::mem::replace(
                        &mut variable.value,
                        Box::new(AstNode::Null(crate::ast::NullLiteral { loc: None })),
                    );
                    *node = AstNode::StackSlotDeclaration(StackSlotDeclarationNode {
                        name: variable.name.clone(),
                        type_annotation: annotation,
                        value,
                        loc: variable.loc.clone(),
                    });
                } else {
                    variable.type_annotation = Some(annotation);
                }
                Ok(())
            }
            AstNode::StackSlotDeclaration(slot) => {
                let annotation = slot.type_annotation.clone();
                self.value(&mut slot.value, Some(&annotation))?;
                self.declare(&slot.name, Some(annotation), Storage::Changeable);
                Ok(())
            }
            AstNode::Return(ret) => {
                let expected = self.returns[&self.current_function].clone();
                match &mut ret.argument {
                    Some(argument) => self.value(argument, expected.as_deref()),
                    None => Ok(()),
                }
            }
            AstNode::Assignment(assignment) => {
                let expected = self.type_of(&assignment.target);
                self.value(&mut assignment.value, expected.as_deref())
            }
            AstNode::If(if_node) => {
                self.value(&mut if_node.test, Some("bool"))?;
                self.block(&mut if_node.consequent)?;
                match &mut if_node.alternate {
                    Some(alternate) => self.block(alternate),
                    None => Ok(()),
                }
            }
            AstNode::While(while_node) => {
                self.value(&mut while_node.test, Some("bool"))?;
                self.block(&mut while_node.body)
            }
            AstNode::LexicalScope(scope) => self.block(&mut scope.body),
            AstNode::CallExpression(call) => self.call(call),
            _ => Ok(()),
        }
    }

    /// Lower an expression whose value is used where `expected` is wanted.
    fn value(&mut self, node: &mut AstNode, expected: Option<&str>) -> Result<(), String> {
        self.require_same_choice(node, expected)?;
        match node {
            AstNode::Identifier(identifier) => {
                if let Some((symbol, member)) = identifier.name.split_once(CHOICE_SEPARATOR) {
                    let position = self.enums[symbol]
                        .iter()
                        .position(|candidate| candidate == member)
                        .ok_or_else(|| format!("internal choice lookup failed for `{member}`"))?;
                    *node = number(position);
                    return Ok(());
                }
                let Some(binding) = self.binding(&identifier.name) else {
                    return Ok(());
                };
                if binding.storage == Storage::Fixed {
                    if let Some(annotation) = binding.annotation.clone() {
                        if self.structs.contains_key(&annotation) {
                            let path = AstNode::Identifier(identifier.clone());
                            *node = self.copy_record(&annotation, path);
                        }
                    }
                }
                Ok(())
            }
            AstNode::MemberExpression(member) => {
                if member.computed {
                    self.value(&mut member.property, Some("i32"))?;
                    let readable = self
                        .type_of(&member.object)
                        .is_some_and(|annotation| annotation.starts_with("&"));
                    if readable {
                        *node = load(node.clone());
                    }
                    return Ok(());
                }
                if matches!(member.object.as_ref(), AstNode::CallExpression(_))
                    && self.type_of(&member.object).is_some()
                {
                    return Err(format!(
                        "in `{}`, a field is read straight from a call; put the call's result in a `let` first",
                        self.current_function
                    ));
                }
                let Some(annotation) = self.type_of(&AstNode::MemberExpression(member.clone()))
                else {
                    return Ok(());
                };
                *node = if self.structs.contains_key(&annotation) {
                    self.copy_record(&annotation, node.clone())
                } else {
                    load(node.clone())
                };
                Ok(())
            }
            AstNode::CallExpression(call) => self.call(call),
            AstNode::UnaryExpression(unary) if matches!(unary.operator.as_str(), "!" | "-") => {
                let expected = (unary.operator == "!").then_some("bool");
                self.value(&mut unary.argument, expected)
            }
            AstNode::BinaryExpression(binary) => {
                let left = self.type_of(&binary.left);
                let right = self.type_of(&binary.right);
                let left_choice = self.as_choice(left.as_deref());
                let right_choice = self.as_choice(right.as_deref());
                if left_choice.is_some() || right_choice.is_some() {
                    if !matches!(binary.operator.as_str(), "==" | "!=") {
                        return Err(format!(
                            "in `{}`, `{}` is used on a named choice; only `==` and `!=` work on choices",
                            self.current_function, binary.operator
                        ));
                    }
                    if left_choice != right_choice {
                        return Err(format!(
                            "in `{}`, `{}` compares two different things: {} and {}",
                            self.current_function,
                            binary.operator,
                            self.describe(left.as_deref()),
                            self.describe(right.as_deref())
                        ));
                    }
                }
                self.value(&mut binary.left, left.as_deref())?;
                self.value(&mut binary.right, right.as_deref())
            }
            _ => Ok(()),
        }
    }

    fn call(&mut self, call: &mut CallExpression) -> Result<(), String> {
        let AstNode::Identifier(callee) = call.callee.as_ref() else {
            return Ok(());
        };
        let name = callee.name.clone();
        match name.as_str() {
            // The explicit storage forms name a place, not a value. Only an index inside the
            // place, or the value being stored, is an ordinary expression.
            "load" | "store" | "move" | "drop" => {
                let stored = call.arguments.first().and_then(|place| self.type_of(place));
                for (index, argument) in call.arguments.iter_mut().enumerate() {
                    if name == "store" && index > 0 {
                        self.value(argument, stored.as_deref())?;
                    } else {
                        self.place(argument)?;
                    }
                }
                Ok(())
            }
            // These ask about the field itself, so loading it first would read the value.
            _ if self.is_state_query(&name) => {
                for argument in &mut call.arguments {
                    self.place(argument)?;
                }
                Ok(())
            }
            _ => {
                let expected = if let Some(fields) = self.structs.get(&name) {
                    fields.iter().map(|(_, field)| field.clone()).collect()
                } else {
                    self.params.get(&name).cloned().unwrap_or_default()
                };
                for (index, argument) in call.arguments.iter_mut().enumerate() {
                    let expected = expected.get(index).cloned().flatten();
                    if expected
                        .as_deref()
                        .is_some_and(|annotation| annotation.starts_with('&'))
                    {
                        self.place(argument)?;
                    } else {
                        self.value(argument, expected.as_deref())?;
                    }
                }
                Ok(())
            }
        }
    }

    /// `isKnown` or `unknownReason`, unless the program uses that name for something of its own.
    fn is_state_query(&self, name: &str) -> bool {
        UNKNOWN_STATE_QUERIES.contains(&name)
            && !self.params.contains_key(name)
            && !self.structs.contains_key(name)
            && self.binding(name).is_none()
    }

    fn place(&mut self, node: &mut AstNode) -> Result<(), String> {
        match node {
            AstNode::MemberExpression(member) => {
                if member.computed {
                    self.value(&mut member.property, Some("i32"))?;
                }
                self.place(&mut member.object)
            }
            AstNode::UnaryExpression(unary) => self.place(&mut unary.argument),
            _ => Ok(()),
        }
    }

    /// A record has only fixed-size fields, so a copy is the same record built field by field.
    fn copy_record(&self, layout: &str, path: AstNode) -> AstNode {
        let arguments = self.structs[layout]
            .iter()
            .map(|(field, annotation)| {
                let member = AstNode::MemberExpression(MemberExpression {
                    object: Box::new(path.clone()),
                    property: Box::new(identifier(field)),
                    computed: false,
                    loc: None,
                });
                match annotation {
                    Some(annotation) if self.structs.contains_key(annotation) => {
                        self.copy_record(annotation, member)
                    }
                    _ => load(member),
                }
            })
            .collect();
        AstNode::CallExpression(CallExpression {
            callee: Box::new(identifier(layout)),
            arguments,
            loc: None,
        })
    }

    fn binding(&self, name: &str) -> Option<&Binding> {
        self.scopes.iter().rev().find_map(|scope| scope.get(name))
    }

    fn as_choice<'a>(&self, annotation: Option<&'a str>) -> Option<&'a str> {
        annotation.filter(|annotation| self.enums.contains_key(*annotation))
    }

    fn describe(&self, annotation: Option<&str>) -> String {
        match annotation {
            Some(annotation) => format!("`{annotation}`"),
            None => "a value that is not a named choice".to_string(),
        }
    }

    /// A choice may only go where the same choice is expected, and nothing else may go there.
    fn require_same_choice(&self, node: &AstNode, expected: Option<&str>) -> Result<(), String> {
        let actual = self.type_of(node);
        let wanted = self.as_choice(expected);
        let given = self.as_choice(actual.as_deref());
        if wanted == given || (expected.is_none() && wanted.is_none()) {
            return Ok(());
        }
        Err(format!(
            "in `{}`, {} is used where {} is expected",
            self.current_function,
            self.describe(actual.as_deref()),
            self.describe(expected)
        ))
    }

    fn type_of(&self, node: &AstNode) -> Option<String> {
        match node {
            AstNode::Identifier(identifier) => {
                if let Some((symbol, _)) = identifier.name.split_once(CHOICE_SEPARATOR) {
                    return Some(symbol.to_string());
                }
                self.binding(&identifier.name)?.annotation.clone()
            }
            AstNode::Boolean(_) => Some("bool".to_string()),
            AstNode::String(_) => Some("string".to_string()),
            AstNode::CallExpression(call) => {
                let AstNode::Identifier(callee) = call.callee.as_ref() else {
                    return None;
                };
                match callee.name.as_str() {
                    "load" | "move" => self.type_of(call.arguments.first()?),
                    "isKnown" if self.is_state_query("isKnown") => Some("bool".to_string()),
                    "unknownReason" if self.is_state_query("unknownReason") => {
                        Some("i32".to_string())
                    }
                    name if self.structs.contains_key(name) => Some(name.to_string()),
                    name => self.returns.get(name)?.clone(),
                }
            }
            AstNode::MemberExpression(member) => {
                let base = self.type_of(&member.object)?;
                let base = base
                    .trim_start_matches('&')
                    .trim_start()
                    .trim_start_matches("mut ")
                    .trim();
                if member.computed {
                    let element = base.strip_prefix('[')?.strip_suffix(']')?;
                    return Some(element.split(';').next()?.trim().to_string());
                }
                let AstNode::Identifier(property) = member.property.as_ref() else {
                    return None;
                };
                self.structs
                    .get(base)?
                    .iter()
                    .find(|(field, _)| *field == property.name)?
                    .1
                    .clone()
            }
            AstNode::UnaryExpression(unary) => match unary.operator.as_str() {
                "!" => Some("bool".to_string()),
                "-" => self.type_of(&unary.argument),
                "&" => Some(format!("&{}", self.type_of(&unary.argument)?)),
                "&mut" => Some(format!("&mut {}", self.type_of(&unary.argument)?)),
                _ => None,
            },
            AstNode::BinaryExpression(binary) => match binary.operator.as_str() {
                "&&" | "||" | "==" | "!=" | "<" | "<=" | ">" | ">=" => Some("bool".to_string()),
                _ => self
                    .type_of(&binary.left)
                    .or_else(|| self.type_of(&binary.right)),
            },
            _ => None,
        }
    }
}

fn identifier(name: &str) -> AstNode {
    AstNode::Identifier(IdentifierNode {
        name: name.to_string(),
        loc: None,
    })
}

fn number(value: usize) -> AstNode {
    AstNode::Number(NumberLiteral {
        value: value as f64,
        raw: value.to_string(),
        loc: None,
    })
}

fn load(place: AstNode) -> AstNode {
    AstNode::CallExpression(CallExpression {
        callee: Box::new(identifier("load")),
        arguments: vec![place],
        loc: None,
    })
}

fn erase_choice_types(node: &mut AstNode, numbers: &HashMap<String, String>) {
    let erase =
        |annotation: &mut String| *annotation = rewrite_type_annotation(annotation, numbers);
    match node {
        AstNode::Function(function) => {
            function.param_types.iter_mut().flatten().for_each(erase);
            function.return_type.iter_mut().for_each(erase);
        }
        AstNode::StructDeclaration(structure) => {
            structure.field_types.iter_mut().flatten().for_each(erase);
        }
        AstNode::VariableDeclaration(variable) => {
            variable.type_annotation.iter_mut().for_each(erase);
        }
        AstNode::StackSlotDeclaration(slot) => erase(&mut slot.type_annotation),
        _ => {}
    }
    for child in policy_children_mut(node) {
        erase_choice_types(child, numbers);
    }
}

/// What a host asks for: the entry file, every source it has read so far, and the functions to
/// compile. An empty `functions` only describes the file.
#[derive(Debug, Deserialize)]
struct ProjectRequest {
    entry: String,
    sources: BTreeMap<String, String>,
    #[serde(default)]
    functions: Vec<String>,
}

/// Answer one [`ProjectRequest`] in JSON. The reply holds exactly one of:
///
/// - `needs`: a module the host must read and add to `sources`
/// - `error`: why the file cannot run at all
/// - `functions`, `skipped` and `programs`: the file's shape and one program per function asked
///   for, each with `bytecode` or its own `error`
pub(crate) fn compile_hs_project_json(request: &str) -> String {
    let reply = match serde_json::from_str::<ProjectRequest>(request) {
        Ok(request) => answer(&request),
        Err(error) => serde_json::json!({
            "error": { "message": format!("malformed project request: {error}") }
        }),
    };
    reply.to_string()
}

fn answer(request: &ProjectRequest) -> Value {
    let project = load_from_sources(&request.entry, &request.sources)
        .and_then(|modules| lower_project(&request.entry, modules));
    let project = match project {
        Ok(project) => project,
        Err(ProjectError::NeedsModule { path, importer }) => {
            return serde_json::json!({ "needs": { "path": path, "importer": importer } })
        }
        Err(ProjectError::Refused {
            message,
            path,
            line,
            column,
        }) => {
            return serde_json::json!({
                "error": { "message": message, "path": path, "line": line, "column": column }
            })
        }
    };
    let programs = request
        .functions
        .iter()
        .map(|function| {
            let compiled = project.select(function).and_then(|ast| {
                crate::uaal_emit::emit_uaal_bytecode_from(&ast, Some(function))
                    .map_err(|error| error.message)
            });
            match compiled {
                Ok(bytecode) => serde_json::json!({ "function": function, "bytecode": bytecode }),
                Err(message) => {
                    serde_json::json!({ "function": function, "error": { "message": message } })
                }
            }
        })
        .collect::<Vec<_>>();
    serde_json::json!({
        "functions": project.functions,
        "skipped": project.skipped,
        "programs": programs,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(sources: &[(&str, &str)], functions: &[&str]) -> Value {
        let request = serde_json::json!({
            "entry": sources[0].0,
            "sources": sources.iter().copied().collect::<BTreeMap<_, _>>(),
            "functions": functions,
        });
        serde_json::from_str(&compile_hs_project_json(&request.to_string())).expect("JSON reply")
    }

    fn error_of(reply: &Value) -> &str {
        reply
            .pointer("/programs/0/error/message")
            .or_else(|| reply.pointer("/error/message"))
            .and_then(Value::as_str)
            .unwrap_or_else(|| panic!("expected an error, got {reply}"))
    }

    #[test]
    fn refuses_a_bare_unknown_read_of_a_struct_imported_from_another_file() {
        let reply = ask(
            &[
                (
                    "main.hs",
                    r#"import { Sensor } from "./sensor.hs"
function peek(sensor: &Sensor): i32 { return load(sensor.reading) }
function main(): i32 { return 0 }"#,
                ),
                (
                    "sensor.hs",
                    "export struct Sensor { @unknown reading: i32 }",
                ),
            ],
            &["main"],
        );
        assert!(
            error_of(&reply).contains("reads `@unknown` struct field `reading` without a fallback"),
            "{reply}"
        );
    }

    #[test]
    fn refuses_a_state_query_by_name_instead_of_calling_it_a_bare_read() {
        for (query, body) in [
            (
                "isKnown",
                "if (isKnown(sensor.reading)) { return 1 } return 0",
            ),
            ("unknownReason", "return unknownReason(sensor.reading)"),
        ] {
            let source = format!(
                r#"struct Sensor {{ @unknown reading: i32 }}
function main(): i32 {{
  let sensor: Sensor = Sensor(3)
  {body}
}}"#
            );
            let reply = ask(&[("main.hs", &source)], &["main"]);
            let message = error_of(&reply);
            assert!(
                message.contains(&format!("`{query}`")) && message.contains("native compiler"),
                "{query}: {message}"
            );
            assert!(
                !message.contains("without a fallback"),
                "{query}: {message}"
            );
        }
    }

    #[test]
    fn a_program_may_still_use_its_own_is_known_on_ordinary_fields() {
        let reply = ask(
            &[(
                "main.hs",
                r#"struct Sensor { reading: i32 }
function isKnown(value: i32): bool { return value > 0 }
function main(): i32 {
  let sensor: Sensor = Sensor(3)
  if (isKnown(sensor.reading)) { return 1 }
  return 0
}"#,
            )],
            &["main"],
        );
        assert!(reply["programs"][0]["bytecode"].is_object(), "{reply}");
    }

    #[test]
    fn asks_for_each_module_it_has_not_been_given() {
        let entry = (
            "a.hs",
            r#"import { f } from "./lib/b.hs" function main(): i32 { return f() }"#,
        );
        let reply = ask(&[entry], &["main"]);
        assert_eq!(
            reply["needs"],
            serde_json::json!({ "path": "lib/b.hs", "importer": "a.hs" })
        );
        let reply = ask(
            &[entry, ("lib/b.hs", "export function f(): i32 { return 1 }")],
            &["main"],
        );
        assert!(reply["programs"][0]["bytecode"].is_object(), "{reply}");
    }

    #[test]
    fn refuses_cycles_escapes_and_private_names() {
        let cycle = ask(
            &[
                (
                    "a.hs",
                    r#"import { b } from "./b.hs" export function a(): i32 { return 1 }"#,
                ),
                (
                    "b.hs",
                    r#"import { a } from "./a.hs" export function b(): i32 { return 1 }"#,
                ),
            ],
            &[],
        );
        assert!(error_of(&cycle).contains("a.hs -> b.hs -> a.hs"));

        let escape = ask(
            &[(
                "a.hs",
                r#"import { b } from "../b.hs" function a(): i32 { return 1 }"#,
            )],
            &[],
        );
        assert!(error_of(&escape).contains("escapes the project folder"));

        let private = ask(
            &[
                (
                    "a.hs",
                    r#"import { R } from "./b.hs" function a(): i32 { return 1 }"#,
                ),
                ("b.hs", "struct R { x: i32 }"),
            ],
            &[],
        );
        assert!(error_of(&private).contains("write `export` in front of it"));
    }

    #[test]
    fn compiles_only_what_the_entry_function_reaches() {
        let source = r#"
            struct Note { text: string }
            function broken(): string { return "a" + "b" }
            function helper(): i32 { return 1 }
            function good(): i32 { return helper() }
            function bad(): string { return broken() }
        "#;
        let reply = ask(&[("a.hs", source)], &["good", "bad", "gone"]);
        assert!(reply["programs"][0]["bytecode"].is_object(), "{reply}");
        assert!(reply["programs"][1]["error"].is_object(), "{reply}");
        assert!(reply["programs"][2]["error"]["message"]
            .as_str()
            .is_some_and(|message| message.contains("not declared")));
    }

    #[test]
    fn describes_functions_and_skipped_parts() {
        let reply = ask(
            &[(
                "a.hs",
                "state_machine Heat { initial: \"idle\" }\nexport function test_a(n: i32): bool { return true }",
            )],
            &[],
        );
        assert_eq!(
            reply["skipped"],
            serde_json::json!([{ "path": "a.hs", "kind": "StateMachine", "name": "Heat", "line": 1 }])
        );
        assert_eq!(
            reply["functions"],
            serde_json::json!([
                { "name": "test_a", "exported": true, "params": 1, "returnType": "bool", "line": 2 }
            ])
        );
    }

    #[test]
    fn two_files_may_each_have_a_choice_with_the_same_name() {
        let reply = ask(
            &[
                (
                    "a.hs",
                    r#"import { g } from "./b.hs"
                       enum A { Off, On }
                       function f(): A { return On }
                       function main(): bool { return f() == On && g() }"#,
                ),
                (
                    "b.hs",
                    "enum B { On, Off } function h(): B { return On } export function g(): bool { return h() == On }",
                ),
            ],
            &["main"],
        );
        assert!(reply["programs"][0]["bytecode"].is_object(), "{reply}");
    }

    #[test]
    fn malformed_requests_are_answered_not_panicked() {
        assert!(compile_hs_project_json("{").contains("malformed project request"));
    }
}

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

use serde::Serialize;

use holoscript_wasm::hs_project::{lower_project, CheckReturn, ProjectError, RunnableProject};

use crate::{compile_ast_executable, project, NativeCompileError, NativeCompileOptions};

pub const HOLOTEST_FILE_SUFFIX: &str = ".test.hs";
pub const DEFAULT_HOLOTEST_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone)]
pub struct HoloTestRunOptions {
    pub timeout: Duration,
    pub keep_artifacts: bool,
}

impl Default for HoloTestRunOptions {
    fn default() -> Self {
        Self {
            timeout: DEFAULT_HOLOTEST_TIMEOUT,
            keep_artifacts: false,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct HoloTestCaseResult {
    pub name: String,
    pub source: PathBuf,
    pub status: HoloTestStatus,
    pub exit_code: Option<i32>,
    pub duration_ms: u128,
    pub diagnostic: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum HoloTestStatus {
    Passed,
    Failed,
    CompileError,
    TimedOut,
}

#[derive(Debug, Clone, Serialize)]
pub struct HoloTestReport {
    pub schema: &'static str,
    pub root: PathBuf,
    pub timeout_ms: u128,
    pub cases: Vec<HoloTestCaseResult>,
}

impl HoloTestReport {
    pub fn passed(&self) -> usize {
        self.cases
            .iter()
            .filter(|case| case.status == HoloTestStatus::Passed)
            .count()
    }

    pub fn failed(&self) -> usize {
        self.cases.len() - self.passed()
    }

    pub fn succeeded(&self) -> bool {
        !self.cases.is_empty() && self.failed() == 0
    }
}

/// Finds source-authored native tests. A test is an `.test.hs` file whose `main`
/// returns zero on success; non-zero exit codes are test failures.
pub fn discover_tests(root: &Path, filter: Option<&str>) -> io::Result<Vec<PathBuf>> {
    let mut tests = Vec::new();
    discover_tests_recursive(root, filter, &mut tests)?;
    tests.sort();
    Ok(tests)
}

fn discover_tests_recursive(
    root: &Path,
    filter: Option<&str>,
    tests: &mut Vec<PathBuf>,
) -> io::Result<()> {
    for entry in fs::read_dir(root)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_dir() {
            discover_tests_recursive(&path, filter, tests)?;
            continue;
        }
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            continue;
        };
        if !name.ends_with(HOLOTEST_FILE_SUFFIX)
            || filter.is_some_and(|value| !name.contains(value))
        {
            continue;
        }
        tests.push(path);
    }
    Ok(())
}

pub fn run_tests(
    root: &Path,
    filter: Option<&str>,
    options: &NativeCompileOptions,
    keep_artifacts: bool,
) -> io::Result<HoloTestReport> {
    run_tests_with_options(
        root,
        filter,
        options,
        &HoloTestRunOptions {
            keep_artifacts,
            ..HoloTestRunOptions::default()
        },
    )
}

pub fn run_tests_with_options(
    root: &Path,
    filter: Option<&str>,
    options: &NativeCompileOptions,
    run_options: &HoloTestRunOptions,
) -> io::Result<HoloTestReport> {
    let root = fs::canonicalize(root)?;
    let tests = discover_tests(&root, filter)?;
    let artifact_root = std::env::temp_dir().join(format!(
        "holotest-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    ));
    fs::create_dir_all(&artifact_root)?;

    let mut cases = Vec::with_capacity(tests.len());
    for (source_index, source) in tests.iter().enumerate() {
        let source_name = source
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("unnamed.test.hs");
        let project = match load_test_project(source) {
            Ok(project) => project,
            Err(error) => {
                cases.push(compile_error(source_name.to_owned(), source, &error));
                continue;
            }
        };

        for (case_index, check) in checks_in(&project).into_iter().enumerate() {
            let name = if check.is_main {
                source_name.to_owned()
            } else {
                format!("{source_name}::{}", check.function)
            };
            let executable = artifact_root.join(format!(
                "case-{source_index}-{case_index}{}",
                std::env::consts::EXE_SUFFIX
            ));
            let compiled = project
                .check_program(&check.function, check.returns)
                .map_err(NativeCompileError::new)
                .and_then(|ast| compile_ast_executable(ast, &executable, options));
            let result = match compiled {
                Ok(_) => match execute_case(&executable, run_options.timeout) {
                    Ok(CaseExecution::Completed { status, duration }) if status.success() => {
                        HoloTestCaseResult {
                            name,
                            source: source.clone(),
                            status: HoloTestStatus::Passed,
                            exit_code: status.code(),
                            duration_ms: duration.as_millis(),
                            diagnostic: None,
                        }
                    }
                    Ok(CaseExecution::Completed { status, duration }) => HoloTestCaseResult {
                        name,
                        source: source.clone(),
                        status: HoloTestStatus::Failed,
                        exit_code: status.code(),
                        duration_ms: duration.as_millis(),
                        diagnostic: Some(if status.code().is_some() {
                            "the check did not hold".to_string()
                        } else {
                            "the check was stopped before it finished, as by a division by zero"
                                .to_string()
                        }),
                    },
                    Ok(CaseExecution::TimedOut { duration }) => HoloTestCaseResult {
                        name,
                        source: source.clone(),
                        status: HoloTestStatus::TimedOut,
                        exit_code: None,
                        duration_ms: duration.as_millis(),
                        diagnostic: Some(format!(
                            "test exceeded {} ms timeout",
                            run_options.timeout.as_millis()
                        )),
                    },
                    Err(error) => HoloTestCaseResult {
                        name,
                        source: source.clone(),
                        status: HoloTestStatus::Failed,
                        exit_code: None,
                        duration_ms: 0,
                        diagnostic: Some(format!("failed to execute test: {error}")),
                    },
                },
                Err(error) => compile_error(name, source, &error),
            };
            cases.push(result);
        }
    }

    if !run_options.keep_artifacts {
        fs::remove_dir_all(&artifact_root)?;
    }
    Ok(HoloTestReport {
        schema: "holoscript.holotest.v1",
        root,
        timeout_ms: run_options.timeout.as_millis(),
        cases,
    })
}

pub fn render_junit(report: &HoloTestReport) -> String {
    let mut xml = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<testsuite name=\"HoloTest\" tests=\"{}\" failures=\"{}\">\n",
        report.cases.len(), report.failed()
    );
    for case in &report.cases {
        xml.push_str(&format!(
            "  <testcase name=\"{}\" time=\"{}\">",
            xml_escape(&case.name),
            case.duration_ms as f64 / 1000.0
        ));
        if case.status != HoloTestStatus::Passed {
            xml.push_str(&format!(
                "<failure type=\"{}\" message=\"{}\" />",
                format!("{:?}", case.status).to_lowercase(),
                xml_escape(case.diagnostic.as_deref().unwrap_or("test failed"))
            ));
        }
        xml.push_str("</testcase>\n");
    }
    xml.push_str("</testsuite>\n");
    xml
}

fn xml_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

enum CaseExecution {
    Completed {
        status: std::process::ExitStatus,
        duration: Duration,
    },
    TimedOut {
        duration: Duration,
    },
}

fn execute_case(executable: &Path, timeout: Duration) -> io::Result<CaseExecution> {
    let start = Instant::now();
    let mut child = Command::new(executable).spawn()?;
    loop {
        if let Some(status) = child.try_wait()? {
            return Ok(CaseExecution::Completed {
                status,
                duration: start.elapsed(),
            });
        }
        if start.elapsed() >= timeout {
            child.kill()?;
            child.wait()?;
            return Ok(CaseExecution::TimedOut {
                duration: start.elapsed(),
            });
        }
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn compile_error(name: String, source: &Path, error: &NativeCompileError) -> HoloTestCaseResult {
    HoloTestCaseResult {
        name,
        source: source.to_path_buf(),
        status: HoloTestStatus::CompileError,
        exit_code: None,
        duration_ms: 0,
        diagnostic: Some(error.to_string()),
    }
}

/// Load a test file with its imports, in the same explicit forms the portable engine runs.
fn load_test_project(source: &Path) -> Result<RunnableProject, NativeCompileError> {
    let (entry, modules) = project::load_project_modules(source)?;
    lower_project(&entry, modules).map_err(|error| {
        NativeCompileError::new(match error {
            ProjectError::Refused { message, path, .. } => format!("{path}: {message}"),
            ProjectError::NeedsModule { path, importer } => {
                format!("{importer} imports {path}, which was not found")
            }
        })
    })
}

struct Check {
    function: String,
    returns: CheckReturn,
    /// The file has no `test_*` functions, so its `main` is the one check.
    is_main: bool,
}

/// The checks a file declares, taken from the parsed file so that one inside a comment is not
/// mistaken for a real one.
fn checks_in(project: &RunnableProject) -> Vec<Check> {
    let mut checks = project
        .functions
        .iter()
        .filter_map(|function| {
            Some(Check {
                function: function.name.clone(),
                returns: function.check_return()?,
                is_main: false,
            })
        })
        .collect::<Vec<_>>();
    checks.sort_by(|left, right| left.function.cmp(&right.function));
    if checks.is_empty() {
        // Without a usable `main` this check fails to compile, which reports the file as an error.
        checks.push(Check {
            function: "main".to_string(),
            returns: CheckReturn::I32,
            is_main: true,
        });
    }
    checks
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovers_only_native_holotest_sources_in_stable_order() {
        let root = std::env::temp_dir().join(format!("holotest-discovery-{}", std::process::id()));
        let nested = root.join("nested");
        fs::create_dir_all(&nested).expect("create test root");
        fs::write(root.join("z.test.hs"), "function main(): i32 { return 0 }").expect("write test");
        fs::write(
            nested.join("a.test.hs"),
            "function main(): i32 { return 0 }",
        )
        .expect("write test");
        fs::write(root.join("ignored.hs"), "function main(): i32 { return 0 }")
            .expect("write source");

        let tests = discover_tests(&root, None).expect("discover tests");
        let names: Vec<_> = tests
            .iter()
            .map(|path| path.file_name().and_then(|name| name.to_str()).unwrap())
            .collect();
        assert_eq!(names, vec!["a.test.hs", "z.test.hs"]);
        assert_eq!(
            discover_tests(&root, Some("z"))
                .expect("filter tests")
                .len(),
            1
        );
        fs::remove_dir_all(root).expect("remove test root");
    }

    #[test]
    fn executes_source_authored_pass_and_failure_cases() {
        let root = std::env::temp_dir().join(format!("holotest-execution-{}", std::process::id()));
        fs::create_dir_all(&root).expect("create test root");
        fs::write(
            root.join("pass.test.hs"),
            "function main(): i32 { return 0 }",
        )
        .expect("write passing test");
        fs::write(
            root.join("fail.test.hs"),
            "function main(): i32 { return 1 }",
        )
        .expect("write failing test");

        let report = run_tests(&root, None, &NativeCompileOptions::host(), false)
            .expect("run native source tests");
        assert_eq!(report.passed(), 1);
        assert_eq!(report.failed(), 1);
        assert_eq!(report.cases[0].status, HoloTestStatus::Failed);
        assert_eq!(report.cases[1].status, HoloTestStatus::Passed);
        fs::remove_dir_all(root).expect("remove test root");
    }

    #[test]
    fn executes_exported_test_functions_without_a_handwritten_main() {
        let root = std::env::temp_dir().join(format!("holotest-functions-{}", std::process::id()));
        fs::create_dir_all(&root).expect("create test root");
        fs::write(
            root.join("arithmetic.test.hs"),
            "export function add(left: i32, right: i32): i32 { return left + right }\nexport function test_adds(): bool { return add(2, 3) == 5 }\nexport function test_failure_is_reported(): bool { return false }",
        )
        .expect("write function tests");

        let report = run_tests(&root, None, &NativeCompileOptions::host(), false)
            .expect("run exported test functions");
        assert_eq!(report.passed(), 1);
        assert_eq!(report.failed(), 1);
        assert_eq!(report.cases[0].name, "arithmetic.test.hs::test_adds");
        assert_eq!(report.cases[1].status, HoloTestStatus::Failed);
        assert!(fs::read_dir(&root)
            .expect("read test root")
            .all(|entry| !entry
                .expect("read test entry")
                .file_name()
                .to_string_lossy()
                .starts_with(".holotest-harness-")));
        fs::remove_dir_all(root).expect("remove test root");
    }

    #[test]
    fn a_check_passes_only_by_returning_true_or_zero() {
        let root = std::env::temp_dir().join(format!("holotest-verdict-{}", std::process::id()));
        fs::create_dir_all(&root).expect("create test root");
        fs::write(
            root.join("main.test.hs"),
            "function main(): i32 { return 256 }",
        )
        .expect("write main test");
        fs::write(
            root.join("verdict.test.hs"),
            "// export function test_line_comment(): bool { return false }\n\
             /* export function test_block_comment(): bool { return false } */\n\
             export function test_one_byte_overflow(): i32 { return 256 }\n\
             export function test_zero(): i32 { return 0 }",
        )
        .expect("write verdict tests");

        let report = run_tests(&root, None, &NativeCompileOptions::host(), false)
            .expect("run verdict tests");
        let verdicts = report
            .cases
            .iter()
            .map(|case| (case.name.as_str(), case.status))
            .collect::<Vec<_>>();
        assert_eq!(
            verdicts,
            vec![
                ("main.test.hs", HoloTestStatus::Failed),
                (
                    "verdict.test.hs::test_one_byte_overflow",
                    HoloTestStatus::Failed
                ),
                ("verdict.test.hs::test_zero", HoloTestStatus::Passed),
            ]
        );
        fs::remove_dir_all(root).expect("remove test root");
    }

    #[test]
    fn kills_native_tests_that_exceed_the_timeout() {
        let root = std::env::temp_dir().join(format!("holotest-timeout-{}", std::process::id()));
        fs::create_dir_all(&root).expect("create test root");
        fs::write(
            root.join("hang.test.hs"),
            "function main(): i32 { while (true) { let value: i32 = 0 } return 0 }",
        )
        .expect("write hanging test");

        let report = run_tests_with_options(
            &root,
            None,
            &NativeCompileOptions::host(),
            &HoloTestRunOptions {
                timeout: Duration::from_millis(25),
                keep_artifacts: false,
            },
        )
        .expect("run bounded test");
        assert_eq!(report.cases.len(), 1);
        assert_eq!(report.cases[0].status, HoloTestStatus::TimedOut);
        fs::remove_dir_all(root).expect("remove test root");
    }

    #[test]
    fn checks_can_ask_whether_an_unknown_field_is_known() {
        let root = std::env::temp_dir().join(format!("holotest-unknown-{}", std::process::id()));
        fs::create_dir_all(&root).expect("create test root");
        fs::write(
            root.join("unknown.test.hs"),
            "struct Sensor { @unknown reading: i32 }\n\
             export function test_known(): bool { let sensor: Sensor = Sensor(known(7)) return isKnown(sensor.reading) }\n\
             export function test_not_known(): bool { let sensor: Sensor = Sensor(unknown(\"underdetermined\")) return isKnown(sensor.reading) }\n\
             export function test_reason(): bool { let sensor: Sensor = Sensor(known(7)) let reason = unknownReason(sensor.reading) return reason == 0 }\n",
        )
        .expect("write unknown-field tests");

        let report = run_tests(&root, None, &NativeCompileOptions::host(), false)
            .expect("run unknown-field tests");
        let verdicts = report
            .cases
            .iter()
            .map(|case| (case.name.as_str(), case.status, case.diagnostic.as_deref()))
            .collect::<Vec<_>>();
        assert_eq!(
            verdicts,
            vec![
                ("unknown.test.hs::test_known", HoloTestStatus::Passed, None),
                (
                    "unknown.test.hs::test_not_known",
                    HoloTestStatus::Failed,
                    Some("the check did not hold")
                ),
                ("unknown.test.hs::test_reason", HoloTestStatus::Passed, None),
            ]
        );
        fs::remove_dir_all(root).expect("remove test root");
    }

    #[test]
    fn renders_junit_with_failures_escaped() {
        let report = HoloTestReport {
            schema: "holoscript.holotest.v1",
            root: PathBuf::from("."),
            timeout_ms: 1,
            cases: vec![HoloTestCaseResult {
                name: "a<&".to_string(),
                source: PathBuf::from("a"),
                status: HoloTestStatus::Failed,
                exit_code: Some(1),
                duration_ms: 1,
                diagnostic: Some("x<&".to_string()),
            }],
        };
        let junit = render_junit(&report);
        assert!(junit.contains("tests=\"1\" failures=\"1\""));
        assert!(junit.contains("a&lt;&amp;"));
        assert!(junit.contains("x&lt;&amp;"));
    }
}

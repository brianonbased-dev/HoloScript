> Superseded by HoloScript Spec v0.1 (docs/spec/holoscript-spec-v0.1.md) where they disagree.

# Pipeline DSL Reference (`.hsplus` / `.holo`)

The Pipeline DSL is a declarative data-flow sub-language embedded inside
`.hsplus` and `.holo` files. It expresses ETL-style processing — sources feed records
through transforms, filters, branches, and validates, and out to sinks — without
writing imperative control flow.

The parser (`packages/core/src/parser/PipelineParser.ts`) understands a named
`pipeline` block at the top level of a file. The four block types
`transform`, `filter`, `branch`, and `validate` are also dispatched by the
`.hsplus` parser (`HoloScriptPlusParser.ts` line 1618) when they appear inside a
`.hsplus` module; they use a dedicated parser path for their non-standard body
syntax (mapping arrows, when-guards, constraint rules).

The compiler (`packages/core/src/parser/PipelineCompiler.ts`) targets Node.js
ES modules (their own timer for `schedule`, native `fetch` for HTTP). Additional
compilation targets (Python, Lambda, Cloudflare Worker, Docker, K8s CronJob)
are listed in the compiler header.

---

## Top-Level Structure

Every pipeline begins with a named `pipeline` block. The name may be a bare
identifier or a quoted string.

```hs
pipeline "InventorySync" {
  // Pipeline-level options
  schedule: "*/5 * * * *"   // cron expression
  timeout: 30s               // duration: <N>(s|m|h|d)
  retry: { max: 3, backoff: "exponential" }

  // Optional parameter block — interpolated at run time
  params {
    api_url: "${env.API_URL:-https://api.example.com}"
    top_n:   "${env.TOP_N:-5}"
  }

  // Blocks: source, merge, transform, filter, validate, branch, sink
  // (each described in detail below)
}
```

### Pipeline-level options

| Key        | Type          | Description                                                       |
| ---------- | ------------- | ----------------------------------------------------------------- |
| `schedule` | cron string   | When to run (e.g. `"*/5 * * * *"`, `"0 6 * * *"`)                 |
| `timeout`  | duration      | Maximum run time; format: `<N>s`, `<N>m`, `<N>h`, `<N>d`          |
| `retry`    | inline object | `{ max: <N>, backoff: "none" \| "linear" \| "exponential" }`      |
| `params`   | named block   | Key-value pairs expanded via `${params.key}` in subsequent blocks |

### When it runs

`schedule` has five parts: minute, hour, day of the month, month, weekday. `"0 3 * * *"` is every day at
3:00, `"*/5 * * * *"` every five minutes, `"0 9 * * mon-fri"` weekdays at 9:00. It goes by the clock and time
zone of the computer that runs it. If both a day and a weekday are given, either one is enough. Without a
`schedule`, or with `"manual"`, the pipeline runs once when it is started. A schedule that cannot be read, or
a day that never comes, is an error when the file is checked or compiled. So is a step that is never taken,
such as `*/90` minutes, which would only mean every hour.

`holoscript compile job.hs --target node -o job.mjs` makes a program that stays on and keeps the time:

| Command                | What it does                                                        |
| ---------------------- | ------------------------------------------------------------------- |
| `node job.mjs`         | Starts the timer. It does not run the pipeline before its time.     |
| `node job.mjs --once`  | Runs the pipeline once, now, and ends.                              |
| `node job.mjs --check` | Says whether all is well. It ends with 1 if not, and names what is. |
| `--state FILE`         | Keeps the record in this file, and not in `job.mjs.timer.json`.     |

The timer writes an `ALERT` line to its error output and to its record when a run was missed, failed or was
cut off, when the run before was still going, and when the clock went back or came right again. A run that would start more than
five minutes late counts as missed. It is reported and not made up for. The next good run clears the problem.

One timer runs at a time. After a crash the number of its process may belong to another program. Linux shows
that at once. On other systems a new timer then waits up to three minutes before it starts, and `--check` takes
up to ten seconds while the timer runs.

A timer that is off cannot report itself. Let another program on the same computer run `--check`. An alert is
not sent anywhere by itself.

`holoscript run job.hs` runs the pipeline once, now. The Python target runs on the same times through
APScheduler, and does not keep a record of missed runs.

### When a request fails

With `retry`, a request that fails is made again, up to `max` times. Without it, or with `max: 0`, one
failure ends the run.

- It is made again when no answer comes, when the answer breaks off, and for the answers 408, 425,
  429, and 500 and above. An answer such as 401 or 404 would be the same again, so it ends the run.
- Only that request is made again, not what went well before it.
- `backoff` is how long it waits: `none` not at all, `linear` 1, 2, 3 seconds, `exponential` 1, 2, 4, 8. It waits longer where the server asks for that (`Retry-After`), and never more than a minute.
- A request can reach the other side twice, when it was taken there and only the answer was lost.
  Where that does harm, have the receiver know a record that it already has.

`timeout` is for the whole run, with all that is tried again. What is under way then is ended, nothing
more is sent, and the run fails. A `timeout` in an `http` transform is for each try of that request.

---

## Block Types

A pipeline is required to have at least one `source` and at least one `sink`;
all other blocks are optional. Blocks may appear in any order — the compiler
canonicalises them as `sources → merges → transforms → filters → validates →
branches → sinks`.

### A step the program would leave out

A pipeline compiles only if its program would do every step. Otherwise the error names the step, and nothing
is made. So "completed" never stands for a step that was passed over. Refused are:

- a step with a name that no pipeline knows, such as `lock Files { … }`, and one that cannot be read;
- a step of a type the compiler has no code for;
- a `merge` with `dedup`, or with a `strategy` other than `"concat"`. No compiler has code for these yet.

`holoscript run` and `holoscript compile --target node` have code for the sources `rest`, `stream`,
`filesystem` and `list`, for field mappings and `http` transforms, and for the sinks `stdout`, `filesystem`,
`rest` and `webhook`. The Python target has the same without `http` transforms. The other types below need
the compiler in `packages/core/src/parser/PipelineCompiler.ts`.

A block without a name, such as `receipt { … }`, and a setting that is not read, such as `owner: "me"`, are
taken as notes. The check gives a warning for them.

---

### `source` — Pull records into the pipeline

Sources are the ingress points. The parser accepts multiple `source` blocks; at
run time they are executed in declaration order and their records are
concatenated into the pipeline's working set.

```hs
source POS {
  type: "rest"
  endpoint: "${env.POS_API_URL}/products"
  method: "GET"
  auth: { type: "bearer", token: "${env.POS_TOKEN}" }
  pagination: { type: "cursor", param: "after", limit: 100 }
}
```

**`type` values**

| Value          | Description                                                    |
| -------------- | -------------------------------------------------------------- |
| `"rest"`       | HTTP request — pairs with `endpoint`, `method`, `auth`         |
| `"webhook"`    | Alias for `rest`; semantically inbound HTTP                    |
| `"stream"`     | SSE / NDJSON / chunked-JSON endpoint — parsed line-by-line     |
| `"filesystem"` | Directory scan — pairs with `path`, `pattern`, `since`         |
| `"database"`   | PostgreSQL via `pg` — pairs with `connection`, `query`         |
| `"mcp"`        | HoloScript MCP tool call — pairs with `server`, `tool`, `args` |
| `"list"`       | Static inline array — pairs with `items: [...]`                |
| `"stdout"`     | No-op placeholder (testing)                                    |
| `"user_input"` | Interactive prompt (runtime-specific)                          |

**Common properties**

| Property                 | Description                                                                         |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `endpoint`               | URL; supports `${…}` interpolation                                                  |
| `method`                 | HTTP verb (default `"GET"`)                                                         |
| `path`                   | Filesystem path                                                                     |
| `pattern`                | Glob pattern for filesystem scan (e.g. `"*.md"`)                                    |
| `since`                  | Relative time cutoff for filesystem scan (e.g. `"24h"`)                             |
| `auth`                   | Inline object: `{ type: "bearer" \| "oauth2" \| "api_key" \| "basic", token: "…" }` |
| `pagination`             | `{ type: "cursor" \| "offset", param: "…", limit: <N> }`                            |
| `items`                  | Array literal for `type: "list"`                                                    |
| `output`                 | Variable name to bind the source response body for subsequent blocks                |
| `server`, `tool`, `args` | MCP source: server name or allowed URL (see below), tool name, argument object      |

**MCP source example**

```hs
source TargetLookup {
  type: "mcp"
  server: "bio-research"
  tool: "chembl__target_search"
  args: {
    gene_symbol: "${params.target_gene}"
    organism:    "${params.organism}"
    limit:       1
  }
  output: target_result
}
```

**Which servers an MCP stage may use**

A pipeline file may come from someone else, so it cannot choose where your
`HOLOSCRIPT_API_KEY` or your records go. An MCP source, transform or sink compiles
only if its `server` is:

- left out: the configured MCP server, which is `HOLOSCRIPT_MCP_URL`, or
  `https://mcp.holoscript.net` when that is not set;
- exactly `${env.HOLOSCRIPT_MCP_URL}` or `${env.HOLOSCRIPT_MCP_URL:-<url>}`, where
  `<url>` is `https://mcp.holoscript.net`;
- an `http` or `https` URL on the configured MCP server (same scheme, host and
  port);
- a plain server name such as `"bio-research"` (letters, digits, `-` and `_`).

A server on this machine is no exception. The MCP service on this machine can
trust any caller on `localhost`, so a pipeline file may not pick a `localhost`,
`127.0.0.1` or `[::1]` address or port: such a server compiles only when
`HOLOSCRIPT_MCP_URL` is set to that same address.

Anything else, including any other `${…}`, stops the compile with an error that
names the stage and the server. When the pipeline runs, the API key goes only to
the configured MCP server. A plain name is not an address, so a stage that has one
cannot send a request: the generated code stops with an error that names the stage
and the server, before it builds a request. To use a different MCP server, set
`HOLOSCRIPT_MCP_URL`.

**Filesystem source example**

```hs
source ResearchFiles {
  type: "filesystem"
  path: "${env.WORKSPACE}/research/"
  pattern: "*.md"
  since: "24h"
}
```

---

### `merge` — Combine multiple sources

`merge` joins the records from two or more named sources into a single stream.

```hs
merge AllMentions {
  from: [Twitter, Moltbook]
  dedup: { key: "content_hash", window: "24h" }
  strategy: "concat"    // "concat" | "zip" | "latest" (optional)
}
```

| Property   | Description                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| `from`     | Array of source or merge names to combine                                                                      |
| `dedup`    | Optional: `{ key: "<field>", window: "<duration>" }` — drop records whose `key` field was seen within `window` |
| `strategy` | `"concat"` (default) / `"zip"` / `"latest"`                                                                    |

---

### `transform` — Map and reshape records

`transform` blocks reshape each record passing through the pipeline. There are
two distinct syntaxes depending on the transform type.

#### Field-mapping transform (arrow syntax)

When the body contains arrow (`->`) statements, the block is interpreted as a
`type: "field_mapping"` transform. Each line maps one field to another, with
optional chained transform operations separated by `:`.

```hs
transform MapFields {
  sku       -> productId
  qty       -> stock
  unit_cost -> costCents : multiply(100)
  name      -> displayName : trim() : titleCase()
  category  -> tags : split(",") : trim()
  updated   -> lastSync : toISO()
}
```

Syntax of a mapping line:

```
<source-path> -> <dest-path> : <op>() : <op>()  // ops are chained with :
```

Paths may be dotted (`hit.molecule_chembl_id`) and may carry an array-unwrap
suffix (`entries[]`) to spread an array into individual records:

```hs
transform Flatten {
  entries[] -> entry   // spreads each element of `entries` into a separate record
}
```

A literal array may appear on the left-hand side:

```hs
transform BuildBindingSite {
  [790, 797, 858] -> binding.residues
}
```

A number in brackets reaches into a list, from 0: `results[0].id -> id`.

Names and quoted texts may be joined with `+` on the left-hand side. If one of the names is
missing in a record, so is the joined text:

```hs
transform BuildBindingSite {
  target.chembl_id + "-" + drug.chembl_id -> binding.id
}
```

#### Typed transform (property syntax)

When `type:` is present, the block uses the standard property syntax.

```hs
transform Classify {
  type: "llm"
  model: "${env.LLM_MODEL}"
  prompt: "Classify this mention as: question, feedback, bug_report, praise, spam"
  input: content
  output: category
}
```

**`type` values for typed transforms**

| Value             | Description                                                      |
| ----------------- | ---------------------------------------------------------------- |
| `"llm"`           | Call an LLM — pairs with `model`, `prompt`, `input`, `output`    |
| `"mcp"`           | Call an MCP tool — pairs with `server`, `tool`, `args`, `output` |
| `"http"`          | HTTP fetch — pairs with `url`, `method`, `timeout`, `output`     |
| `"field_mapping"` | Explicit; inferred automatically when mappings are present       |

**LLM transform properties**

| Property | Description                                           |
| -------- | ----------------------------------------------------- |
| `model`  | Model identifier (e.g. `"claude-sonnet-4-6"`)         |
| `prompt` | Prompt string; supports `\|` heredoc for multi-line   |
| `input`  | Field name from the current record to pass as content |
| `output` | Field name to write the response into                 |

Multi-line prompt with heredoc (`|`):

```hs
transform ExtractInsights {
  type: "llm"
  model: "claude-sonnet-4-6"
  prompt: |
    Extract wisdom (W), patterns (P), and gotchas (G) from this content.
    Return JSON array: [{type, id, content, confidence, domain, tags}]
    Only extract insights with confidence > 0.7.
  input: content
  output: entries
}
```

**HTTP transform properties**

| Property  | Description                                            |
| --------- | ------------------------------------------------------ |
| `url`     | URL; supports `${…}` interpolation                     |
| `method`  | HTTP verb                                              |
| `timeout` | Duration (e.g. `5s`)                                   |
| `output`  | Inline object mapping response fields to record fields |

```hs
transform HealthCheck {
  type: "http"
  method: "GET"
  url: "${item.url}"
  timeout: 5s
  output: {
    service: "${item.name}"
    status:  "${response.status}"
    ok:      "${response.json.status == 'healthy'}"
    latency: "${response.duration_ms}"
  }
}
```

**MCP transform properties**

| Property | Description                                                                                       |
| -------- | ------------------------------------------------------------------------------------------------- |
| `server` | MCP server name or allowed URL (see "Which servers an MCP stage may use")                         |
| `tool`   | Tool name                                                                                         |
| `args`   | Argument object (supports `${…}` interpolation)                                                   |
| `output` | Variable name to bind the tool response                                                           |
| `where`  | Post-call guard — records not matching are dropped (e.g. `existing.results[0].similarity < 0.85`) |

---

### `filter` — Drop records that do not match

`filter` keeps only records where the `where` expression is truthy. The
expression is a bare comparison or logical combination; field names are resolved
against the current record automatically.

```hs
filter StockChanged {
  where: stock != previous.stock
      || costCents != previous.costCents
}
```

```hs
filter NotSpam {
  where: category != "spam"
}
```

```hs
filter Unhealthy {
  where: ok == false || latency > 5000
}
```

The `where` value is a single property spanning as many lines as needed. This is all that a
condition may say:

| Written                         | What it is                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------- |
| `stock`, `a.b[0].c`             | What the record holds under that name. `.length` of a list or a text          |
| `5`, `-0.5`, `"text"`, `'text'` | A number, a text                                                              |
| `true`, `false`, `null`         | Yes, no, nothing                                                              |
| `==` `!=` `<` `<=` `>` `>=`     | Compare two of those. A text that is a number (`"5"`) is compared as a number |
| `&&` `\|\|` `!` `( )`           | And, or, not, and what belongs together                                       |

- A name that the record does not have is nothing: `missing == null` is true, and it is neither more
  nor less than any number. There is no `previous` yet, so `stock != previous.stock` keeps every record.
- Alone, a name is true unless it is missing, `false`, `0` or an empty text.
- A condition is never run as code. One that says anything else, such as `n + 1 > 2` or
  `items.any(…)`, is an error, and the pipeline does not run.

---

### `validate` — Assert field constraints, reject invalid records

`validate` declares per-field rules. Records that violate any rule are rejected
before reaching subsequent blocks or sinks. Each line inside the block is:

```
<field-path> : <rule>, <rule(arg)>, ...
```

```hs
validate Inventory {
  productId : required, string, minLength(3)
  stock     : required, integer, min(0)
  costCents : required, integer, min(0)
}
```

Dotted paths are supported:

```hs
validate DiseaseResolved {
  disease.efo_id : required, string, startsWith("EFO_")
  disease.type   : required, equals("disease")
}
```

Rules are arbitrary identifiers optionally followed by a single argument in
parentheses. The compiler emits them as runtime assertions; custom rule
implementations are registered at the execution layer.

---

### `branch` — Route records to different sinks

`branch` evaluates `when` conditions in declaration order and routes each record
to the first matching sink. A `default` route is the catch-all.

```hs
branch Route {
  when category == "bug_report" -> sink GitHub
  when category == "question"   -> sink KnowledgeBase
  default                       -> sink Dashboard
}
```

```hs
branch Severity {
  when consecutive >= 3 -> sink PagerDuty
  when consecutive >= 1 -> sink Slack
  default               -> sink Log
}
```

Syntax of a route line:

```
when <condition> -> sink <SinkName>
default          -> sink <SinkName>
```

The condition is a bare expression (same rules as `filter where`). The target
must name a `sink` block declared elsewhere in the same pipeline.

- A sink that a route names gets the records that are sent to it, in their order, and no others. If
  there are none, it is not asked to do anything; a file that is written anew is emptied.
- A sink that no route names gets every record.
- A record that fits no route of a `branch` without a `default` goes to no sink of it. The run says
  how many there were.
- With more than one `branch`, each sends all records. A sink that two of them name gets a record once.

---

### `sink` — Write records to a destination

Sinks are the egress points. Multiple sinks are allowed; when no `branch` is
present, all records flow to all sinks. With a `branch`, a sink gets the records that are routed to it.

```hs
sink Storefront {
  type: "rest"
  endpoint: "${env.STORE_API}/inventory"
  method: "PATCH"
  batch: { size: 50, parallel: 3 }
  on_error: { action: "log", continue: true }
}
```

**`type` values**

| Value          | Description                                                           |
| -------------- | --------------------------------------------------------------------- |
| `"rest"`       | HTTP POST/PATCH/PUT — pairs with `endpoint`, `method`, `auth`, `body` |
| `"webhook"`    | Alias for `rest` with a pre-built `body`                              |
| `"mcp"`        | HoloScript MCP tool call                                              |
| `"filesystem"` | Write to disk — pairs with `path`, `format`, `append`                 |
| `"database"`   | Write to PostgreSQL                                                   |
| `"stdout"`     | Print JSON to stdout (debugging)                                      |
| `"holo"`       | Emit a `.holo` composition file — pairs with `path`, `template`       |

**Common sink properties**

| Property                 | Description                                                                    |
| ------------------------ | ------------------------------------------------------------------------------ |
| `endpoint`               | URL for `rest` / `webhook`                                                     |
| `method`                 | HTTP verb (default `"POST"`)                                                   |
| `auth`                   | Same inline auth object as `source`                                            |
| `body`                   | Inline object; values support `${…}` interpolation                             |
| `batch`                  | `{ size: <N>, parallel: <N> }` — batch records before sending                  |
| `on_error`               | `{ action: "log" \| "retry" \| "dead_letter", continue: true \| false }`       |
| `path`                   | Filesystem path for `filesystem` / `holo` sink                                 |
| `format`                 | `"json"` / `"jsonl"` / `"csv"` for filesystem sink                             |
| `append`                 | `true` to append rather than overwrite                                         |
| `server`, `tool`, `args` | MCP sink — same as MCP source                                                  |
| `template`               | Multi-line `.holo` composition body for `type: "holo"` (supports heredoc `\|`) |
| `hash`                   | When set, the compiler attaches a SHA-256 hash of the emitted file             |

`on_error` is for when the sink fails, after all that is tried again. The failure is written to the
console with the name of the sink. With `continue: true` the next sink has its turn, otherwise the run
ends there. `action: "retry"` makes the request again as the pipeline's `retry` says, or three times
with `exponential` where it says nothing. `action: "dead_letter"` does not keep the records anywhere
yet, and says so.

**MCP sink example**

```hs
sink KnowledgeStore {
  type: "mcp"
  server: "mcp-orchestrator"
  tool: "knowledge_sync"
  args: {
    workspace_id: "ai-ecosystem"
    entries: "${batch}"
  }
  batch: { size: 20 }
}
```

**Chained sink (`then`)**

An MCP sink can chain a second sink in the `then` field to act on the tool's
response:

```hs
sink KnowledgeBase {
  type: "mcp"
  server: "holoscript-tools"
  tool: "absorb_query"
  args: { search: "${content}", limit: 3 }
  then: sink Reply {
    type: "rest"
    endpoint: "${source.reply_url}"
    method: "POST"
    body: { content: "${result.answer}" }
  }
}
```

**Holo composition sink**

```hs
sink HoloComposition {
  type: "holo"
  path: "output/${target.chembl_id}-${drug.chembl_id}.holo"
  template: |
    composition "Binding Scene" {
      object "Protein" {
        @protein_structure(uniprot: "${target.uniprot}")
      }
    }
  hash: true
}
```

---

## Interpolation

String values inside any pipeline block support `${…}` interpolation:

```
${env.VAR_NAME}            // environment variable
${env.VAR_NAME:-default}   // with fallback
${params.key}              // params block value
${field.path}              // current record field
${batch}                   // the full batch array (in sink args)
${now()}                   // current timestamp helper
${item.name}               // loop variable for list sources
${response.status}         // HTTP response field (http transform)
${source.reply_url}        // source metadata (in chained sinks)
```

### Environment reads must be allowed at run time

A pipeline file can come from someone else, so it may not read any environment
variable it likes. When you run a compiled pipeline, you name the variables it is
allowed to read:

```
holoscript run inventory-sync.hsplus --allow-env POS_API_URL --allow-env STORE_API
```

`--allow-env` is repeatable. For non-interactive runs, set a comma-separated list
instead:

```
HOLOSCRIPT_PIPELINE_ALLOW_ENV=POS_API_URL,STORE_API holoscript run inventory-sync.hsplus
```

- At run start the pipeline prints one line naming the variables it reads and the
  hosts it will send to, so you can see when an allowed secret is heading to an
  unexpected host.
- If the pipeline reads a variable you did not allow, it refuses the whole run —
  before any request or file write — and names the variable and the exact flag to add.
- No variable is readable without a flag, `HOLOSCRIPT_MCP_URL` (the configured MCP
  server) included: it can carry a credential, and in an endpoint, a URL or a path
  the file would choose where it goes. It needs no flag only in an MCP stage's
  `server` value, which the server rules above already confine to the configured
  server.
- `holoscript compile … --target node` lists the variables a pipeline reads, so a
  reviewer sees them without running it.

---

## Composing a Complete Pipeline

Data flows linearly: sources produce records, optional merge joins them, then
transforms, filters, validates, and branches process them in declaration order,
and sinks consume the results.

```hs
pipeline "DeployMonitor" {
  schedule: "*/2 * * * *"
  timeout: 15s
  retry: { max: 1, backoff: "none" }

  // 1. Source — static list of services to probe
  source Services {
    type: "list"
    items: [
      { name: "mcp-server",   url: "https://mcp.holoscript.net/health" },
      { name: "orchestrator", url: "https://mcp-orchestrator-production-45f9.up.railway.app/health" },
    ]
  }

  // 2. Transform — HTTP health-check each item
  transform HealthCheck {
    type: "http"
    method: "GET"
    url: "${item.url}"
    timeout: 5s
    output: {
      service: "${item.name}"
      status:  "${response.status}"
      ok:      "${response.json.status == 'healthy'}"
      latency: "${response.duration_ms}"
    }
  }

  // 3. Filter — only unhealthy services reach the sinks
  filter Unhealthy {
    where: ok == false || latency > 5000
  }

  // 4. Branch — route by severity
  branch Severity {
    when consecutive >= 3 -> sink PagerDuty
    when consecutive >= 1 -> sink Slack
    default               -> sink Log
  }

  // 5. Sinks
  sink Slack {
    type: "webhook"
    endpoint: "${env.SLACK_WEBHOOK}"
    method: "POST"
    body: { text: "Service ${service} unhealthy — ${latency}ms" }
  }

  sink PagerDuty {
    type: "webhook"
    endpoint: "${env.PAGERDUTY_WEBHOOK}"
    method: "POST"
    body: {
      routing_key: "${env.PD_ROUTING_KEY}"
      event_action: "trigger"
      payload: { summary: "${service} down", severity: "critical" }
    }
  }

  sink Log {
    type: "filesystem"
    path: "${env.WORKSPACE}/health.jsonl"
    format: "jsonl"
    append: true
  }
}
```

---

## Pipeline DSL inside `.hsplus` Modules

The four DSL block types (`transform`, `filter`, `branch`, `validate`) may also
appear as top-level declarations inside a `.hsplus` module, alongside `@import`,
`@export`, `composition`, `brain`, and event handlers. In this context they are
dispatched by the `.hsplus` parser rather than `parsePipeline`, and are valid
as named reusable blocks that a pipeline or agent can reference by name.

```hsplus
@module "DataTransforms"
@version "1.0.0"

transform NormalizeUser {
  raw_name  -> display_name : trim() : titleCase()
  email     -> email : lowercase()
  created   -> joined_at : toISO()
}

filter ActiveOnly {
  where: status == "active" && verified == true
}

validate UserSchema {
  display_name : required, string, minLength(1)
  email        : required, string
  joined_at    : required, string
}
```

---

## Grammar Summary

```
pipeline <Name | "Name"> {
  schedule: "<cron>"
  timeout: <N>(s|m|h|d)
  retry: { max: <N>, backoff: "none" | "linear" | "exponential" }
  params { <key>: "<value>" ... }

  source <Name> { type: "..." ... }
  merge  <Name> { from: [<Source>, ...] dedup: { key: "...", window: "..." } }

  transform <Name> {
    // field-mapping form:
    <from-path> -> <to-path>
    <from-path> -> <to-path> : <op>() : <op>()
    <array-field>[] -> <var>          // array unwrap
    // OR typed form:
    type: "llm" | "mcp" | "http" | "field_mapping"
    ...type-specific properties...
  }

  filter <Name> {
    where: <expression>
  }

  validate <Name> {
    <field> : <rule>, <rule(arg)>, ...
  }

  branch <Name> {
    when <condition> -> sink <SinkName>
    default          -> sink <SinkName>
  }

  sink <Name> {
    type: "rest" | "webhook" | "mcp" | "filesystem" | "database" | "stdout" | "holo"
    ...type-specific properties...
  }
}
```

---

## Real-World Examples

All four canonical pipeline examples ship in the repository:

| File                                                | What it shows                                                                                               |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `examples/pipelines/inventory-sync.hsplus`          | REST source, field-mapping transform, filter, validate, two sinks                                           |
| `examples/pipelines/social-engagement.hsplus`       | Two sources, merge with dedup, LLM transform, filter, branch, MCP + REST sinks                              |
| `examples/pipelines/knowledge-compressor.hsplus`    | Filesystem sources, merge, LLM + MCP transforms, filter, MCP + filesystem sinks; heredoc prompt             |
| `examples/pipelines/deploy-monitor.hsplus`          | List source, HTTP transform, field-mapping transform, filter, branch, three sinks                           |
| `examples/pipelines/drug-discovery-flagship.hsplus` | Multi-stage scientific pipeline: MCP sources, params block, holo sink with heredoc template, audit log sink |

---

## Checking a Pipeline

`holoscript validate my.hsplus` refuses a pipeline of which a part would be lost when it runs, and
says at which line: a misspelled step, a line it cannot read, a bracket or a text that is not
closed, a route to a sink that is not there, a `timeout` that is not a time (`30s`, `5m`, `2h`,
`1d`), or anything after the pipeline. Inside `retry`, `auth`, `pagination`, `dedup`, `batch` and
`on_error` it refuses a name that is not in the tables above, and a value of another kind:
`retry: { timeout: 15s }`, `retry: { max: three }`. In `params` every name is yours.

A block or a setting of the pipeline that it does not read, such as `receipt { … }` or
`owner: "me"`, is kept for people to read and gives a warning.

This is for a `.hsplus` or `.holo` file that opens with `pipeline`. One inside a `composition` is
not checked this way yet. A `.hs` file cannot hold a pipeline (see `docs/FORMATS.md`).

A multi-line text (`prompt: |`) ends at the first line that is not indented more than its key.

---

## Forbidden Keywords

The following `.holo` and `.hsplus` keywords are rejected inside a `pipeline`
block and will cause a parse error:

`environment`, `spatial_group`, `object`, `orb`, `theme`, `light`, `camera`,
`audio`, `zone`, `timeline`, `particle_system`, `effects`, `ui`, `npc`, `quest`,
`dialogue`, `ability`, `achievement`, `talent_tree`, `behavior`, `state_machine`,
`shape`, `terrain`, `waypoints`, `spawn_group`, `composition`, `constraint`,
`sub_orb`, `norm`, `metanorm`

The keyword `template` is allowed as a **property** (`template: "..."`) on a
`holo` sink but is rejected as a **block** keyword (`template Name { ... }`).

---

## Next Steps

- [State & Actions](./reference-hsplus-state) — state blocks, computed values, and action definitions inside `.hsplus`
- [Brain Declarations](./reference-hsplus-brain) — wiring a `brain` block that calls a pipeline as an agent behavior
- [Cognitive Verbs](./reference-hsplus-cognitive) — `llm_call`, `recall`, `rag_query`, `plan`, `reflect` — the typed cognitive actions in `.hsplus` brains

/**
 * How a pipeline that was compiled makes a request: again when it fails, as `retry` says, and not
 * after its `timeout`. Every request of the three outputs goes through `request` here.
 *
 * @module PipelineRequests
 */

import type { Pipeline, PipelineDuration, PipelineRetry, PipelineSink } from './PipelineParser';

const UNIT = { s: 1, m: 60, h: 3600, d: 86400 };
/** The longest that a timer of Node takes: 24 days. Above it, it goes off at once. */
const LONGEST = 2147483;
const NO_RETRY: PipelineRetry = { max: 0, backoff: 'none' };

export const seconds = (time: PipelineDuration | undefined): number | null =>
  time ? Math.min(time.value * UNIT[time.unit], LONGEST) : null;

const tries = ({ max, backoff }: PipelineRetry): PipelineRetry => ({
  max: Math.max(0, Math.floor(max)),
  backoff,
});

/** What a sink's `on_error` says, or null: the retry that is its own, if any, and whether to go on. */
export function onError(sink: PipelineSink, { retry }: Pipeline) {
  if (!sink.onError) return null;
  const { action, continue: goOn } = sink.onError;
  return {
    retry: action === 'retry' && !retry ? { max: 3, backoff: 'exponential' as const } : undefined,
    kept: action === 'dead_letter' ? ' "dead_letter" keeps them nowhere yet.' : '',
    goOn: goOn === true,
  };
}

/** `requests()` gives the `request` of one run, which knows when the run has to be over. */
export function requestsJs(pipeline: Pipeline): string {
  return `// A request that fails is made again, as the pipeline's retry says. One that is refused (401, 404)
// is not. No request is made after the pipeline's timeout, and one that is under way then is ended.
const PIPELINE_RETRY = ${JSON.stringify(tries(pipeline.retry ?? NO_RETRY))};
const PIPELINE_SECONDS = ${seconds(pipeline.timeout)};

function requests() {
  const over = PIPELINE_SECONDS === null ? null : AbortSignal.timeout(PIPELINE_SECONDS * 1000);
  const inTime = () => {
    if (over?.aborted)
      throw new Error('The pipeline took longer than its timeout, ' + PIPELINE_SECONDS + ' s');
  };
  const request = async (url, init = {}, { seconds = null, retry = PIPELINE_RETRY } = {}) => {
    const where = new URL(url).origin; // the rest of it can hold a key
    for (let tried = 0; ; tried++) {
      inTime();
      let res = null;
      let error = null;
      try {
        const ends = [over, seconds === null ? null : AbortSignal.timeout(seconds * 1000)].filter(Boolean);
        res = await fetch(url, ends.length ? { ...init, signal: AbortSignal.any(ends) } : init);
        // An answer that breaks off is a failure too, so it is read here.
        if (res.ok && res.body)
          res = new Response(await res.arrayBuffer(), { status: res.status, statusText: res.statusText, headers: res.headers });
      } catch (err) {
        error = err;
      }
      inTime();
      if (!error && res.status < 500 && ![408, 425, 429].includes(res.status)) return res;
      if (tried >= retry.max) {
        if (error) throw error;
        return res;
      }
      const step = { none: 0, linear: tried + 1, exponential: 2 ** tried }[retry.backoff] ?? 0;
      const asked = Number(res?.headers?.get('retry-after')) || 0;
      const wait = Math.min(60, Math.max(step, asked));
      console.error('[pipeline] ' + where + ' failed (' + (error ? error.message : res.status) + '); try ' +
        (tried + 1) + ' of ' + retry.max + ' again in ' + wait + ' s');
      if (wait > 0)
        await new Promise((done) => {
          const timer = setTimeout(done, wait * 1000);
          over?.addEventListener('abort', () => (clearTimeout(timer), done()), { once: true });
        });
    }
  };
  request.inTime = inTime;
  return request;
}`;
}

/** The code of a sink, as its `on_error` has it. */
export function sinkJs(sink: PipelineSink, pipeline: Pipeline, code: string): string {
  const says = onError(sink, pipeline);
  if (!says) return `request.inTime();\n${code}`;
  const { goOn, kept } = says;
  const text = JSON.stringify(`[${sink.name}] failed: `);
  return `request.inTime();
try {
${code.replace(/^(?=.)/gm, '  ')}
} catch (error) {
  request.inTime();
  console.error(${text} + error.message + ${JSON.stringify(`.${kept}`)});${goOn ? '' : '\n  throw error;'}
}`;
}

/** The third argument of `request`, with the comma before it, or nothing. */
export function howJs(how: { seconds?: number | null; retry?: PipelineRetry }): string {
  const { seconds, retry } = how;
  if (seconds == null && !retry) return '';
  return `, ${JSON.stringify({ ...(seconds != null ? { seconds } : {}), ...(retry ? { retry } : {}) })}`;
}

export function requestsPython(pipeline: Pipeline): string {
  const { max, backoff } = tries(pipeline.retry ?? NO_RETRY);
  return `# A request that fails is made again, as the pipeline's retry says. One that is refused (401, 404)
# is not. No request is made after the pipeline's timeout.
PIPELINE_RETRY = (${max}, ${JSON.stringify(backoff)})
PIPELINE_SECONDS = ${seconds(pipeline.timeout) ?? 'None'}


class PipelineTimeout(Exception):
    pass


def run_ends():
    return None if PIPELINE_SECONDS is None else time.monotonic() + PIPELINE_SECONDS


def in_time(ends):
    if ends is not None and time.monotonic() >= ends:
        raise PipelineTimeout(f'The pipeline took longer than its timeout, {PIPELINE_SECONDS} s')


def _request_json(url: str, method: str = 'GET', payload=None, ends=None, retry=None):
    if not url:
        return []

    most, backoff = retry or PIPELINE_RETRY
    data = None if payload is None else json.dumps(payload).encode('utf-8')
    tried = 0
    while True:
        in_time(ends)
        asked = 0
        try:
            req = Request(url, data=data, method=method, headers={'Content-Type': 'application/json'})
            left = 30 if ends is None else max(0.001, min(30, ends - time.monotonic()))
            with urlopen(req, timeout=left) as res:
                body = res.read().decode('utf-8')
            in_time(ends)
            parsed = json.loads(body) if body else []
            return parsed if isinstance(parsed, list) else [parsed]
        except (OSError, HTTPException) as err:
            in_time(ends)
            code = err.code if isinstance(err, HTTPError) else None
            again = code is None or code >= 500 or code in (408, 425, 429)
            if not again or tried >= most:
                raise RuntimeError(f'Request failed: {err}')
            if code is not None and str(err.headers.get('Retry-After') or '').isdigit():
                asked = int(err.headers.get('Retry-After'))
            step = {'linear': tried + 1, 'exponential': 2 ** tried}.get(backoff, 0)
            wait = min(60, max(step, asked))
            tried += 1
            host = urlsplit(url).hostname
            print(f'[pipeline] {host} failed ({err}); try {tried} of {most} again in {wait} s', file=sys.stderr)
            time.sleep(wait if ends is None else max(0, min(wait, ends - time.monotonic())))


async def fetch_json(url: str, method: str = 'GET', ends=None):
    return await asyncio.to_thread(_request_json, url, method, None, ends)


async def post_json(url: str, payload, method: str = 'POST', ends=None, retry=None):
    return await asyncio.to_thread(_request_json, url, method, payload, ends, retry)`;
}

export function sinkPython(sink: PipelineSink, pipeline: Pipeline, code: string): string {
  const says = onError(sink, pipeline);
  if (!says) return `in_time(ends)\n${code}`;
  const { goOn, kept } = says;
  return `in_time(ends)
try:
    ${code}
except PipelineTimeout:
    raise
except Exception as error:
    print(${JSON.stringify(`[${sink.name}] failed: `)} + str(error) + ${JSON.stringify(`.${kept}`)}, file=sys.stderr)${goOn ? '' : '\n    raise'}`;
}

export const howPython = (retry: PipelineRetry | undefined): string =>
  retry ? `, retry=(${retry.max}, ${JSON.stringify(retry.backoff)})` : '';

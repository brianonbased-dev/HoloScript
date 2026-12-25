import type * as http from 'http';

type RequestHandler = (req: http.IncomingMessage, res: http.ServerResponse) => Promise<void>;

/**
 * Answer a request whose handler failed, and keep the server running.
 *
 * Node ignores the promise an async request handler returns, so a failure in
 * one is an unhandled rejection, and that ends the process. While PostgreSQL
 * was down, one request for a team board stopped the server for everyone.
 */
export function answerRequestFailures(
  handle: RequestHandler
): (req: http.IncomingMessage, res: http.ServerResponse) => void {
  return (req, res) => {
    handle(req, res).catch((error: unknown) => {
      // The path only: a query string can carry a key.
      console.error(`[http] ${req.method} ${req.url?.split('?')[0]} failed:`, error);
      if (res.headersSent) {
        // Part of an answer is already out. Cut it off so it cannot pass for a whole one.
        res.destroy();
        return;
      }
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'internal_error', message: 'The request failed.' }));
    });
  };
}

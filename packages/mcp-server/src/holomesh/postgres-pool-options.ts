/**
 * How HoloMesh connects to PostgreSQL. The server has the same few lines in
 * src/postgres-pool-options.ts for its own stores; holomesh-door.test.ts holds
 * both to the same settings.
 */
export interface HoloMeshPostgresPoolOptions {
  connectionString: string;
  ssl: false | { rejectUnauthorized: false };
  max?: number;
}

export function createHoloMeshPostgresPoolOptions(
  databaseUrl: string
): HoloMeshPostgresPoolOptions {
  return {
    connectionString: databaseUrl,
    ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
  };
}

/**
 * Keep a dropped idle connection from ending the process.
 *
 * When PostgreSQL restarts, pg reports each idle connection it loses as an
 * `error` event on the pool. Node ends the process on an `error` event nobody
 * handles. The pool has already discarded the connection and the next query
 * opens a new one, so logging is all there is to do.
 */
export function guardPostgresPool<T>(pool: T, label: string): T {
  const emitter = pool as { on?: (event: 'error', listener: (error: Error) => void) => unknown };
  emitter.on?.('error', (error) => {
    console.error(`[${label}] idle PostgreSQL connection lost: ${error.message}`);
  });
  return pool;
}

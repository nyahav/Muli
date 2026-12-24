import pg from "pg";

// Kept across hot reloads in development.
const g = globalThis as unknown as { muliPool?: pg.Pool };
export const pool = (g.muliPool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, statement_timeout: 20_000 }));
export type Db = pg.Pool | pg.PoolClient;

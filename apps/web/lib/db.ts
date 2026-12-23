import pg from "pg";

// Kept across hot reloads in development.
const g = globalThis as unknown as { muliPool?: pg.Pool };
export const pool = (g.muliPool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL }));
export type Db = pg.Pool | pg.PoolClient;

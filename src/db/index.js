/**
 * Unified Database Adapter for A.Kitchen WMS
 * Dual-backend support: Cloudflare D1 (SQLite) and Supabase PostgreSQL (via Hyperdrive / pg)
 * Controlled via environment variable: DB_BACKEND ('d1' | 'supabase')
 */

import pg from 'pg';
const { Client } = pg;

export function getBackend(env) {
  return (env?.DB_BACKEND || 'd1').toLowerCase();
}

export function hasPgConfig(env) {
  return Boolean(
    env?.HYPERDRIVE?.connectionString ||
    env?.SUPABASE_DB_URL ||
    env?.DATABASE_URL
  );
}

export function isPg(env) {
  const b = getBackend(env);
  return (b === 'supabase' || b === 'pg') && hasPgConfig(env);
}

/**
 * Translate '?' positional placeholders to '$1, $2, ...' for Postgres
 */
export function translatePlaceholders(sql) {
  let paramIndex = 1;
  return sql.replace(/\?/g, () => `$${paramIndex++}`);
}

/**
 * Resolve query string depending on backend
 * Supports passing a string or an object { d1: string, pg: string }
 */
export function resolveSql(sqlArg, isPostgres) {
  if (typeof sqlArg === 'object' && sqlArg !== null) {
    if (isPostgres && sqlArg.pg) return translatePlaceholders(sqlArg.pg);
    if (!isPostgres && sqlArg.d1) return sqlArg.d1;
    throw new Error('Missing SQL query dialect for active backend');
  }
  if (typeof sqlArg === 'string') {
    return isPostgres ? translatePlaceholders(sqlArg) : sqlArg;
  }
  throw new Error('Invalid SQL argument type');
}

/**
 * Create a new PostgreSQL client configured for Supabase / Hyperdrive
 */
export function createPgClient(env) {
  const connString =
    env.HYPERDRIVE?.connectionString ||
    env.SUPABASE_DB_URL ||
    env.DATABASE_URL;

  if (!connString) {
    throw new Error('Thiếu cấu hình chuỗi kết nối Supabase PostgreSQL (HYPERDRIVE hoặc DATABASE_URL)');
  }

  const client = new Client({
    connectionString: connString,
    options: '-c search_path=wms,public,extensions',
    connectionTimeoutMillis: 10000,
  });
  // Bắt sự kiện 'error' trên EventEmitter của pg.Client để tránh crash Cloudflare Worker (Error 1101 HTML)
  client.on('error', (err) => {
    console.warn('[PG Client Error]', err?.message || err);
  });
  return client;
}

function isTransientPgError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  const code = String(err?.code || '').toUpperCase();
  return (
    code === 'EMAXCONNSESSION' ||
    code === '53300' ||
    code === '57P01' ||
    code === '08000' ||
    code === '08003' ||
    code === '08006' ||
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'EPIPE' ||
    msg.includes('max clients reached') ||
    msg.includes('emaxconnsession') ||
    msg.includes('too many clients') ||
    msg.includes('connection terminated unexpectedly') ||
    msg.includes('connection terminated due to connection timeout') ||
    msg.includes('connection ended unexpectedly') ||
    msg.includes('socket hang up') ||
    msg.includes('econnreset')
  );
}

// Per-request retry with jittered exponential backoff (no cross-request shared Promises in Cloudflare Workers)
async function runWithPgClient(env, fn) {
  const maxAttempts = 5;
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const client = createPgClient(env);
    try {
      await client.connect();
      return await fn(client);
    } catch (err) {
      lastErr = err;
      if (isTransientPgError(err) && attempt < maxAttempts - 1) {
        const delayMs = 80 * Math.pow(2, attempt) + Math.floor(Math.random() * 100);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      throw err;
    } finally {
      await client.end().catch(() => {});
    }
  }
  throw lastErr;
}

/**
 * Run a query returning an array of rows
 * @param {object} env
 * @param {string|object} sql - SQL string or { d1, pg }
 * @param {Array} params - Query parameters
 * @returns {Promise<{ rows: Array }>}
 */
export async function query(env, sql, params = []) {
  if (isPg(env)) {
    return await runWithPgClient(env, async (client) => {
      const targetSql = resolveSql(sql, true);
      const res = await client.query(targetSql, params);
      return { rows: res.rows || [] };
    });
  } else {
    // D1 (or in-memory local D1 mock)
    if (!env?.DB) {
      return { rows: [] };
    }
    const targetSql = resolveSql(sql, false);
    const stmt = env.DB.prepare(targetSql).bind(...params);
    const res = await stmt.all();
    return { rows: res.results || [] };
  }
}

/**
 * Run a query returning a single row or null
 */
export async function queryOne(env, sql, params = []) {
  if (isPg(env)) {
    const res = await query(env, sql, params);
    return res.rows[0] || null;
  } else {
    // D1 (or in-memory local D1 mock)
    if (!env?.DB) {
      return null;
    }
    const targetSql = resolveSql(sql, false);
    const stmt = env.DB.prepare(targetSql).bind(...params);
    const res = await stmt.first();
    return res || null;
  }
}

/**
 * Execute an INSERT / UPDATE / DELETE statement
 * @returns {Promise<{ rowCount: number, rows: Array, lastRowId?: any }>}
 */
export async function exec(env, sql, params = []) {
  if (isPg(env)) {
    return await runWithPgClient(env, async (client) => {
      const targetSql = resolveSql(sql, true);
      const res = await client.query(targetSql, params);
      return {
        rowCount: res.rowCount || 0,
        rows: res.rows || [],
        lastRowId: res.rows?.[0]?.id,
      };
    });
  } else {
    // D1 (or in-memory local D1 mock)
    if (!env?.DB) {
      return { rowCount: 0, rows: [], lastRowId: null };
    }
    const targetSql = resolveSql(sql, false);
    const stmt = env.DB.prepare(targetSql).bind(...params);
    const res = await stmt.run();
    return {
      rowCount: res.meta?.changes || 0,
      rows: res.results || [],
      lastRowId: res.meta?.last_row_id,
    };
  }
}

/**
 * Execute multiple statements within a single atomic transaction
 * @param {object} env
 * @param {Function} callback - fn(tx) where tx has query, queryOne, exec
 */
export async function withTransaction(env, callback) {
  if (isPg(env)) {
    return await runWithPgClient(env, async (client) => {
      let spSeq = 0;
      const tx = {
        query: async (sql, params = []) => {
          const targetSql = resolveSql(sql, true);
          const res = await client.query(targetSql, params);
          return { rows: res.rows || [] };
        },
        queryOne: async (sql, params = []) => {
          const targetSql = resolveSql(sql, true);
          const res = await client.query(targetSql, params);
          return res.rows[0] || null;
        },
        exec: async (sql, params = []) => {
          const targetSql = resolveSql(sql, true);
          const res = await client.query(targetSql, params);
          return {
            rowCount: res.rowCount || 0,
            rows: res.rows || [],
            lastRowId: res.rows?.[0]?.id,
          };
        },
        /**
         * Run an optional block inside a PostgreSQL SAVEPOINT so errors never poison the outer transaction (25P02)
         */
        trySavepoint: async (fn) => {
          const spName = `sp_${++spSeq}`;
          try {
            await client.query(`SAVEPOINT ${spName}`);
            const out = await fn();
            await client.query(`RELEASE SAVEPOINT ${spName}`);
            return out;
          } catch (spErr) {
            await client.query(`ROLLBACK TO SAVEPOINT ${spName}`).catch(() => {});
            return null;
          }
        },
      };

      try {
        await client.query('BEGIN');
        await client.query('SET LOCAL search_path TO wms, public, extensions');
        const result = await callback(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      }
    });
  } else {
    // D1 (or in-memory local D1 mock)
    const tx = {
      query: async (sql, params = []) => {
        if (!env?.DB) return { rows: [] };
        const targetSql = resolveSql(sql, false);
        const res = await env.DB.prepare(targetSql).bind(...params).all();
        return { rows: res.results || [] };
      },
      queryOne: async (sql, params = []) => {
        if (!env?.DB) return null;
        const targetSql = resolveSql(sql, false);
        return await env.DB.prepare(targetSql).bind(...params).first();
      },
      exec: async (sql, params = []) => {
        if (!env?.DB) return { rowCount: 0, rows: [], lastRowId: null };
        const targetSql = resolveSql(sql, false);
        const res = await env.DB.prepare(targetSql).bind(...params).run();
        return {
          rowCount: res.meta?.changes || 0,
          rows: res.results || [],
          lastRowId: res.meta?.last_row_id,
        };
      },
      trySavepoint: async (fn) => {
        try {
          return await fn();
        } catch (_) {
          return null;
        }
      },
      batch: async (statements) => {
        if (!env?.DB) return [];
        return await env.DB.batch(statements);
      },
    };

    return await callback(tx);
  }
}

/**
 * Execute multiple read/write statements reusing a single DB connection (no BEGIN/COMMIT overhead)
 */
export async function withClient(env, callback) {
  if (isPg(env)) {
    return await runWithPgClient(env, async (client) => {
      const conn = {
        query: async (sql, params = []) => {
          const targetSql = resolveSql(sql, true);
          const res = await client.query(targetSql, params);
          return { rows: res.rows || [] };
        },
        queryOne: async (sql, params = []) => {
          const targetSql = resolveSql(sql, true);
          const res = await client.query(targetSql, params);
          return res.rows[0] || null;
        },
        exec: async (sql, params = []) => {
          const targetSql = resolveSql(sql, true);
          const res = await client.query(targetSql, params);
          return {
            rowCount: res.rowCount || 0,
            rows: res.rows || [],
            lastRowId: res.rows?.[0]?.id,
          };
        },
      };
      return await callback(conn);
    });
  } else {
    const conn = {
      query: async (sql, params = []) => {
        if (!env?.DB) return { rows: [] };
        const targetSql = resolveSql(sql, false);
        const res = await env.DB.prepare(targetSql).bind(...params).all();
        return { rows: res.results || [] };
      },
      queryOne: async (sql, params = []) => {
        if (!env?.DB) return null;
        const targetSql = resolveSql(sql, false);
        return await env.DB.prepare(targetSql).bind(...params).first();
      },
      exec: async (sql, params = []) => {
        if (!env?.DB) return { rowCount: 0, rows: [], lastRowId: null };
        const targetSql = resolveSql(sql, false);
        const res = await env.DB.prepare(targetSql).bind(...params).run();
        return {
          rowCount: res.meta?.changes || 0,
          rows: res.results || [],
          lastRowId: res.meta?.last_row_id,
        };
      },
      trySavepoint: async (fn) => {
        try {
          return await fn();
        } catch (_) {
          return null;
        }
      },
    };
    return await callback(conn);
  }
}

export default {
  getBackend,
  isPg,
  translatePlaceholders,
  resolveSql,
  createPgClient,
  query,
  queryOne,
  exec,
  withClient,
  withTransaction,
};

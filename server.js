/**
 * Node.js HTTP Server Adapter for A.Kitchen WMS
 * Bridges Node.js HTTP on 0.0.0.0:3000 to the existing Web Fetch worker (`src/index.js`),
 * serves static frontend assets from `./public`, and provides an in-memory D1 SQLite database
 * when no external PostgreSQL connection is configured.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import worker from './src/index.js';
import { createLocalD1 } from './src/db/local-d1.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');

// Load local .env file if present (gitignored) without overriding existing env vars
const envFilePath = path.join(__dirname, '.env');
if (fs.existsSync(envFilePath)) {
  try {
    if (typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(envFilePath);
    } else {
      const raw = fs.readFileSync(envFilePath, 'utf-8');
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key && process.env[key] === undefined) {
          process.env[key] = val;
        }
      }
    }
  } catch (err) {
    console.warn('[Server] Failed to load .env:', err?.message || err);
  }
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// Polyfill Cloudflare Workers global `caches.default` with a lightweight in-memory cache
if (typeof globalThis.caches === 'undefined') {
  const edgeCacheStore = new Map();
  globalThis.caches = {
    default: {
      async match(req) {
        const key = typeof req === 'string' ? req : req?.url;
        const entry = edgeCacheStore.get(key);
        if (!entry) return undefined;
        return new Response(entry.body, {
          status: entry.status,
          statusText: entry.statusText,
          headers: entry.headers,
        });
      },
      async put(req, res) {
        const key = typeof req === 'string' ? req : req?.url;
        if (!key || !res) return;
        const body = await res.arrayBuffer();
        if (edgeCacheStore.size > 200) {
          const oldest = edgeCacheStore.keys().next().value;
          edgeCacheStore.delete(oldest);
        }
        edgeCacheStore.set(key, {
          body,
          status: res.status,
          statusText: res.statusText,
          headers: Object.fromEntries(res.headers.entries()),
        });
      },
      async delete(req) {
        const key = typeof req === 'string' ? req : req?.url;
        return edgeCacheStore.delete(key);
      },
    },
  };
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.csv': 'text/csv; charset=utf-8',
};

function createAssetsFetcher(publicDir) {
  const resolvedRoot = path.resolve(publicDir);
  return {
    async fetch(request) {
      const url = new URL(request.url);
      let reqPath = decodeURIComponent(url.pathname);
      if (reqPath === '/' || reqPath === '') {
        reqPath = '/index.html';
      }

      const candidate = path.resolve(resolvedRoot, '.' + reqPath);
      if (!candidate.startsWith(resolvedRoot)) {
        return new Response('Forbidden', { status: 403 });
      }

      let filePath = candidate;
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        const indexPath = path.join(candidate, 'index.html');
        if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
          filePath = indexPath;
        } else if (!path.extname(reqPath)) {
          // SPA fallback for client routes
          filePath = path.join(resolvedRoot, 'index.html');
        } else {
          return new Response('Not Found', { status: 404 });
        }
      }

      if (!fs.existsSync(filePath)) {
        return new Response('Not Found', { status: 404 });
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const data = await fs.promises.readFile(filePath);
      const resHeaders = {
        'Content-Type': contentType,
        'Content-Length': String(data.length),
      };
      if (ext === '.html' || ext === '.js' || ext === '.css') {
        resHeaders['Cache-Control'] = 'no-cache, no-store, must-revalidate';
      }
      return new Response(data, {
        status: 200,
        headers: resHeaders,
      });
    },
  };
}

// Initialize local in-memory D1 database mock
let localDb = null;
try {
  localDb = createLocalD1(__dirname);
  console.log('[Server] In-memory SQLite D1 adapter initialized.');
} catch (err) {
  console.warn('[Server] Local D1 initialization warning:', err?.message || err);
}

const hasExternalPg = Boolean(process.env.DATABASE_URL || process.env.SUPABASE_DB_URL);

// Optional Node.js SMTP transporter (activated only when SMTP_USER and SMTP_PASS exist in server env)
let smtpTransporter = null;
function getSmtpTransporter() {
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  if (!user || !pass) return null;
  if (!smtpTransporter) {
    const host = String(process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const port = Number(process.env.SMTP_PORT || 465);
    const secure = String(process.env.SMTP_SECURE ?? (port === 465 ? 'true' : 'false')).toLowerCase() !== 'false';
    smtpTransporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });
  }
  return smtpTransporter;
}

const env = {
  DB_BACKEND: process.env.DB_BACKEND || (hasExternalPg ? 'supabase' : 'd1'),
  DATABASE_URL: process.env.DATABASE_URL || '',
  SUPABASE_DB_URL: process.env.SUPABASE_DB_URL || '',
  ADMIN_KEY: process.env.ADMIN_KEY || '',
  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  BREVO_API_KEY: process.env.BREVO_API_KEY || '',
  SMTP_HOST: process.env.SMTP_HOST || 'smtp.gmail.com',
  SMTP_PORT: process.env.SMTP_PORT || '465',
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASS: process.env.SMTP_PASS || '',
  TASK_MAIL_FROM: process.env.TASK_MAIL_FROM || '',
  APP_PUBLIC_URL: process.env.APP_PUBLIC_URL || 'https://ops.akitchen.site',
  async sendSmtpEmail({ from, to, cc, replyTo, subject, html }) {
    const transporter = getSmtpTransporter();
    if (!transporter) {
      throw new Error('Chưa cấu hình SMTP_USER / SMTP_PASS trên server');
    }
    const mailOpts = {
      from: from || process.env.SMTP_USER,
      to,
      subject,
      html,
    };
    if (Array.isArray(cc) && cc.length > 0) mailOpts.cc = cc;
    if (replyTo) mailOpts.replyTo = replyTo;
    return await transporter.sendMail(mailOpts);
  },
  DB: localDb,
  ASSETS: createAssetsFetcher(PUBLIC_DIR),
};

const ctx = {
  waitUntil(promise) {
    Promise.resolve(promise).catch((err) => {
      console.warn('[waitUntil] background task notice:', err?.message || err);
    });
  },
  passThroughOnException() {},
};

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const protocol = req.headers['x-forwarded-proto'] || 'http';
    const host = req.headers.host || `localhost:${PORT}`;
    const fullUrl = `${protocol}://${host}${req.url || '/'}`;

    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const v of value) headers.append(key, v);
      } else {
        headers.set(key, value);
      }
    }

    const method = (req.method || 'GET').toUpperCase();
    const init = { method, headers };

    if (method !== 'GET' && method !== 'HEAD') {
      const bodyBuf = await readRequestBody(req);
      if (bodyBuf.length > 0) {
        init.body = bodyBuf;
      }
    }

    const webRequest = new Request(fullUrl, init);
    const webResponse = await worker.fetch(webRequest, env, ctx);

    res.statusCode = webResponse.status;
    webResponse.headers.forEach((value, key) => {
      if (key.toLowerCase() === 'transfer-encoding') return;
      res.setHeader(key, value);
    });

    if (method === 'HEAD' || !webResponse.body) {
      res.end();
      return;
    }

    const respBuf = Buffer.from(await webResponse.arrayBuffer());
    res.end(respBuf);
  } catch (err) {
    console.error('[Server] Request error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.end(JSON.stringify({ success: false, error: err?.message || 'Internal Server Error' }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`A.Kitchen WMS running at http://${HOST}:${PORT} (backend: ${env.DB_BACKEND})`);
});

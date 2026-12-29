#!/usr/bin/env node
/**
 * A.Kitchen WMS — OneDrive Local Metadata Sync (Windows & macOS)
 * Scans the local OneDrive folder (e.g., "10.HỒ SƠ PHÁP LÝ"), extracts site codes,
 * folder paths, file names, sizes, timestamps, and builds direct SharePoint/OneDrive URLs,
 * then pushes ONLY lightweight metadata to A.Kitchen WMS (/api/site-docs/sync).
 * Actual binary files remain 100% on company OneDrive (zero Supabase storage cost).
 *
 * Usage:
 *   node tools/sync_onedrive_docs.mjs
 *   node tools/sync_onedrive_docs.mjs --root "C:\Users\...\OneDrive - ...\A.Kitchen\10.HỒ SƠ PHÁP LÝ" --key "your_admin_key"
 *   node tools/sync_onedrive_docs.mjs --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

// Load .env from repo root if present (without overriding existing env vars)
const envPath = path.join(REPO_ROOT, '.env');
if (fs.existsSync(envPath)) {
  try {
    const raw = fs.readFileSync(envPath, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (k && process.env[k] === undefined) process.env[k] = v;
    }
  } catch {
    // ignore .env read errors
  }
}

function parseArgs(argv) {
  const args = { dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.dryRun = true;
    else if (a === '--root' && argv[i + 1]) args.root = argv[++i];
    else if (a === '--api' && argv[i + 1]) args.api = argv[++i];
    else if (a === '--key' && argv[i + 1]) args.key = argv[++i];
    else if (a === '--web-base' && argv[i + 1]) args.webBase = argv[++i];
  }
  return args;
}

const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', '.git', '.tmp']);

function isIgnored(name) {
  if (!name) return true;
  if (IGNORED_NAMES.has(name)) return true;
  if (name.startsWith('~$') || name.startsWith('._')) return true;
  return false;
}

function autoFindDocsRoot() {
  const candidates = [];
  const home = os.homedir();
  const targetRelPaths = [
    path.join('A.Kitchen', '10.HỒ SƠ PHÁP LÝ'),
    path.join('10.HỒ SƠ PHÁP LÝ'),
  ];

  // Windows OneDrive env vars
  for (const envVar of ['OneDriveCommercial', 'OneDrive', 'OneDriveConsumer']) {
    if (process.env[envVar]) {
      for (const rel of targetRelPaths) {
        candidates.push(path.join(process.env[envVar], rel));
      }
    }
  }

  // Scan %USERPROFILE%\OneDrive* (Windows)
  try {
    for (const entry of fs.readdirSync(home, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.toLowerCase().startsWith('onedrive')) {
        for (const rel of targetRelPaths) {
          candidates.push(path.join(home, entry.name, rel));
        }
      }
    }
  } catch {
    // ignore
  }

  // Scan ~/Library/CloudStorage/OneDrive* (macOS)
  const macCloud = path.join(home, 'Library', 'CloudStorage');
  if (fs.existsSync(macCloud)) {
    try {
      for (const entry of fs.readdirSync(macCloud, { withFileTypes: true })) {
        if (entry.isDirectory() && entry.name.toLowerCase().includes('onedrive')) {
          for (const rel of targetRelPaths) {
            candidates.push(path.join(macCloud, entry.name, rel));
          }
        }
      }
    } catch {
      // ignore
    }
  }

  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isDirectory()) {
      return c;
    }
  }
  return '';
}

function buildOneDriveWebUrl(webBase, relSegments) {
  if (!webBase) return '';
  const cleanBase = webBase.replace(/\/+$/, '');
  const encodedPath = relSegments.map(seg => encodeURIComponent(seg)).join('/');
  return encodedPath ? `${cleanBase}/${encodedPath}` : cleanBase;
}

function normalizeViSeg(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim();
}

const FOLDER_NAME_SITE_MAP = [
  { match: 'ia chia', code: 'K101' },
  { match: 'iachia', code: 'K101' },
  { match: 'ia dom', code: 'K102' },
  { match: 'iadom', code: 'K102' },
  { match: 'ia o', code: 'K103' },
  { match: 'iao', code: 'K103' },
  { match: 'ia pnon', code: 'K104' },
  { match: 'iapnon', code: 'K104' },
  { match: 'quang truc', code: 'K006' }
];

function extractSiteCodeFromSegments(segments) {
  const regex = /\b([KD][0-9]{3}|R[0-9]{3})\b/i;
  for (let i = 0; i < segments.length; i++) {
    const m = segments[i].match(regex);
    if (m) return { siteCode: m[1].toUpperCase(), siteIdx: i };
    const norm = normalizeViSeg(segments[i]);
    for (const rule of FOLDER_NAME_SITE_MAP) {
      if (norm.includes(rule.match)) {
        return { siteCode: rule.code, siteIdx: i };
      }
    }
  }
  return { siteCode: 'ALL', siteIdx: -1 };
}

function walkDirectory(rootDir, webBase) {
  const items = [];
  const siteRootFolders = new Map();

  function recurse(currentDir, relSegments) {
    let entries;
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch (err) {
      console.warn(`[Skip unreadable dir] ${currentDir}: ${err.message}`);
      return;
    }

    for (const entry of entries) {
      if (isIgnored(entry.name)) continue;
      const cleanName = entry.name.normalize('NFC');
      const fullPath = path.join(currentDir, entry.name);
      const nextRel = [...relSegments, cleanName];
      const { siteCode, siteIdx } = extractSiteCodeFromSegments(nextRel);

      if (entry.isDirectory()) {
        // Record top-level site folder URL for "Mở OneDrive Site" button
        if (siteCode !== 'ALL' && siteIdx === nextRel.length - 1 && !siteRootFolders.has(siteCode)) {
          siteRootFolders.set(siteCode, {
            site_code: siteCode,
            folder_name: cleanName,
            onedrive_url: buildOneDriveWebUrl(webBase, nextRel)
          });
        } else if (siteCode !== 'ALL' && siteIdx >= 0 && nextRel.length - 1 > siteIdx) {
          // Ghi nhận cả thư mục con (kể cả khi đang trống) để WebApp hiển thị đủ 100% cây thư mục như OneDrive
          const parentSegs = nextRel.slice(siteIdx + 1, -1);
          items.push({
            site_code: siteCode,
            folder_path: parentSegs.join('/'),
            file_name: cleanName,
            is_folder: 1,
            file_ext: '',
            file_size: 0,
            onedrive_url: buildOneDriveWebUrl(webBase, nextRel),
            source: 'onedrive_local_sync',
            modified_by: os.userInfo().username || 'OneDriveSync',
            modified_at: new Date().toISOString()
          });
        }
        recurse(fullPath, nextRel);
      } else if (entry.isFile()) {
        let stat;
        try {
          stat = fs.statSync(fullPath);
        } catch {
          continue;
        }
        const dirSegsAfterSite = siteIdx >= 0
          ? nextRel.slice(siteIdx + 1, -1)
          : nextRel.slice(0, -1);
        const folderPath = dirSegsAfterSite.join('/');
        const ext = cleanName.includes('.') ? cleanName.split('.').pop().toLowerCase() : '';

        items.push({
          site_code: siteCode,
          folder_path: folderPath,
          file_name: cleanName,
          is_folder: 0,
          file_ext: ext,
          file_size: stat.size || 0,
          onedrive_url: buildOneDriveWebUrl(webBase, nextRel),
          source: 'onedrive_local_sync',
          modified_by: os.userInfo().username || 'OneDriveSync',
          modified_at: stat.mtime ? stat.mtime.toISOString() : new Date().toISOString()
        });
      }
    }
  }

  recurse(rootDir, []);
  return { items, siteRootFolders };
}

async function postJson(url, adminKey, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Key': adminKey
    },
    body: JSON.stringify(payload)
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  if (!res.ok || !json.success) {
    throw new Error(json?.error || `HTTP ${res.status}`);
  }
  return json;
}

async function getJson(url, adminKey) {
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'X-Admin-Key': adminKey }
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  if (!res.ok || !json.success) {
    throw new Error(json?.error || `HTTP ${res.status}`);
  }
  return json;
}

function findOrCreateSiteDir(docsRoot, siteCode) {
  const regex = new RegExp(`\\b${siteCode}\\b`, 'i');
  try {
    for (const entry of fs.readdirSync(docsRoot, { withFileTypes: true })) {
      if (entry.isDirectory() && regex.test(entry.name)) {
        return { dirName: entry.name, fullPath: path.join(docsRoot, entry.name) };
      }
    }
  } catch {
    // ignore
  }
  const fallbackPath = path.join(docsRoot, siteCode);
  fs.mkdirSync(fallbackPath, { recursive: true });
  return { dirName: siteCode, fullPath: fallbackPath };
}

async function processPendingOutbox(docsRoot, apiBase, adminKey, webBase) {
  let outboxResp;
  try {
    outboxResp = await getJson(`${apiBase}/api/site-docs/outbox?status=PENDING`, adminKey);
  } catch (err) {
    console.warn(`[Outbox] Could not fetch pending outbox: ${err.message}`);
    return 0;
  }
  const pending = Array.isArray(outboxResp.items) ? outboxResp.items : [];
  if (pending.length === 0) return 0;

  console.log(`[Outbox] Processing ${pending.length} pending WebApp -> OneDrive item(s)...`);
  let processed = 0;

  for (const item of pending) {
    try {
      const siteCode = String(item.site_code || '').trim().toUpperCase();
      if (!siteCode || siteCode === 'ALL') throw new Error('Invalid site_code');

      const siteDirInfo = findOrCreateSiteDir(docsRoot, siteCode);
      const relFolderSegs = String(item.folder_path || '')
        .replace(/\\/g, '/')
        .split('/')
        .map(s => s.trim())
        .filter(s => s && s !== '.' && s !== '..');
      const safeName = String(item.file_name || '').trim().replace(/[\\/:*?"<>|]/g, '_');
      if (!safeName) throw new Error('Invalid file_name');

      const targetParent = path.join(siteDirInfo.fullPath, ...relFolderSegs);
      fs.mkdirSync(targetParent, { recursive: true });
      const targetFull = path.join(targetParent, safeName);
      const relAllSegs = [siteDirInfo.dirName, ...relFolderSegs, safeName];

      if (item.action === 'mkdir') {
        fs.mkdirSync(targetFull, { recursive: true });
        console.log(`[Outbox] Created folder on OneDrive: ${relAllSegs.join('/')}`);
      } else if (item.action === 'upload') {
        if (!item.file_base64) throw new Error('Missing file_base64 payload');
        const buf = Buffer.from(item.file_base64, 'base64');
        fs.writeFileSync(targetFull, buf);
        console.log(`[Outbox] Wrote file to OneDrive (${buf.length} bytes): ${relAllSegs.join('/')}`);
      } else {
        throw new Error(`Unsupported action: ${item.action}`);
      }

      const onedriveUrl = buildOneDriveWebUrl(webBase, relAllSegs);
      await postJson(`${apiBase}/api/site-docs/outbox/${encodeURIComponent(item.id)}/ack`, adminKey, {
        status: 'SYNCED',
        onedrive_url: onedriveUrl
      });
      processed++;
    } catch (err) {
      console.error(`[Outbox] Failed item ${item.id}: ${err.message}`);
      try {
        await postJson(`${apiBase}/api/site-docs/outbox/${encodeURIComponent(item.id)}/ack`, adminKey, {
          status: 'FAILED',
          error: err.message
        });
      } catch {
        // ignore ack failure
      }
    }
  }
  return processed;
}

async function main() {
  const cli = parseArgs(process.argv.slice(2));
  const docsRoot = cli.root || process.env.ONEDRIVE_DOCS_ROOT || autoFindDocsRoot();
  const apiBase = (cli.api || process.env.WMS_API_URL || 'https://ops.akitchen.site').replace(/\/+$/, '');
  const adminKey = cli.key || process.env.ADMIN_KEY || '';
  const webBase = cli.webBase || process.env.ONEDRIVE_WEB_BASE_URL ||
    'https://tanlonggroup365-my.sharepoint.com/personal/daitt_sibafood_vn/Documents/A.Kitchen/10.H%E1%BB%92%20S%C6%A0%20PH%C3%81P%20L%C3%9D';

  if (!docsRoot || !fs.existsSync(docsRoot)) {
    console.error('[ERROR] Khong tim thay thu muc OneDrive "10.HỒ SƠ PHÁP LÝ".');
    console.error('Hay truyen duong dan bang co: --root "C:\\Duong\\Dan\\Toi\\10.HỒ SƠ PHÁP LÝ"');
    process.exit(1);
  }

  // Phase 1: Pull pending uploads / new folders from WebApp and write to local OneDrive folder
  if (!cli.dryRun && adminKey) {
    await processPendingOutbox(docsRoot, apiBase, adminKey, webBase);
  }

  // Phase 2: Scan local OneDrive folder and sync full index back to WebApp
  console.log(`[Sync] Scanning folder: ${docsRoot}`);
  const { items, siteRootFolders } = walkDirectory(docsRoot, webBase);

  // Group by site_code
  const bySite = new Map();
  for (const item of items) {
    if (!bySite.has(item.site_code)) bySite.set(item.site_code, []);
    bySite.get(item.site_code).push(item);
  }

  console.log(`[Sync] Found ${items.length} files across ${bySite.size} site group(s): ${Array.from(bySite.keys()).join(', ')}`);

  if (cli.dryRun) {
    console.log('[Dry-Run] Sample items:', JSON.stringify(items.slice(0, 5), null, 2));
    return;
  }

  if (!adminKey) {
    console.error('[ERROR] Thieu ADMIN_KEY. Hay dat trong file .env hoac truyen --key "<ADMIN_KEY>".');
    process.exit(1);
  }

  // 1. Sync root OneDrive folder links for each discovered site
  for (const [siteCode, info] of siteRootFolders.entries()) {
    try {
      await postJson(`${apiBase}/api/site-docs/folder-link`, adminKey, info);
      console.log(`[FolderLink] Updated root link for ${siteCode}`);
    } catch (err) {
      console.warn(`[FolderLink] Warning for ${siteCode}: ${err.message}`);
    }
  }

  // 2. Sync files per site in chunks of 50 (first chunk uses replace_site so removed files disappear)
  const CHUNK_SIZE = 50;
  let totalUpserted = 0;

  for (const [siteCode, siteItems] of bySite.entries()) {
    for (let i = 0; i < siteItems.length; i += CHUNK_SIZE) {
      const chunk = siteItems.slice(i, i + CHUNK_SIZE);
      const mode = i === 0 && siteCode !== 'ALL' ? 'replace_site' : 'upsert';
      const result = await postJson(`${apiBase}/api/site-docs/sync`, adminKey, {
        mode,
        site_code: siteCode,
        items: chunk
      });
      totalUpserted += Number(result.upserted || 0);
    }
    console.log(`[Sync] ${siteCode}: synced ${siteItems.length} files`);
  }

  console.log(`[DONE] Synced ${totalUpserted} documents to ${apiBase}/api/site-docs/sync at ${new Date().toLocaleString('vi-VN')}`);
}

main().catch((err) => {
  console.error('[Sync Failed]', err?.message || err);
  process.exit(1);
});

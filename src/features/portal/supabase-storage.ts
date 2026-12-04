/**
 * Supabase Storage Helper cho Chứng Từ & Hình Ảnh Nghiệp Vụ
 * Bucket: vouchers (Public read/upload trên project AkitchenOperations)
 */

export const SUPABASE_STORAGE_URL = 'https://alqcojnxshfylheovdgw.supabase.co';
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFscWNvam54c2hmeWxoZW92ZGd3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTA3NzgzMDUsImV4cCI6MjEwNjM1NDMwNX0.OVSgKhAMzXYmUDHTv4a8JwkfpaK_k9Q3p2HOjEM8MAk';
export const VOUCHERS_BUCKET = 'vouchers';

export interface UploadedSupabaseFile {
  name: string;
  url: string;
  type: string;
  size: number;
  storagePath: string;
}

function sanitizeFileName(name: string): string {
  const normalized = (name || 'file')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
  return normalized.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
}

export function isImageFile(fileName?: string, fileType?: string, fileLink?: string): boolean {
  if (fileType && fileType.toLowerCase().startsWith('image/')) return true;
  const imgExtRegex = /\.(jpe?g|png|gif|webp|bmp|svg)(\?.*)?$/i;
  if (fileName && imgExtRegex.test(fileName)) return true;
  if (fileLink && imgExtRegex.test(fileLink)) return true;
  return false;
}

export function resolveVoucherImageThumbUrl(file: {
  file_name?: string;
  file_type?: string;
  file_link?: string;
}): string {
  const link = (file.file_link || '').trim();
  if (!link || link === 'https://drive.google.com/sample') return '';

  const isImg = isImageFile(file.file_name, file.file_type, link);
  if (!isImg) return '';

  const driveMatch = link.match(/\/d\/([^/?]+)/);
  if (driveMatch && driveMatch[1]) {
    return `https://drive.google.com/thumbnail?id=${driveMatch[1]}&sz=w600`;
  }

  return link;
}

/**
 * Tự động nén & thu nhỏ kích thước ảnh (max 1600px, quality 0.82) trên trình duyệt
 * trước khi tải lên Supabase Storage để upload nhanh trên mạng 4G/Mobile.
 */
async function compressImageIfNeeded(file: File): Promise<File> {
  try {
    const type = (file.type || '').toLowerCase();
    const isCompressible = type === 'image/jpeg' || type === 'image/jpg' || type === 'image/png' || type === 'image/webp';
    if (!isCompressible || file.size <= 350 * 1024 || typeof document === 'undefined') {
      return file;
    }

    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) return file;

    const maxDim = 1600;
    let { width, height } = bitmap;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const targetType = type === 'image/png' ? 'image/webp' : 'image/jpeg';
    const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, targetType, 0.82));
    if (!blob || blob.size >= file.size) {
      return file;
    }

    const ext = targetType === 'image/webp' ? '.webp' : '.jpg';
    const baseName = file.name.replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}${ext}`, { type: targetType, lastModified: Date.now() });
  } catch {
    return file;
  }
}

function inferMimeType(fileName: string, rawType?: string): string {
  const t = String(rawType || '').trim().toLowerCase();
  if (t && t !== 'application/octet-stream') return t;
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const map: Record<string, string> = {
    pdf: 'application/pdf',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    doc: 'application/msword'
  };
  return map[ext] || 'application/octet-stream';
}

export async function validatePdfFileIfNeeded(file: File): Promise<boolean> {
  const isPdf = /\.pdf$/i.test(file.name) || (file.type || '').toLowerCase() === 'application/pdf';
  if (!isPdf) return true;
  try {
    const headerBuf = await file.slice(0, 5).arrayBuffer();
    const magic = String.fromCharCode(...new Uint8Array(headerBuf));
    return magic === '%PDF-';
  } catch {
    return true;
  }
}

export async function uploadVoucherFileToSupabase(
  rawFile: File,
  folderPrefix?: string
): Promise<UploadedSupabaseFile> {
  const validPdf = await validatePdfFileIfNeeded(rawFile);
  if (!validPdf) {
    throw new Error(`Tệp "${rawFile.name}" không phải file PDF hợp lệ (nội dung bị hỏng). Vui lòng tải lại file PDF gốc rồi thử lại.`);
  }

  const file = await compressImageIfNeeded(rawFile);
  const contentType = inferMimeType(file.name, file.type);
  const now = new Date();
  const dateFolder = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const cleanFolder = sanitizeFileName(folderPrefix || 'chung-tu').replace(/\.+/g, '') || 'chung-tu';
  const rand = Math.random().toString(36).slice(2, 8);
  const safeName = sanitizeFileName(file.name);
  const storagePath = `${cleanFolder}/${dateFolder}/${Date.now()}_${rand}_${safeName}`;
  const encodedPath = storagePath.split('/').map(encodeURIComponent).join('/');

  const uploadUrl = `${SUPABASE_STORAGE_URL}/storage/v1/object/${VOUCHERS_BUCKET}/${encodedPath}`;
  const resp = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': contentType,
      'x-upsert': 'true'
    },
    body: file
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Upload Supabase Storage thất bại (${resp.status}): ${errText || resp.statusText}`);
  }

  const publicUrl = `${SUPABASE_STORAGE_URL}/storage/v1/object/public/${VOUCHERS_BUCKET}/${encodedPath}`;
  return {
    name: file.name,
    url: publicUrl,
    type: contentType,
    size: file.size,
    storagePath
  };
}

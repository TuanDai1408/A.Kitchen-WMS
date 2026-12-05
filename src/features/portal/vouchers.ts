import { VoucherFileItem, VoucherPayload } from './types';
import { escapeHtml } from '@/ts/utils/formatters';
import { uploadVoucherFileToSupabase, isImageFile, validatePdfFileIfNeeded } from './supabase-storage';
import { forwardVoucherToTeams, applyTeamsDefaultToggle } from './teams-channels';

export let uploadedFiles: VoucherFileItem[] = [];

declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;
declare const showToast: (msg: string, type?: string) => void;
declare const openGeneralModal: (title: string, bodyHtml: string) => void;
declare const closeGeneralModal: () => void;
declare const switchTab: (tabId: string) => void;
declare const exportStyledExcel: (fileName: string, sheetName: string, headers: string[], dataRows: any[][], numCols?: number[], codeCols?: number[]) => void;
declare const XLSX: any;
declare const lucide: any;
declare const App: any;

export function switchVoucherSubView(view: 'upload' | 'search'): void {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const uploadEl = document.getElementById('ctUploadSubView');
  const searchEl = document.getElementById('ctSearchSubView');
  const btnUpload = document.getElementById('btnSubTabVoucherUpload');
  const btnSearch = document.getElementById('btnSubTabVoucherSearch');

  const activeCls = 'pb-2.5 pt-1 border-b-2 border-brand-500 text-brand-600 dark:text-brand-400 font-bold text-xs flex items-center gap-2 shrink-0 transition-all';
  const inactiveCls = 'pb-2.5 pt-1 border-b-2 border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 font-medium text-xs flex items-center gap-2 shrink-0 transition-all';

  if (btnUpload && typeof w.canAccessRawTab === 'function' && !w.canAccessRawTab('portal-voucher')) {
    btnUpload.classList.add('hidden');
    if (view === 'upload') view = 'search';
  } else if (btnUpload) {
    btnUpload.classList.remove('hidden');
  }

  if (view === 'search') {
    if (uploadEl) uploadEl.classList.add('hidden');
    if (searchEl) searchEl.classList.remove('hidden');
    if (btnUpload) btnUpload.className = inactiveCls;
    if (btnSearch) btnSearch.className = activeCls;
    if (typeof w.searchVouchers === 'function') w.searchVouchers();
  } else {
    if (uploadEl) uploadEl.classList.remove('hidden');
    if (searchEl) searchEl.classList.add('hidden');
    if (btnUpload) btnUpload.className = activeCls;
    if (btnSearch) btnSearch.className = inactiveCls;
    if (typeof w.loadSiteTeamsChannels === 'function') w.loadSiteTeamsChannels();
  }

  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    const root = document.getElementById('portal-voucher');
    if (root) lucide.createIcons({ root });
  }
}

export async function onChonFile(input: HTMLInputElement): Promise<void> {
  const files = Array.from(input.files || []);
  const maxBytes = 20 * 1024 * 1024; // 20MB
  const list = (typeof window !== 'undefined' && (window as any).uploadedFiles) ? (window as any).uploadedFiles : uploadedFiles;
  for (const f of files) {
    if (f.size > maxBytes) {
      if (typeof showToast === 'function') {
        showToast(`File "${f.name}" vượt quá 20MB, vui lòng chọn file nhỏ hơn.`);
      }
      continue;
    }
    const validPdf = await validatePdfFileIfNeeded(f);
    if (!validPdf) {
      if (typeof showToast === 'function') {
        showToast(`File "${f.name}" bị lỗi định dạng PDF (không thể mở xem). Vui lòng tải lại file PDF hợp lệ trước khi tải lên!`, 'error');
      }
      continue;
    }
    const previewUrl = URL.createObjectURL(f);
    const inferredType = f.type || (/\.pdf$/i.test(f.name) ? 'application/pdf' : 'application/octet-stream');
    list.push({ name: f.name, size: f.size, type: inferredType, previewUrl, file: f });
  }
  renderUploadedFiles();
  input.value = '';
}

export function onSelectFiles(input: HTMLInputElement): void {
  void onChonFile(input);
}

export function renderUploadedFiles(): void {
  const el = document.getElementById('ctFileList');
  if (!el) return;
  const list = (typeof window !== 'undefined' && (window as any).uploadedFiles) ? (window as any).uploadedFiles : uploadedFiles;
  if (!list.length) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = list.map((f: any, i: number) => {
    const viewHref = f.previewUrl || f.url || '';
    const isImg = isImageFile(f.name, f.type, viewHref);
    const isPdf = (f.type || '').toLowerCase() === 'application/pdf' || /\.pdf(\?.*)?$/i.test(f.name || '');
    const safeHref = escapeHtml(viewHref);
    const safeName = escapeHtml(f.name || 'Tệp đính kèm');
    const safeType = escapeHtml(f.type || (isPdf ? 'application/pdf' : 'application/octet-stream'));
    const canInlinePreview = Boolean(viewHref && (isImg || isPdf));

    return `
      <div class="flex items-center justify-between p-2.5 bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-800 rounded-xl text-xs gap-2.5">
        <div class="flex items-center gap-2.5 overflow-hidden min-w-0">
          ${isImg && viewHref ? `
            <img src="${safeHref}" alt="${safeName}" class="w-10 h-10 rounded-lg object-cover border border-gray-200 dark:border-gray-700 shrink-0 cursor-pointer" onclick="openImageLightbox('${safeHref}', '${safeName}', '${safeType}')">
          ` : `
            <div class="w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${isPdf ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900' : 'bg-brand-50 dark:bg-brand-950/40 text-brand-600 dark:text-brand-400 border border-brand-200 dark:border-brand-900'}">
              <i data-lucide="file-text" class="w-4 h-4"></i>
            </div>
          `}
          <div class="min-w-0">
            <div class="font-bold text-gray-800 dark:text-gray-100 truncate">${safeName}</div>
            <div class="text-gray-400 dark:text-gray-500 font-mono tabular-nums text-[11px]">${Math.max(1, Math.round((f.size || 0) / 1024))} KB</div>
          </div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          ${canInlinePreview ? `
            <button type="button" onclick="openImageLightbox('${safeHref}', '${safeName}', '${safeType}')" class="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 font-semibold text-xs">Xem</button>
          ` : (viewHref ? `
            <a href="${safeHref}" download="${safeName}" class="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold text-xs">Tải xem</a>
          ` : '')}
          <button type="button" onclick="removeFile(${i})" class="text-rose-600 hover:text-rose-800 font-bold px-2 py-1 text-xs">Xóa</button>
        </div>
      </div>
    `;
  }).join('');
  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

export function removeFile(i: number): void {
  const list = (typeof window !== 'undefined' && (window as any).uploadedFiles) ? (window as any).uploadedFiles : uploadedFiles;
  const removed = list[i];
  if (removed && removed.previewUrl && removed.previewUrl.startsWith('blob:')) {
    try { URL.revokeObjectURL(removed.previewUrl); } catch {}
  }
  list.splice(i, 1);
  renderUploadedFiles();
}

export function resetChungTuForm(): void {
  const ncc = document.getElementById('ctNCC') as HTMLInputElement | null; if (ncc) ncc.value = '';
  const giao = document.getElementById('ctNguoiGiao') as HTMLInputElement | null; if (giao) giao.value = '';
  const nhan = document.getElementById('ctNguoiNhan') as HTMLInputElement | null; if (nhan) nhan.value = '';
  const ghiChu = document.getElementById('ctGhiChu') as HTMLInputElement | null; if (ghiChu) ghiChu.value = '';
  const fileInput = document.getElementById('ctFile') as HTMLInputElement | null; if (fileInput) fileInput.value = '';
  const list = (typeof window !== 'undefined' && (window as any).uploadedFiles) ? (window as any).uploadedFiles : uploadedFiles;
  list.forEach((f: any) => {
    if (f && f.previewUrl && f.previewUrl.startsWith('blob:')) {
      try { URL.revokeObjectURL(f.previewUrl); } catch {}
    }
  });
  list.length = 0;
  uploadedFiles.length = 0;
  if (typeof window !== 'undefined') (window as any).uploadedFiles = uploadedFiles;
  renderUploadedFiles();
  applyTeamsDefaultToggle(true);
  if (typeof showToast === 'function') {
    showToast('Đã làm mới form chứng từ');
  }
}

export function resetVoucherForm(): void {
  resetChungTuForm();
}

export async function luuChungTuForm(): Promise<void> {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const globalBranch = ((document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value || String(w.App?.currentBranch || '')).trim();
  const ctSiteEl = document.getElementById('ctSite') as HTMLSelectElement | null;
  let site = ctSiteEl?.value || '';
  if (globalBranch) {
    if (globalBranch.toUpperCase() === 'ALL') {
      site = 'ALL';
    } else if (!site || !site.toUpperCase().includes(globalBranch.toUpperCase())) {
      const sitesList = typeof w.getAppSitesList === 'function' ? w.getAppSitesList() : [];
      const matched = sitesList.find((s: any) => String(s.code || '').toUpperCase() === globalBranch.toUpperCase());
      site = matched ? (matched.ten || matched.name || globalBranch) : globalBranch;
      if (ctSiteEl && site) {
        ctSiteEl.innerHTML = `<option value="${escapeHtml(site)}" selected>${escapeHtml(site)}</option>`;
        ctSiteEl.value = site;
      }
    }
  }
  const loai = (document.getElementById('ctLoai') as HTMLSelectElement | null)?.value || '';
  const ngayXuat = (document.getElementById('ctNgayXuat') as HTMLInputElement | null)?.value || '';
  const ngayNhan = (document.getElementById('ctNgayNhan') as HTMLInputElement | null)?.value || '';

  if (!site || site.toUpperCase() === 'ALL' || site.toLowerCase().includes('tất cả')) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn một Điểm bán (Site) cụ thể trước khi lưu chứng từ!', 'warning');
    return;
  }
  if (!loai) {
    if (typeof showToast === 'function') showToast('Vui lòng chọn Loại hóa đơn / chứng từ!');
    return;
  }
  if (!ngayXuat || !ngayNhan) {
    if (typeof showToast === 'function') showToast('Vui lòng nhập Ngày xuất và Ngày nhận!');
    return;
  }

  if (typeof showLoading === 'function') showLoading('Đang lưu chứng từ & tệp đính kèm...');
  const btn = document.getElementById('btnLuuCT') as HTMLButtonElement | null;
  if (btn) btn.disabled = true;

  try {
    const userEmail = (typeof App !== 'undefined' && App.user) ? App.user.email : 'Thủ kho Site';
    const currentFiles = (typeof window !== 'undefined' && (window as any).uploadedFiles) ? (window as any).uploadedFiles : uploadedFiles;

    const uploadedResults: Array<{ name: string; url: string; type?: string }> = [];
    if (currentFiles && currentFiles.length > 0) {
      for (let idx = 0; idx < currentFiles.length; idx++) {
        const item = currentFiles[idx];
        if (item.file) {
          if (typeof showLoading === 'function') {
            showLoading(`Đang tải ảnh/tệp (${idx + 1}/${currentFiles.length}) lên Supabase...`);
          }
          const uploaded = await uploadVoucherFileToSupabase(item.file, site);
          uploadedResults.push({ name: uploaded.name, url: uploaded.url, type: uploaded.type });
        } else if (item.url && item.url !== 'https://drive.google.com/sample') {
          uploadedResults.push({ name: item.name, url: item.url, type: item.type });
        }
      }
    }

    if (typeof showLoading === 'function') showLoading('Đang lưu chứng từ vào cơ sở dữ liệu...');

    const payload: VoucherPayload = {
      site,
      loaiHoaDon: loai,
      ngayXuat,
      ngayNhan,
      nhaCungCap: (document.getElementById('ctNCC') as HTMLInputElement | null)?.value.trim() || '',
      nguoiGiao: (document.getElementById('ctNguoiGiao') as HTMLInputElement | null)?.value.trim() || '',
      nguoiNhan: (document.getElementById('ctNguoiNhan') as HTMLInputElement | null)?.value.trim() || '',
      ghiChu: (document.getElementById('ctGhiChu') as HTMLInputElement | null)?.value.trim() || '',
      nguoiNhap: userEmail,
      files: uploadedResults
    };

    const res = await fetch('/api/voucher', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (json.success) {
      const maCT = json.data ? json.data.maCT : 'CT-SUCCESS';

      // Optional: Chuyển tiếp chứng từ lên Group Microsoft Teams của Site
      const forwardToggle = document.getElementById('ctForwardTeamsToggle') as HTMLInputElement | null;
      const forwardSiteSel = document.getElementById('ctForwardTeamsSite') as HTMLSelectElement | null;
      let teamsStatusHtml = '';

      if (forwardToggle && forwardToggle.checked && forwardSiteSel && forwardSiteSel.value) {
        if (typeof showLoading === 'function') showLoading('Đang chuyển tiếp chứng từ lên Group Microsoft Teams...');
        const fwd = await forwardVoucherToTeams({
          targetSiteCode: forwardSiteSel.value,
          maCT,
          siteName: site,
          loaiHoaDon: loai,
          ngayXuat,
          ngayNhan,
          nhaCungCap: payload.nhaCungCap,
          nguoiGiao: payload.nguoiGiao,
          nguoiNhan: payload.nguoiNhan,
          ghiChu: payload.ghiChu,
          nguoiNhap: userEmail,
          files: uploadedResults
        });

        const rawChannelUrl = fwd.channel?.channel_url || '';
        const safeChannelUrl = /^https:\/\/(teams\.microsoft\.com|teams\.live\.com)\//i.test(rawChannelUrl) ? rawChannelUrl : '';
        const channelLabel = escapeHtml(fwd.channel?.site_label || forwardSiteSel.value);
        const channelName = escapeHtml(fwd.channel?.channel_name || '');

        if (fwd.status === 'sent') {
          teamsStatusHtml = `
            <div class="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50/70 dark:bg-emerald-950/30 text-left text-xs text-emerald-800 dark:text-emerald-200 space-y-1.5">
              <div class="font-semibold">✓ Đã tự động chuyển tiếp lên Microsoft Teams (${channelLabel})</div>
              <div class="text-[11px] opacity-90">Thông tin chứng từ kèm ${uploadedResults.length} tệp/ảnh đã được đăng lên kênh <b>${channelName}</b>.</div>
              ${safeChannelUrl ? `<a href="${escapeHtml(safeChannelUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 font-semibold underline underline-offset-2 pt-0.5">Mở kênh Teams để xem</a>` : ''}
            </div>
          `;
        } else if (fwd.status === 'copied_manual' || fwd.status === 'webhook_error') {
          teamsStatusHtml = `
            <div class="p-3 rounded-xl border border-indigo-200 dark:border-indigo-800/50 bg-indigo-50/60 dark:bg-indigo-950/30 text-left text-xs text-indigo-900 dark:text-indigo-200 space-y-2">
              <div class="font-semibold">${fwd.status === 'webhook_error' ? 'Không thể đẩy tự động qua Webhook' : 'Đã sao chép sẵn nội dung & link chứng từ'}</div>
              <div class="text-[11px] opacity-90">
                ${fwd.status === 'webhook_error' && fwd.error ? escapeHtml(fwd.error) + ' — ' : ''}
                Bấm mở kênh <b>${channelName || channelLabel}</b> rồi dán (<b>Ctrl+V</b>) để gửi ngay mà không cần tải lại ảnh.
              </div>
              <div class="flex flex-wrap items-center gap-2 pt-0.5">
                ${safeChannelUrl ? `<a href="${escapeHtml(safeChannelUrl)}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs inline-flex items-center gap-1">Mở Group Teams ${channelLabel}</a>` : ''}
                <button type="button" onclick="copyLastVoucherTeamsMessage()" class="px-3 py-1.5 rounded-lg bg-white dark:bg-gray-900 border border-indigo-200 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 font-semibold text-xs">Copy lại nội dung</button>
              </div>
            </div>
          `;
        }
      }

      if (typeof openGeneralModal === 'function') {
        openGeneralModal('Lưu Chứng Từ Thành Công', `
          <div class="text-center py-3 space-y-3">
            <div class="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto text-lg font-bold">✓</div>
            <div class="text-base font-semibold text-gray-800 dark:text-gray-100">Chứng từ đã được lưu vào hệ thống!</div>
            <div class="text-xs text-gray-500 dark:text-gray-400 font-mono tabular-nums">Mã chứng từ: <b class="text-brand-600 text-sm">${escapeHtml(maCT)}</b> · ${uploadedResults.length} tệp đính kèm</div>
            ${teamsStatusHtml}
            <div class="flex items-center justify-center gap-2 pt-1">
              <button onclick="closeGeneralModal()" class="btn btn-secondary text-xs">Đóng</button>
              <button onclick="closeGeneralModal(); switchVoucherSubView('search');" class="btn btn-primary text-xs">
                Đến Tra Cứu Chứng Từ
              </button>
            </div>
          </div>
        `);
      }
      resetChungTuForm();
    } else {
      if (typeof showToast === 'function') showToast('Lỗi: ' + (json.error || 'Không thể lưu chứng từ'));
    }
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối: ' + err.message);
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
    if (btn) btn.disabled = false;
  }
}

export function saveVoucher(): Promise<void> {
  return luuChungTuForm();
}

export function taiTemplateChungTu(): void {
  const headers = [
    'Mã Site', 'Tên Site', 'Loại hóa đơn', 'Ngày xuất hóa đơn (yyyy-mm-dd)',
    'Ngày nhận hàng (yyyy-mm-dd)', 'Nhà cung cấp', 'Người giao', 'Người nhận',
    'Ghi chú', 'Link ảnh (Drive)'
  ];
  const sampleRows = [
    [
      'K001', 'K001 - MN Bếp Ăn Đại Học Hùng Vương', 'Hóa đơn GTGT', '2026-11-15',
      '2026-11-15', 'Công ty TNHH Thực Phẩm Sạch', 'Nguyễn Văn Giao', 'Trần Thị Nhận',
      'Hàng giao đủ số lượng, bao bì nguyên vẹn', 'https://drive.google.com/file/d/1sample1/view'
    ]
  ];
  if (typeof exportStyledExcel === 'function') {
    exportStyledExcel('Template_Import_Chung_Tu.xlsx', 'ImportChungTu', headers, sampleRows, [], [0, 3, 4]);
    if (typeof showToast === 'function') showToast('Đã tải template Excel import chứng từ về máy!');
  }
}

export function importExcelChungTu(input: HTMLInputElement): void {
  const file = input.files && input.files[0];
  if (!file) return;
  const infoEl = document.getElementById('importInfo');
  const resEl = document.getElementById('importResult');
  if (infoEl) infoEl.textContent = `Đang đọc file: ${file.name}...`;

  const reader = new FileReader();
  reader.onload = async function (e: ProgressEvent<FileReader>) {
    try {
      const data = new Uint8Array(e.target?.result as ArrayBuffer);
      const workbook = XLSX.read(data, { type: 'array' });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows: any[] = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

      if (!rows.length) {
        if (typeof showToast === 'function') showToast('File Excel không có dòng dữ liệu nào!');
        if (infoEl) infoEl.textContent = '';
        input.value = '';
        return;
      }

      const userEmail = (typeof App !== 'undefined' && App.user) ? App.user.email : 'Import Excel';
      const items = rows.map((r) => {
        const siteVal = r['Tên Site'] || r['Site'] || r['Mã Site'] || '';
        const loaiVal = r['Loại hóa đơn'] || r['Loại chứng từ'] || 'Hóa đơn GTGT';
        const ngayXuat = r['Ngày xuất hóa đơn (yyyy-mm-dd)'] || r['Ngày xuất'] || '';
        const ngayNhan = r['Ngày nhận hàng (yyyy-mm-dd)'] || r['Ngày nhận'] || '';
        const ncc = r['Nhà cung cấp'] || '';
        const giao = r['Người giao'] || '';
        const nhan = r['Người nhận'] || '';
        const ghiChu = r['Ghi chú'] || '';
        const linkAnh = r['Link ảnh (Drive)'] || r['Link ảnh'] || '';

        return {
          site: siteVal,
          loaiHoaDon: loaiVal,
          ngayXuat,
          ngayNhan,
          nhaCungCap: ncc,
          nguoiGiao: giao,
          nguoiNhan: nhan,
          ghiChu,
          linkAnh,
          nguoiNhap: userEmail
        };
      }).filter((it) => it.site && it.loaiHoaDon);

      if (!items.length) {
        if (typeof showToast === 'function') showToast('Không tìm thấy dòng nào hợp lệ (cần có Site và Loại hóa đơn)!');
        if (infoEl) infoEl.textContent = '';
        input.value = '';
        return;
      }

      if (typeof showLoading === 'function') showLoading(`Đang import ${items.length} chứng từ vào D1...`);
      const resp = await fetch('/api/vouchers/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items })
      });
      const json = await resp.json();
      if (json.success) {
        if (infoEl) infoEl.textContent = '';
        if (resEl) {
          resEl.innerHTML = `
            <div class="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center justify-between">
              <span>✓ <b>Thành công:</b> Đã import ${json.count} chứng từ vào hệ thống Cloudflare D1.</span>
              <button onclick="switchVoucherSubView('search')" class="underline font-bold">Xem danh sách</button>
            </div>
          `;
        }
        if (typeof showToast === 'function') showToast(`Đã import thành công ${json.count} chứng từ!`);
      } else {
        if (typeof showToast === 'function') showToast('Lỗi: ' + (json.error || 'Không thể import chứng từ'));
      }
    } catch (err: any) {
      if (typeof showToast === 'function') showToast('Lỗi đọc file Excel: ' + err.message);
    } finally {
      if (typeof hideLoading === 'function') hideLoading();
      input.value = '';
    }
  };
  reader.readAsArrayBuffer(file);
}


import { CateringReportImage, CateringReportPayload, CateringStaffRow } from './types';
import { escapeHtml } from '@/ts/utils/formatters';

export let bcAnhFiles: CateringReportImage[] = [];
let bcStaffRows: CateringStaffRow[] = [];
let bcStaffSearchQuery = '';
let bcLastLoadedSite = '';

declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;
declare const showToast: (msg: string, type?: string) => void;
declare const openGeneralModal: (title: string, bodyHtml: string) => void;
declare const closeGeneralModal: () => void;
declare const lucide: any;

function getActiveBcSiteCode(): string {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const globalSel = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value || '';
  const bcSiteVal = (document.getElementById('bcSite') as HTMLSelectElement | null)?.value || '';
  const assigned = w.gCurrentUser?.assignedSite || '';
  const saved = typeof localStorage !== 'undefined' ? (localStorage.getItem('orbit_user_site') || '') : '';

  const pickCode = (raw: string): string => {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (s.toUpperCase() === 'ALL' || s.toLowerCase().includes('tất cả')) return 'ALL';
    const m = s.match(/\b([KD][0-9]{3}|R[0-9]{3})\b/i);
    if (m) return m[1].toUpperCase();
    return s.toUpperCase();
  };

  const canSwitch = typeof w.canUserSwitchSite === 'function' ? w.canUserSwitchSite(w.gCurrentUser) : (w.gCurrentUser?.role === 'ADMIN');
  if (!canSwitch && assigned && assigned.toUpperCase() !== 'ALL') {
    return pickCode(assigned);
  }
  const fromGlobal = pickCode(globalSel);
  if (fromGlobal === 'ALL') return 'ALL';
  if (fromGlobal) return fromGlobal;
  const fromBc = pickCode(bcSiteVal);
  if (fromBc) return fromBc;
  const fromSaved = pickCode(saved);
  if (fromSaved) return fromSaved;
  return 'ALL';
}

export function bcUpdateStaffSummary(): void {
  const badge = document.getElementById('bcStaffSummaryBadge');
  if (!badge) return;
  const total = bcStaffRows.length;
  const present = bcStaffRows.filter(r => (Number(r.work_days) || 0) > 0).length;
  const totalDays = bcStaffRows.reduce((s, r) => s + (Number(r.work_days) || 0), 0);
  const totalOt = bcStaffRows.reduce((s, r) => s + (Number(r.ot_hours) || 0), 0);
  badge.textContent = `Có mặt: ${present}/${total} NV • Tổng công: ${Math.round(totalDays * 100) / 100} • OT: ${Math.round(totalOt * 100) / 100} giờ`;
}

export function bcRenderStaffList(): void {
  const tbody = document.getElementById('bcStaffTableBody');
  const mob = document.getElementById('bcStaffMobileList');
  const q = bcStaffSearchQuery.toLowerCase().trim();

  const indexed = bcStaffRows.map((row, idx) => ({ row, idx }));
  const filtered = q
    ? indexed.filter(({ row }) =>
        row.emp_code.toLowerCase().includes(q) ||
        row.full_name.toLowerCase().includes(q) ||
        (row.job_title || '').toLowerCase().includes(q)
      )
    : indexed;

  bcUpdateStaffSummary();

  const siteCode = getActiveBcSiteCode();
  if (!bcStaffRows.length) {
    const emptyMsg = siteCode === 'ALL'
      ? 'Vui lòng chọn một Điểm bán (Site) cụ thể trên thanh điều hướng phía trên để tải danh sách nhân viên ca bếp.'
      : `Chưa có nhân viên đang làm việc nào thuộc site ${escapeHtml(siteCode)} trong danh mục Quản lý nhân sự.`;
    if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="p-6 text-center text-xs text-gray-500 dark:text-gray-400">${emptyMsg}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-4 text-center text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-900/40 rounded-xl border border-gray-200 dark:border-gray-800">${emptyMsg}</div>`;
    return;
  }

  if (!filtered.length) {
    const noMatch = 'Không tìm thấy nhân viên nào khớp từ khóa lọc.';
    if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="p-6 text-center text-xs text-gray-400">${noMatch}</td></tr>`;
    if (mob) mob.innerHTML = `<div class="p-4 text-center text-xs text-gray-400 bg-gray-50 dark:bg-gray-900/40 rounded-xl border border-gray-200 dark:border-gray-800">${noMatch}</div>`;
    return;
  }

  if (tbody) {
    tbody.innerHTML = filtered.map(({ row, idx }, displayIdx) => `
      <tr class="hover:bg-gray-50/70 dark:hover:bg-gray-800/40 transition-colors">
        <td class="p-2.5 text-center font-mono text-xs text-gray-500">${displayIdx + 1}</td>
        <td class="p-2.5 font-mono font-bold text-xs text-brand-600 dark:text-brand-400 whitespace-nowrap">${escapeHtml(row.emp_code)}</td>
        <td class="p-2.5 text-xs font-semibold text-gray-900 dark:text-white">${escapeHtml(row.full_name)}</td>
        <td class="p-2.5 text-xs text-gray-600 dark:text-gray-300">${escapeHtml(row.job_title || '—')}</td>
        <td class="p-2.5 text-center">
          <input
            type="number"
            min="0"
            max="2"
            step="0.5"
            value="${row.work_days}"
            data-staff-idx="${idx}"
            data-staff-field="work_days"
            oninput="bcUpdateStaffField(${idx}, 'work_days', this.value)"
            class="input num text-center font-semibold w-24 mx-auto py-1 text-xs"
            title="Nếu đi làm thì để số 1, nghỉ để 0"
          >
        </td>
        <td class="p-2.5 text-center">
          <input
            type="number"
            min="0"
            max="24"
            step="0.5"
            value="${row.ot_hours}"
            data-staff-idx="${idx}"
            data-staff-field="ot_hours"
            oninput="bcUpdateStaffField(${idx}, 'ot_hours', this.value)"
            class="input num text-center font-medium w-24 mx-auto py-1 text-xs"
            title="Số giờ tăng ca (OT)"
          >
        </td>
      </tr>
    `).join('');
  }

  if (mob) {
    mob.innerHTML = filtered.map(({ row, idx }, displayIdx) => `
      <div class="p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-900/40 space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="text-[11px] font-mono text-gray-400">#${displayIdx + 1}</span>
              <span class="font-mono font-bold text-xs text-brand-600 dark:text-brand-400">${escapeHtml(row.emp_code)}</span>
            </div>
            <div class="font-semibold text-xs text-gray-900 dark:text-white mt-0.5">${escapeHtml(row.full_name)}</div>
            <div class="text-[11px] text-gray-500 dark:text-gray-400">${escapeHtml(row.job_title || '—')}</div>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2.5">
          <div>
            <label class="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">Ngày công (Đi làm = 1)</label>
            <input
              type="number"
              min="0"
              max="2"
              step="0.5"
              value="${row.work_days}"
              data-staff-idx="${idx}"
              data-staff-field="work_days"
              oninput="bcUpdateStaffField(${idx}, 'work_days', this.value)"
              class="input num text-center font-semibold w-full py-1.5 text-xs"
            >
          </div>
          <div>
            <label class="block text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1">Số giờ OT</label>
            <input
              type="number"
              min="0"
              max="24"
              step="0.5"
              value="${row.ot_hours}"
              data-staff-idx="${idx}"
              data-staff-field="ot_hours"
              oninput="bcUpdateStaffField(${idx}, 'ot_hours', this.value)"
              class="input num text-center font-medium w-full py-1.5 text-xs"
            >
          </div>
        </div>
      </div>
    `).join('');
  }
}

export function bcUpdateStaffField(idx: number, field: 'work_days' | 'ot_hours', rawValue: string): void {
  const row = bcStaffRows[idx];
  if (!row) return;
  const num = Math.max(0, parseFloat(rawValue) || 0);
  if (field === 'work_days') {
    row.work_days = Math.min(2, num);
  } else {
    row.ot_hours = Math.min(24, num);
  }
  // Sync mirrored desktop/mobile inputs without destroying focus
  document.querySelectorAll<HTMLInputElement>(`input[data-staff-idx="${idx}"][data-staff-field="${field}"]`).forEach(el => {
    if (document.activeElement !== el) {
      el.value = String(row[field]);
    }
  });
  bcUpdateStaffSummary();
}

export function bcSetAllWorkDays(val: number): void {
  const cleanVal = Math.max(0, Number(val) || 0);
  bcStaffRows.forEach(r => {
    r.work_days = cleanVal;
  });
  bcRenderStaffList();
}

export function bcFilterStaffList(query: string): void {
  bcStaffSearchQuery = String(query || '');
  bcRenderStaffList();
}

export async function loadBcStaffList(forceReload = false): Promise<void> {
  const siteCode = getActiveBcSiteCode();
  const siteBadge = document.getElementById('bcStaffSiteBadge');
  if (siteBadge) {
    siteBadge.textContent = siteCode === 'ALL' ? 'Chưa chọn Site cụ thể' : `Site: ${siteCode}`;
  }

  if (!forceReload && bcLastLoadedSite === siteCode && bcStaffRows.length > 0) {
    bcRenderStaffList();
    return;
  }

  const tbody = document.getElementById('bcStaffTableBody');
  if (tbody && siteCode !== 'ALL') {
    tbody.innerHTML = '<tr><td colspan="6" class="p-6 text-center text-xs text-gray-400">Đang tải danh sách nhân viên từ QLNS...</td></tr>';
  }

  if (!siteCode || siteCode === 'ALL') {
    bcStaffRows = [];
    bcLastLoadedSite = 'ALL';
    bcRenderStaffList();
    return;
  }

  try {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    const curEmail = w.gCurrentUser?.email || '';
    const reqHeaders: Record<string, string> = {};
    if (curEmail) reqHeaders['X-User-Email'] = curEmail;
    const res = await fetch(`/api/report/staff?site=${encodeURIComponent(siteCode)}&no-cache=1`, { headers: reqHeaders });
    const json = await res.json();
    if (!json.success) {
      throw new Error(json.error || 'Không tải được danh sách nhân viên');
    }
    const list = Array.isArray(json.data) ? json.data : [];
    bcLastLoadedSite = siteCode;
    if (siteBadge && json.siteName) {
      siteBadge.textContent = json.siteName;
    }
    bcStaffRows = list.map((emp: any) => ({
      id: emp.id,
      emp_code: String(emp.emp_code || ''),
      full_name: String(emp.full_name || ''),
      job_title: String(emp.job_title || ''),
      work_location: String(emp.work_location || ''),
      emp_type: String(emp.emp_type || 'Fulltime'),
      work_days: 1,
      ot_hours: 0
    }));
    bcRenderStaffList();
  } catch (err: any) {
    console.error('loadBcStaffList error:', err);
    bcStaffRows = [];
    bcRenderStaffList();
    if (typeof showToast === 'function') {
      showToast('Lỗi tải danh sách nhân sự ca bếp: ' + err.message, 'error');
    }
  }
}

export function bcNguoiBaoCaoChange(): void {
  const sel = document.getElementById('bcNguoiBaoCao') as HTMLSelectElement | null;
  const khac = document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null;
  if (sel && khac) {
    if (sel.value === 'Khác') {
      khac.classList.remove('hidden');
      khac.focus();
    } else {
      khac.classList.add('hidden');
      khac.value = '';
    }
  }
}

export function tinhTongSuat(): void {
  const keHoach = Math.max(0, parseFloat((document.getElementById('bcKeHoach') as HTMLInputElement | null)?.value || '0') || 0);
  const sang = Math.max(0, parseFloat((document.getElementById('bcSang') as HTMLInputElement | null)?.value || '0') || 0);
  const trua = Math.max(0, parseFloat((document.getElementById('bcTrua') as HTMLInputElement | null)?.value || '0') || 0);
  const chieu = Math.max(0, parseFloat((document.getElementById('bcChieu') as HTMLInputElement | null)?.value || '0') || 0);
  const nv = Math.max(0, parseFloat((document.getElementById('bcNhanVien') as HTMLInputElement | null)?.value || '0') || 0);
  const huy = Math.max(0, parseFloat((document.getElementById('bcHuy') as HTMLInputElement | null)?.value || '0') || 0);
  const luuMau = Math.max(0, parseFloat((document.getElementById('bcLuuMau') as HTMLInputElement | null)?.value || '0') || 0);
  const luuMauHub = Math.max(0, parseFloat((document.getElementById('bcLuuMauHub') as HTMLInputElement | null)?.value || '0') || 0);
  const teamHoTro = Math.max(0, parseFloat((document.getElementById('bcTeamHoTro') as HTMLInputElement | null)?.value || '0') || 0);
  const giaoVien = Math.max(0, parseFloat((document.getElementById('bcGiaoVien') as HTMLInputElement | null)?.value || '0') || 0);
  const suatDu = Math.max(0, parseFloat((document.getElementById('bcSuatDu') as HTMLInputElement | null)?.value || '0') || 0);
  const tong = sang + trua + chieu + nv + huy + luuMau + luuMauHub + teamHoTro + giaoVien + suatDu;
  const tongRound = Math.round(tong);
  const keHoachRound = Math.round(keHoach);
  const chenhLech = tongRound - keHoachRound;

  const tongEl = document.getElementById('bcTong') as HTMLInputElement | null;
  if (tongEl) tongEl.value = tongRound.toLocaleString('vi-VN');

  // Sync top KPI summary strip & sticky action bar
  const kpiPlanEl = document.getElementById('bcKpiPlan');
  const kpiActualEl = document.getElementById('bcKpiActual');
  const kpiDiffEl = document.getElementById('bcKpiDiff');
  const kpiDiffBox = document.getElementById('bcKpiDiffBox');
  const stickyEl = document.getElementById('bcStickySummary');

  const diffLabel =
    keHoachRound === 0 && tongRound === 0
      ? '0'
      : chenhLech === 0
        ? '0 (Khớp)'
        : chenhLech > 0
          ? `+${chenhLech.toLocaleString('vi-VN')}`
          : `${chenhLech.toLocaleString('vi-VN')}`;

  if (kpiPlanEl) kpiPlanEl.textContent = keHoachRound.toLocaleString('vi-VN');
  if (kpiActualEl) kpiActualEl.textContent = tongRound.toLocaleString('vi-VN');
  if (kpiDiffEl) {
    kpiDiffEl.textContent = diffLabel;
    kpiDiffEl.className =
      'text-lg font-bold num mt-0.5 ' +
      (keHoachRound === 0 && tongRound === 0
        ? 'text-slate-700 dark:text-slate-200'
        : chenhLech === 0
          ? 'text-emerald-700 dark:text-emerald-400'
          : chenhLech > 0
            ? 'text-amber-700 dark:text-amber-400'
            : 'text-rose-700 dark:text-rose-400');
  }
  if (kpiDiffBox) {
    kpiDiffBox.className =
      'px-2.5 py-1.5 rounded-lg border ' +
      (keHoachRound === 0 && tongRound === 0
        ? 'bg-white dark:bg-slate-800/70 border-slate-200/60 dark:border-slate-700/60'
        : chenhLech === 0
          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
          : chenhLech > 0
            ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
            : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800');
  }
  if (stickyEl) {
    const diffPillClass =
      keHoachRound === 0 && tongRound === 0
        ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
        : chenhLech === 0
          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
          : chenhLech > 0
            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
            : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300';
    stickyEl.innerHTML = `
      <span class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 font-medium">Kế hoạch: <b class="num text-slate-900 dark:text-white">${keHoachRound.toLocaleString('vi-VN')}</b></span>
      <span class="px-2.5 py-1 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-brand-700 dark:text-brand-300 font-medium">Đã xuất: <b class="num">${tongRound.toLocaleString('vi-VN')}</b></span>
      <span class="px-2.5 py-1 rounded-lg font-medium ${diffPillClass}">Chênh lệch: <b class="num">${diffLabel}</b></span>
    `;
  }

  const diffEl = document.getElementById('bcChenhLech') as HTMLInputElement | null;
  const alertBox = document.getElementById('bcChenhLechAlert');
  const alertText = document.getElementById('bcChenhLechAlertText');

  const baseDiffClass = 'input num text-right font-bold ';
  if (diffEl) {
    if (keHoachRound === 0 && tongRound === 0) {
      diffEl.value = '0';
      diffEl.className = baseDiffClass + 'bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700';
    } else if (chenhLech === 0) {
      diffEl.value = '0 (Khớp)';
      diffEl.className = baseDiffClass + 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800';
    } else if (chenhLech > 0) {
      diffEl.value = `+${chenhLech.toLocaleString('vi-VN')}`;
      diffEl.className = baseDiffClass + 'bg-amber-50/80 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-700';
    } else {
      diffEl.value = `${chenhLech.toLocaleString('vi-VN')}`;
      diffEl.className = baseDiffClass + 'bg-rose-50/80 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 border-rose-300 dark:border-rose-700';
    }
  }

  if (alertBox && alertText) {
    if (chenhLech === 0) {
      alertBox.classList.add('hidden');
      alertText.innerHTML = '';
    } else if (keHoachRound === 0 && tongRound > 0) {
      alertBox.className = 'mt-4 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300';
      alertText.innerHTML = `<b>Lưu ý kế hoạch:</b> Bạn chưa nhập <b>Suất ăn theo kế hoạch</b> (đang là 0) trong khi Tổng suất đã xuất là <b>${tongRound.toLocaleString('vi-VN')} suất</b> (chênh lệch <b>+${tongRound.toLocaleString('vi-VN')}</b>).`;
    } else {
      const pct = keHoachRound > 0 ? Math.round((Math.abs(chenhLech) / keHoachRound) * 1000) / 10 : 0;
      const isOver = chenhLech > 0;
      alertBox.className = isOver
        ? 'mt-4 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200'
        : 'mt-4 p-3.5 rounded-xl border text-xs flex items-start gap-2.5 bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-700 text-rose-900 dark:text-rose-200';
      const directionLabel = isOver ? 'VƯỢT' : 'THẤP HƠN';
      const sign = isOver ? '+' : '-';
      alertText.innerHTML = `<b>Cảnh báo chênh lệch (${sign}${Math.abs(chenhLech).toLocaleString('vi-VN')} suất · ${sign}${pct}%):</b> Tổng suất thực tế đã xuất (<b>${tongRound.toLocaleString('vi-VN')}</b>) đang <b>${directionLabel}</b> so với kế hoạch (<b>${keHoachRound.toLocaleString('vi-VN')}</b>). Vui lòng kiểm tra lại số liệu hoặc ghi rõ nguyên nhân.`;
    }
    if (!alertBox.classList.contains('hidden') && typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
      lucide.createIcons();
    }
  }
}

export function bcChonAnh(input: HTMLInputElement): void {
  const files = Array.from(input.files || []);
  const maxBytes = 20 * 1024 * 1024; // 20MB
  files.forEach((f) => {
    if (f.size > maxBytes) {
      if (typeof showToast === 'function') {
        showToast(`Ảnh "${f.name}" vượt quá 20MB, bỏ qua.`);
      }
      return;
    }
    const url = URL.createObjectURL(f);
    bcAnhFiles.push({ name: f.name, size: f.size, previewUrl: url });
  });
  bcRenderAnh();
  input.value = '';
}

export function bcRenderAnh(): void {
  const el = document.getElementById('bcAnhList');
  if (!el) return;
  const list = (typeof window !== 'undefined' && (window as any).bcAnhFiles) ? (window as any).bcAnhFiles : bcAnhFiles;
  if (!list.length) {
    el.innerHTML = '';
    return;
  }
  el.innerHTML = list.map((im: any, i: number) => `
    <div class="relative group rounded-xl overflow-hidden border border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-800/80 aspect-square">
      <img src="${im.previewUrl}" class="w-full h-full object-cover">
      <button type="button" onclick="bcXoaAnh(${i})" class="absolute top-1 right-1 bg-rose-600 text-white rounded-full p-1 opacity-90 hover:opacity-100 shadow-sm" title="Xóa ảnh">
        <i data-lucide="x" class="w-3 h-3"></i>
      </button>
      <div class="absolute bottom-0 inset-x-0 bg-slate-900/60 text-[10px] text-white px-1.5 py-0.5 truncate font-mono tabular-nums">${escapeHtml(im.name)}</div>
    </div>
  `).join('');
  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

export function bcXoaAnh(i: number): void {
  const list = (typeof window !== 'undefined' && (window as any).bcAnhFiles) ? (window as any).bcAnhFiles : bcAnhFiles;
  list.splice(i, 1);
  bcRenderAnh();
}

export function resetBaoCao(): void {
  const f = document.getElementById('bcForm') as HTMLFormElement | null;
  if (f) f.reset();
  const d = new Date();
  const bcNgay = document.getElementById('bcNgay') as HTMLInputElement | null;
  if (bcNgay) bcNgay.value = d.toISOString().split('T')[0];
  const tongEl = document.getElementById('bcTong') as HTMLInputElement | null;
  if (tongEl) tongEl.value = '0';
  tinhTongSuat();
  const khac = document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null;
  if (khac) {
    khac.classList.add('hidden');
    khac.value = '';
  }
  const searchEl = document.getElementById('bcStaffSearch') as HTMLInputElement | null;
  if (searchEl) searchEl.value = '';
  bcStaffSearchQuery = '';
  bcStaffRows.forEach(r => {
    r.work_days = 1;
    r.ot_hours = 0;
  });
  bcRenderStaffList();
  bcAnhFiles.length = 0;
  if (typeof window !== 'undefined') (window as any).bcAnhFiles = bcAnhFiles;
  bcRenderAnh();
  if (typeof showToast === 'function') {
    showToast('Đã làm mới form báo cáo ca bếp');
  }
}

function focusInvalidBcField(el: HTMLElement | null, msg: string, toastType: 'warning' | 'error' = 'warning'): void {
  if (typeof showToast === 'function') showToast(msg, toastType);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('ring-2', 'ring-rose-500', 'border-rose-500');
  if (typeof (el as HTMLInputElement).focus === 'function') {
    (el as HTMLInputElement).focus({ preventScroll: true });
  }
  const clearHighlight = () => {
    el.classList.remove('ring-2', 'ring-rose-500', 'border-rose-500');
  };
  el.addEventListener('input', clearHighlight, { once: true });
  el.addEventListener('change', clearHighlight, { once: true });
  setTimeout(clearHighlight, 4000);
}

export async function guiBaoCao(): Promise<void> {
  const siteSelVal = (document.getElementById('bcSite') as HTMLSelectElement | null)?.value || '';
  const activeCode = getActiveBcSiteCode();
  const site = (siteSelVal && siteSelVal.toUpperCase() !== 'ALL' && !siteSelVal.toLowerCase().includes('tất cả'))
    ? siteSelVal
    : (activeCode !== 'ALL' ? activeCode : '');
  if (!site || site.toUpperCase() === 'ALL') {
    focusInvalidBcField(
      document.getElementById('headerSiteSelectorBox'),
      'Vui lòng chọn 1 Điểm bán (Site) cụ thể ở thanh trên cùng trước khi gửi báo cáo!'
    );
    return;
  }

  const ngayEl = document.getElementById('bcNgay') as HTMLInputElement | null;
  const ngay = ngayEl?.value || '';
  if (!ngay) {
    focusInvalidBcField(ngayEl, 'Vui lòng chọn Ngày báo cáo!');
    return;
  }

  const nguoiSelEl = document.getElementById('bcNguoiBaoCao') as HTMLSelectElement | null;
  const nguoiKhacEl = document.getElementById('bcNguoiBaoCaoKhac') as HTMLInputElement | null;
  const nguoiSel = nguoiSelEl?.value || '';
  const nguoiKhac = nguoiKhacEl?.value.trim() || '';
  const nguoiBC = (nguoiSel === 'Khác' ? nguoiKhac : nguoiSel);
  if (!nguoiBC) {
    focusInvalidBcField(
      nguoiSel === 'Khác' ? nguoiKhacEl : nguoiSelEl,
      'Vui lòng chọn hoặc nhập tên Người báo cáo!'
    );
    return;
  }

  const keHoach = Math.max(0, parseFloat((document.getElementById('bcKeHoach') as HTMLInputElement | null)?.value || '0') || 0);
  const sang = Math.max(0, parseFloat((document.getElementById('bcSang') as HTMLInputElement | null)?.value || '0') || 0);
  const trua = Math.max(0, parseFloat((document.getElementById('bcTrua') as HTMLInputElement | null)?.value || '0') || 0);
  const chieu = Math.max(0, parseFloat((document.getElementById('bcChieu') as HTMLInputElement | null)?.value || '0') || 0);
  const nv = Math.max(0, parseFloat((document.getElementById('bcNhanVien') as HTMLInputElement | null)?.value || '0') || 0);
  const huy = Math.max(0, parseFloat((document.getElementById('bcHuy') as HTMLInputElement | null)?.value || '0') || 0);
  const luuMau = Math.max(0, parseFloat((document.getElementById('bcLuuMau') as HTMLInputElement | null)?.value || '0') || 0);
  const hubSampleMeals = Math.max(0, parseFloat((document.getElementById('bcLuuMauHub') as HTMLInputElement | null)?.value || '0') || 0);
  const supportTeamMeals = Math.max(0, parseFloat((document.getElementById('bcTeamHoTro') as HTMLInputElement | null)?.value || '0') || 0);
  const giaoVien = Math.max(0, parseFloat((document.getElementById('bcGiaoVien') as HTMLInputElement | null)?.value || '0') || 0);
  const suatDu = Math.max(0, parseFloat((document.getElementById('bcSuatDu') as HTMLInputElement | null)?.value || '0') || 0);
  const tongXuat = sang + trua + chieu + nv + huy + luuMau + hubSampleMeals + supportTeamMeals + giaoVien + suatDu;
  const chenhLechKeHoach = Math.round(tongXuat) - Math.round(keHoach);

  // Collect form fields
  const f = document.getElementById('bcForm') as HTMLFormElement | null;
  const formData: Record<string, any> = {};
  if (f) {
    f.querySelectorAll('[name]').forEach((el: any) => {
      formData[el.getAttribute('name')] = el.value;
    });
  }

  const shiftCode = (document.getElementById('bcShiftSelect') as HTMLSelectElement | null)?.value || 'CA_HC';
  const staffAttendance = bcStaffRows.map(r => ({
    emp_code: r.emp_code,
    full_name: r.full_name,
    job_title: r.job_title,
    work_days: Math.max(0, Number(r.work_days) || 0),
    ot_hours: Math.max(0, Number(r.ot_hours) || 0)
  }));
  const staffCoMat = staffAttendance.filter(r => r.work_days > 0).length;
  const staffStandard = staffAttendance.length;
  const totalWorkDays = Math.round(staffAttendance.reduce((s, r) => s + r.work_days, 0) * 100) / 100;
  const totalOtHours = Math.round(staffAttendance.reduce((s, r) => s + r.ot_hours, 0) * 100) / 100;

  if (typeof showLoading === 'function') showLoading('Đang gửi báo cáo vận hành ca bếp...');
  const btn = document.getElementById('btnGuiBaoCao') as HTMLButtonElement | null;
  if (btn) btn.disabled = true;

  try {
    const payload: CateringReportPayload = {
      site,
      branchCode: activeCode !== 'ALL' ? activeCode : site,
      reportDate: ngay,
      reporterName: nguoiBC,
      shiftCode,
      plannedMeals: keHoach,
      actualMeals: tongXuat - huy,
      wastedMeals: huy,
      hubSampleMeals,
      supportTeamMeals,
      staffActual: staffCoMat,
      staffStandard,
      foodQualityNote: (document.getElementById('bcTinhTrangNVL') as HTMLInputElement | null)?.value || '',
      feedback: '',
      extraCost: 0,
      images: bcAnhFiles.map((im) => ({ name: im.name })),
      staffAttendance,
      reportData: {
        ...formData,
        'Site': site,
        'Ca báo cáo': shiftCode,
        'Người báo cáo': nguoiBC,
        'Suất ăn theo kế hoạch': Math.round(keHoach),
        'Tổng suất ăn đã xuất': tongXuat,
        'Chênh lệch so với kế hoạch': chenhLechKeHoach,
        'Số nhân viên có mặt': staffCoMat,
        'Tổng ngày công': totalWorkDays,
        'Tổng giờ OT': totalOtHours,
        'Chấm công nhân sự': staffAttendance,
        'Ảnh đính kèm': bcAnhFiles.map((im) => im.name)
      }
    };

    const res = await fetch('/api/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (json.success) {
      if (typeof openGeneralModal === 'function') {
        openGeneralModal('Gửi Báo Cáo Thành Công', `
          <div class="text-center py-4 space-y-3">
            <div class="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto text-title-sm font-bold">✓</div>
            <div class="text-base font-semibold text-gray-800 dark:text-gray-100">Đã gửi báo cáo ca bếp thành công!</div>
            <div class="text-xs text-gray-500 dark:text-gray-400">Site: <b>${escapeHtml(site)}</b> · Ngày: <b>${escapeHtml(ngay)}</b></div>
            <div class="p-3 bg-gray-50 dark:bg-gray-900/50 rounded-xl border border-gray-200 dark:border-gray-800 inline-block font-mono tabular-nums text-xs space-y-1">
              <div>Tổng suất ăn đã xuất: <b class="text-emerald-700 text-sm font-semibold">${Math.round(tongXuat).toLocaleString('vi-VN')} suất</b></div>
              <div>Nhân sự chấm công: <b>${staffCoMat}/${staffStandard} NV</b> · Tổng công: <b>${totalWorkDays}</b> · OT: <b>${totalOtHours} giờ</b></div>
            </div>
            <div class="text-xs text-gray-500 dark:text-gray-400">Dữ liệu đã được lưu trữ an toàn trên hệ thống.</div>
            <div class="flex flex-wrap items-center justify-center gap-2 pt-2">
              <button type="button" onclick="exportCateringTemplateExcel()" class="px-4 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
                <span>Tải Excel TH suất ăn</span>
              </button>
              <button type="button" onclick="sendCateringExcelToTeams()" class="px-4 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors">
                <span>Gửi file lên Group Teams</span>
              </button>
              <button type="button" onclick="closeGeneralModal();" class="px-5 py-2 bg-brand-600 text-white rounded-xl text-xs font-bold shadow-sm">
                Đã Hiểu
              </button>
            </div>
          </div>
        `);
      }
      resetBaoCao();
    } else {
      if (typeof showToast === 'function') showToast('Lỗi: ' + (json.error || 'Không thể lưu báo cáo'));
    }
  } catch (err: any) {
    if (typeof showToast === 'function') showToast('Lỗi kết nối: ' + err.message);
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
    if (btn) btn.disabled = false;
  }
}

export function submitCateringReport(): Promise<void> {
  return guiBaoCao();
}

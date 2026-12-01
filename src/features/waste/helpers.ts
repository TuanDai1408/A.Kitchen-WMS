declare const window: any;

export function getActiveFnbWasteSite(): string {
  const globalSel = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value;
  const localSaved = localStorage.getItem('orbit_user_site');
  const win = window as any;
  const appBranch = (typeof win.App !== 'undefined' && win.App.currentBranch) ? win.App.currentBranch.toUpperCase() : null;
  const filterSel = (document.getElementById('fnbWasteFilterSite') as HTMLSelectElement | null)?.value;

  const siteCode = (globalSel || localSaved || appBranch || filterSel || 'ALL').trim().toUpperCase();
  return siteCode || 'ALL';
}

export function populateFnbWasteSiteDropdown(): void {
  const sel = document.getElementById('fnbWasteFilterSite') as HTMLSelectElement | null;
  if (!sel) return;
  const currentVal = getActiveFnbWasteSite() || sel.value || 'ALL';
  const rawSites = typeof window.getAppSitesList === 'function' ? window.getAppSitesList() : [];
  const sites = (Array.isArray(rawSites) ? rawSites : []).filter((s: any) => s && s.code && s.code.toUpperCase() !== 'ALL');
  let opts = `<option value="ALL" ${currentVal.toUpperCase() === 'ALL' ? 'selected' : ''}>Tất cả điểm bán (Toàn chuỗi)</option>`;
  sites.forEach((s: any) => {
    opts += `<option value="${s.code}" ${s.code.toUpperCase() === currentVal.toUpperCase() ? 'selected' : ''}>${s.ten || s.name}</option>`;
  });
  sel.innerHTML = opts;
  if (currentVal && Array.from(sel.options).some(o => o.value.toUpperCase() === currentVal.toUpperCase())) {
    sel.value = currentVal.toUpperCase();
  }
}

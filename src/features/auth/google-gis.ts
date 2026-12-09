import { GOOGLE_CLIENT_ID } from './constants';
import {
  gCurrentUser,
  setCurrentUser,
  setSavedSiteForEmail,
  resolvePreferredSiteForUser,
  saveAccountToList,
  renderSavedAccountsInLoginModal
} from './accounts';
import { applyUserSessionToUI, updateUIForUnauthenticated, syncCurrentUserPermissions } from './rbac-session';
import { checkAndPromptUserSite } from './sites-modal';
import { checkPendingAccessRequests } from './access-requests';

declare const google: any;
declare const showLoading: (msg?: string) => void;
declare const hideLoading: () => void;
declare const showToast: (msg: string, type?: string) => void;
declare const initTailadminCharts: () => void;
declare const lucide: any;

export function initGoogleGIS(): void {
  if (typeof google === 'undefined' || !google.accounts || !google.accounts.id) {
    setTimeout(initGoogleGIS, 400);
    return;
  }

  try {
    const w = typeof window !== 'undefined' ? (window as any) : {};
    google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: handleGoogleLoginResponse,
      auto_select: false,
      cancel_on_tap_outside: !w.isForceAuthModal
    });

    const btnContainer = document.getElementById('googleSignInBtn');
    if (btnContainer) {
      btnContainer.innerHTML = '';
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 420;
      google.accounts.id.renderButton(btnContainer, {
        theme: 'outline',
        size: 'large',
        text: 'signin_with',
        shape: 'pill',
        logo_alignment: 'left',
        width: isMobile ? 280 : 320
      });
    }

    const fallback = document.getElementById('googleSignInFallback');
    if (fallback) fallback.classList.add('hidden');
  } catch (e) {
    console.warn('GIS initialize notice:', e);
    const fallback = document.getElementById('googleSignInFallback');
    if (fallback) fallback.classList.remove('hidden');
  }
}

export async function handleGoogleLoginResponse(response: any): Promise<void> {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  try {
    if (!response || !response.credential) {
      throw new Error('Không nhận được mã xác thực từ Google. Vui lòng thử bấm đăng nhập lại.');
    }
    if (typeof showLoading === 'function') showLoading('Đang xác thực thông tin tài khoản Google...');
    const res = await fetch('/api/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential: response.credential })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.error || `Đăng nhập Google thất bại (HTTP ${res.status})`);
    }

    const curUser = json.data;
    setCurrentUser(curUser);
    localStorage.setItem('orbit_user', JSON.stringify(curUser));
    try { sessionStorage.removeItem('orbit_explicit_logout'); } catch (e) {}

    // Khôi phục đúng site của tài khoản này TRƯỚC khi render UI & gọi API
    const preferredSite = resolvePreferredSiteForUser(curUser);
    if (preferredSite) {
      localStorage.setItem('orbit_user_site', preferredSite);
      setSavedSiteForEmail(curUser.email, preferredSite);
    } else {
      localStorage.removeItem('orbit_user_site');
    }
    saveAccountToList(curUser);

    w.isForceAuthModal = false;
    closeGoogleAuthModal();
    applyUserSessionToUI();

    if (typeof showToast === 'function') {
      showToast(`Đăng nhập Google thành công! Xin chào ${curUser.fullName} (${curUser.roleName})`);
    }

    checkAndPromptUserSite();
    syncCurrentUserPermissions();

    if (curUser.role === 'ADMIN') {
      checkPendingAccessRequests();
    }
  } catch (err: any) {
    console.error('handleGoogleLoginResponse error:', err);
    if (typeof showToast === 'function') showToast('Lỗi xác thực Google: ' + (err?.message || 'Không xác định'), 'error');
  } finally {
    if (typeof hideLoading === 'function') hideLoading();
  }
}

export function promptGoogleOneTap(): void {
  if (typeof google !== 'undefined' && google.accounts && google.accounts.id) {
    google.accounts.id.prompt();
  } else {
    if (typeof showToast === 'function') showToast('Google Identity Services chưa sẵn sàng, vui lòng thử lại');
  }
}

export function openGoogleAuthModal(isForce: boolean = false): void {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  w.isForceAuthModal = !!isForce;
  const modal = document.getElementById('googleAuthModal');
  const closeBtn = document.getElementById('googleAuthCloseBtn');

  if (modal) modal.classList.remove('hidden');
  if (closeBtn) {
    if (isForce) closeBtn.classList.add('hidden');
    else closeBtn.classList.remove('hidden');
  }

  renderSavedAccountsInLoginModal();
  initGoogleGIS();
  setTimeout(() => {
    if (typeof initTailadminCharts === 'function') initTailadminCharts();
  }, 200);
  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
}

export function closeGoogleAuthModal(forceClose: boolean = false): void {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const curUser = w.gCurrentUser || gCurrentUser;
  if (!forceClose && w.isForceAuthModal && !curUser) {
    if (typeof showToast === 'function') {
      showToast('Vui lòng đăng nhập bằng tài khoản Gmail để sử dụng hệ thống');
    }
    return;
  }
  w.isForceAuthModal = false;
  document.getElementById('googleAuthModal')?.classList.add('hidden');
}

export function loginWithGoogle(): void {
  promptGoogleOneTap();
}

export function dangXuatAdmin(): void {
  const w = typeof window !== 'undefined' ? (window as any) : {};
  const outgoingUser = w.gCurrentUser || gCurrentUser;
  const currentSite = (document.getElementById('globalBranchSelect') as HTMLSelectElement | null)?.value || localStorage.getItem('orbit_user_site') || '';
  // Lưu lại site gần nhất của tài khoản sắp đăng xuất để khi đăng nhập lại tự chọn đúng site đó
  if (outgoingUser?.email && currentSite) {
    setSavedSiteForEmail(outgoingUser.email, currentSite);
  }

  localStorage.removeItem('orbit_user');
  localStorage.removeItem('orbit_user_site');
  localStorage.removeItem('orbit_pending_site_request');
  try { sessionStorage.setItem('orbit_explicit_logout', 'true'); } catch (e) {}
  setCurrentUser(null);

  try {
    if (typeof google !== 'undefined' && google.accounts && google.accounts.id) {
      if (typeof google.accounts.id.disableAutoSelect === 'function') google.accounts.id.disableAutoSelect();
      if (typeof google.accounts.id.cancel === 'function') google.accounts.id.cancel();
    }
  } catch {}

  updateUIForUnauthenticated();
  openGoogleAuthModal(true);
  if (typeof showToast === 'function') showToast('Đã đăng xuất tài khoản! Vui lòng đăng nhập để tiếp tục.');
}

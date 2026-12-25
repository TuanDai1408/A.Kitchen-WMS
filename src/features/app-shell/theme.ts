declare const lucide: any;

export function isDarkModeActive(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('dark') || document.body.classList.contains('dark');
}

export function toggleTheme(): void {
  const html = document.documentElement;
  const isDark = html.classList.contains('dark');
  if (isDark) {
    html.classList.remove('dark');
    localStorage.setItem('orbit_theme', 'light');
    localStorage.setItem('darkMode', 'false');
    document.documentElement.setAttribute('data-color-scheme', 'light');
    const icon = document.getElementById('themeIcon');
    if (icon) icon.setAttribute('data-lucide', 'moon');
  } else {
    html.classList.add('dark');
    localStorage.setItem('orbit_theme', 'dark');
    localStorage.setItem('darkMode', 'true');
    document.documentElement.setAttribute('data-color-scheme', 'dark');
    const icon = document.getElementById('themeIcon');
    if (icon) icon.setAttribute('data-lucide', 'sun');
  }
  if (typeof lucide !== 'undefined' && lucide.createIcons) lucide.createIcons();
}

const FONT_SCALE_KEY = 'orbit_font_scale';

function syncFontScaleButtons(isLarge: boolean): void {
  const deskBtn = document.getElementById('fontScaleBtn');
  if (deskBtn) {
    deskBtn.title = isLarge ? 'Đang bật Chữ lớn — bấm để về cỡ chữ vừa' : 'Bật chế độ Chữ lớn dễ đọc hơn';
    deskBtn.classList.toggle('border-brand-500', isLarge);
    deskBtn.classList.toggle('bg-brand-50', isLarge);
    deskBtn.classList.toggle('text-brand-700', isLarge);
    deskBtn.classList.toggle('dark:bg-brand-950/40', isLarge);
    deskBtn.classList.toggle('dark:text-brand-300', isLarge);
  }
  const mobLabel = document.getElementById('mobileFontScaleLabel');
  if (mobLabel) {
    mobLabel.textContent = isLarge ? 'Chữ lớn: Bật' : 'Chữ lớn';
  }
}

export function isLargeFontActive(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.classList.contains('ak-font-large');
}

export function toggleFontScale(): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  const nextLarge = !html.classList.contains('ak-font-large');
  html.classList.toggle('ak-font-large', nextLarge);
  try {
    localStorage.setItem(FONT_SCALE_KEY, nextLarge ? 'large' : 'normal');
  } catch (_) {}
  syncFontScaleButtons(nextLarge);
  const w = window as any;
  if (typeof w.showToast === 'function') {
    w.showToast(
      nextLarge ? 'Đã bật chế độ Chữ lớn — dễ đọc hơn' : 'Đã chuyển về Cỡ chữ mặc định',
      'info'
    );
  }
}

export function initFontScale(): void {
  if (typeof document === 'undefined' || typeof localStorage === 'undefined') return;
  const isLarge = localStorage.getItem(FONT_SCALE_KEY) === 'large';
  document.documentElement.classList.toggle('ak-font-large', isLarge);
  syncFontScaleButtons(isLarge);
}

export function initTheme(): void {
  if (typeof localStorage === 'undefined') return;
  const saved = localStorage.getItem('orbit_theme') || 'light';
  if (saved === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
  initFontScale();
}

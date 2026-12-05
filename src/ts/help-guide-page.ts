import {
  HELP_TRACKS,
  renderHelpGuideIntoDom,
  scrollToGuideStep,
  downloadHelpGuideMarkdown,
  copyHelpGuideMarkdown,
  printHelpGuidePdf
} from '@/features/app-shell/help-guide';

declare const lucide: any;

const CHECKED_STORAGE_KEY = 'ak_guide_checked_steps';

let activeTrack = 'start-5min';
let searchQuery = '';
let activeTabParam = '';
let checkedSteps: Record<string, boolean> = {};
let toastTimer: ReturnType<typeof setTimeout> | null = null;

function loadCheckedSteps(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHECKED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveCheckedSteps(): void {
  try {
    localStorage.setItem(CHECKED_STORAGE_KEY, JSON.stringify(checkedSteps));
  } catch {
    // Ignore storage quota errors
  }
}

function showStandaloneToast(msg: string): void {
  const el = document.getElementById('toast');
  const msgEl = document.getElementById('toastMsg');
  if (!el || !msgEl) return;
  msgEl.textContent = msg;
  el.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('hidden');
  }, 2800);
}

function syncThemeToggleIcons(theme: 'dark' | 'light'): void {
  const iconName = theme === 'dark' ? 'sun' : 'moon';
  ['standaloneThemeIconMobile', 'standaloneThemeIconDesktop'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = `<i data-lucide="${iconName}" class="w-4 h-4"></i>`;
    if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
      lucide.createIcons({ root: el });
    }
  });
}

function applyTheme(theme: 'dark' | 'light'): void {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
    root.classList.remove('light');
    root.setAttribute('data-color-scheme', 'dark');
  } else {
    root.classList.remove('dark');
    root.classList.add('light');
    root.setAttribute('data-color-scheme', 'light');
  }
  syncThemeToggleIcons(theme);
}

function toggleStandaloneTheme(): void {
  const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  applyTheme(next);
  try {
    localStorage.setItem('orbit_theme', next);
    localStorage.setItem('darkMode', next === 'dark' ? 'true' : 'false');
  } catch {
    // Ignore storage errors
  }
  syncUrlParams();
}

function syncUrlParams(): void {
  try {
    const url = new URL(window.location.href);
    if (activeTrack) url.searchParams.set('track', activeTrack);
    if (searchQuery.trim()) {
      url.searchParams.set('q', searchQuery.trim());
    } else {
      url.searchParams.delete('q');
    }
    if (activeTabParam) url.searchParams.set('tab', activeTabParam);
    url.searchParams.set('theme', document.documentElement.classList.contains('dark') ? 'dark' : 'light');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API restrictions
  }
}

function updateProgressWidget(): void {
  const box = document.getElementById('standaloneGuideProgressBox');
  const textEl = document.getElementById('standaloneGuideProgressText');
  const barEl = document.getElementById('standaloneGuideProgressBar');
  if (!box || !textEl || !barEl) return;

  if (searchQuery.trim() || activeTrack === 'faq') {
    box.classList.add('hidden');
    return;
  }

  const track = HELP_TRACKS.find(t => t.id === activeTrack) || HELP_TRACKS[0];
  const total = track.steps.length;
  const done = track.steps.filter(s => Boolean(checkedSteps[s.id])).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  box.classList.remove('hidden');
  textEl.textContent = `${done}/${total} bước`;
  barEl.style.width = `${pct}%`;
}

function renderStandaloneGuide(): void {
  const navEl = document.getElementById('standaloneGuideTrackNav');
  const contentEl = document.getElementById('standaloneGuideContent');
  renderHelpGuideIntoDom(navEl, contentEl, activeTrack, searchQuery, {
    isStandalone: true,
    checkedSteps,
    activeTabId: activeTabParam
  });
  updateProgressWidget();

  if (typeof lucide !== 'undefined' && typeof lucide.createIcons === 'function') {
    lucide.createIcons();
  }
}

function selectHelpGuideTrack(trackId: string): void {
  activeTrack = trackId || 'start-5min';
  searchQuery = '';
  const input = document.getElementById('standaloneGuideSearchInput') as HTMLInputElement | null;
  if (input) input.value = '';
  renderStandaloneGuide();
  syncUrlParams();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function filterHelpGuide(query: string): void {
  searchQuery = query || '';
  const input = document.getElementById('standaloneGuideSearchInput') as HTMLInputElement | null;
  if (input && input.value !== searchQuery) {
    input.value = searchQuery;
  }
  renderStandaloneGuide();
  syncUrlParams();
}

function toggleGuideStepDone(stepId: string): void {
  if (!stepId) return;
  checkedSteps[stepId] = !checkedSteps[stepId];
  saveCheckedSteps();
  renderStandaloneGuide();
}

function resetGuideStepChecks(): void {
  const track = HELP_TRACKS.find(t => t.id === activeTrack);
  if (track) {
    track.steps.forEach(s => {
      delete checkedSteps[s.id];
    });
  } else {
    checkedSteps = {};
  }
  saveCheckedSteps();
  renderStandaloneGuide();
  showStandaloneToast('Đã đặt lại dấu tích các bước.');
}

function initStandaloneGuidePage(): void {
  checkedSteps = loadCheckedSteps();

  const params = new URLSearchParams(window.location.search);
  const trackParam = params.get('track') || '';
  const validTrack = trackParam === 'faq' || HELP_TRACKS.some(t => t.id === trackParam);
  activeTrack = validTrack ? trackParam : 'start-5min';
  searchQuery = params.get('q') || '';
  activeTabParam = params.get('tab') || '';

  const themeParam = params.get('theme');
  let storedTheme = '';
  try {
    storedTheme = localStorage.getItem('darkMode') || localStorage.getItem('orbit_theme') || '';
  } catch {
    storedTheme = '';
  }
  const isDarkInit = themeParam === 'dark' || (!themeParam && (storedTheme === 'dark' || storedTheme === 'true'));
  applyTheme(isDarkInit ? 'dark' : 'light');

  const input = document.getElementById('standaloneGuideSearchInput') as HTMLInputElement | null;
  if (input && searchQuery) {
    input.value = searchQuery;
  }

  const w = window as any;
  w.showToast = showStandaloneToast;
  w.selectHelpGuideTrack = selectHelpGuideTrack;
  w.filterHelpGuide = filterHelpGuide;
  w.scrollToGuideStep = scrollToGuideStep;
  w.toggleGuideStepDone = toggleGuideStepDone;
  w.resetGuideStepChecks = resetGuideStepChecks;
  w.toggleStandaloneTheme = toggleStandaloneTheme;
  w.downloadHelpGuideMarkdown = downloadHelpGuideMarkdown;
  w.copyHelpGuideMarkdown = copyHelpGuideMarkdown;
  w.printHelpGuidePdf = printHelpGuidePdf;

  renderStandaloneGuide();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initStandaloneGuidePage);
} else {
  initStandaloneGuidePage();
}

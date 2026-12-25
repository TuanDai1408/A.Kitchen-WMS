import { canAccessTab } from './rbac-session';

function normalizeSearchText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

export function filterGlobalQuickSearch(query: string): void {
  const sidebarSearch = document.getElementById('sidebarMenuSearch') as HTMLInputElement | null;
  if (sidebarSearch && sidebarSearch.value !== query) {
    sidebarSearch.value = query;
  }
  filterSidebarMenu(query);
}

export function filterSidebarMenu(query: string): void {
  const q = normalizeSearchText(query);
  const clearBtn = document.getElementById('sidebarSearchClearBtn');
  if (clearBtn) {
    if (q) clearBtn.classList.remove('hidden');
    else clearBtn.classList.add('hidden');
  }

  let anyVisible = false;
  document.querySelectorAll('#sidebar .sidebar-category').forEach(cat => {
    let catHasVisible = false;
    cat.querySelectorAll('.nav-btn').forEach(btn => {
      const tabId = btn.getAttribute('data-tab');
      if (!tabId) return;
      const allowed = canAccessTab(tabId);
      const li = btn.closest('li');

      // Nếu không có quyền truy cập -> luôn ẩn hoàn toàn khỏi kết quả tìm kiếm
      if (!allowed) {
        btn.classList.add('hidden');
        (btn as HTMLElement).style.display = 'none';
        if (li) {
          li.classList.add('hidden');
          li.style.display = 'none';
        }
        return;
      }

      const haystack = normalizeSearchText(
        `${btn.textContent || ''} ${btn.getAttribute('title') || ''} ${tabId}`
      );
      if (!q || haystack.includes(q)) {
        btn.classList.remove('hidden');
        (btn as HTMLElement).style.display = '';
        if (li) {
          li.classList.remove('hidden');
          li.style.display = '';
        }
        catHasVisible = true;
        anyVisible = true;
      } else {
        btn.classList.add('hidden');
        (btn as HTMLElement).style.display = 'none';
        if (li) {
          li.classList.add('hidden');
          li.style.display = 'none';
        }
      }
    });

    if (catHasVisible) {
      cat.classList.remove('hidden');
      (cat as HTMLElement).style.display = '';
      if (q) {
        const ul = cat.querySelector('ul');
        if (ul) ul.classList.remove('hidden');
      }
    } else {
      cat.classList.add('hidden');
      (cat as HTMLElement).style.display = 'none';
    }
  });

  const emptyEl = document.getElementById('sidebarSearchEmpty');
  if (emptyEl) {
    if (q && !anyVisible) emptyEl.classList.remove('hidden');
    else emptyEl.classList.add('hidden');
  }
}

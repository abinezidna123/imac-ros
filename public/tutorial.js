(() => {
  const THEME_STORAGE_KEY = 'imacros-tutorial-theme';
  const CHECKLIST_STORAGE_KEY = 'imacros-tutorial-checklist';

  function readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore storage write errors in restricted contexts.
    }
  }

  function getSystemDarkPreference() {
    if (typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }

  function resolveTheme() {
    const saved = readStorage(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
    return getSystemDarkPreference() ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;

    const btn = document.getElementById('theme-toggle');
    const label = document.getElementById('theme-toggle-text');
    if (btn && label) {
      const isDark = theme === 'dark';
      btn.setAttribute('aria-pressed', String(isDark));
      btn.setAttribute('aria-label', isDark ? 'Ubah ke mode terang' : 'Ubah ke mode gelap');
      label.textContent = isDark ? 'Mode Terang' : 'Mode Gelap';
    }
  }

  function initTheme() {
    applyTheme(resolveTheme());

    const btn = document.getElementById('theme-toggle');
    if (btn) {
      btn.addEventListener('click', () => {
        const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
        const next = current === 'dark' ? 'light' : 'dark';
        writeStorage(THEME_STORAGE_KEY, next);
        applyTheme(next);
      });
    }

    if (typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onMediaChange = (event) => {
        const saved = readStorage(THEME_STORAGE_KEY);
        if (saved !== 'light' && saved !== 'dark') {
          applyTheme(event.matches ? 'dark' : 'light');
        }
      };
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onMediaChange);
      }
    }
  }

  function readChecklistState() {
    const raw = readStorage(CHECKLIST_STORAGE_KEY);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function initChecklist() {
    const checkboxes = Array.from(
      document.querySelectorAll('input[type="checkbox"][data-checklist-id]'),
    );
    const statusPill = document.getElementById('checklist-status');
    const tocStatus = document.getElementById('toc-checklist-progress');
    const resetBtn = document.getElementById('checklist-reset');

    if (checkboxes.length === 0) return;

    const state = readChecklistState();

    const updateProgressText = () => {
      const total = checkboxes.length;
      const done = checkboxes.filter((el) => el.checked).length;
      if (statusPill) {
        statusPill.textContent = `${done} dari ${total} selesai`;
        statusPill.dataset.complete = done === total ? 'true' : 'false';
      }
      if (tocStatus) {
        tocStatus.textContent = `${done} dari ${total} langkah selesai`;
      }
    };

    for (const box of checkboxes) {
      const id = box.getAttribute('data-checklist-id');
      if (id && state[id] === true) {
        box.checked = true;
      }
      box.addEventListener('change', () => {
        const nextState = {};
        for (const item of checkboxes) {
          const itemId = item.getAttribute('data-checklist-id');
          if (itemId) {
            nextState[itemId] = item.checked;
          }
        }
        writeStorage(CHECKLIST_STORAGE_KEY, JSON.stringify(nextState));
        updateProgressText();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        for (const item of checkboxes) {
          item.checked = false;
        }
        writeStorage(CHECKLIST_STORAGE_KEY, JSON.stringify({}));
        updateProgressText();
      });
    }

    updateProgressText();
  }

  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fallback below when clipboard API is blocked on file:// origins.
      }
    }

    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.left = '-9999px';
    document.body.appendChild(helper);
    helper.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(helper);
    return ok;
  }

  function initCopyButtons() {
    const buttons = Array.from(document.querySelectorAll('[data-copy-target]'));
    for (const btn of buttons) {
      const originalText = btn.textContent ? btn.textContent.trim() : 'Salin';
      let timerId = null;

      btn.addEventListener('click', async () => {
        const targetId = btn.getAttribute('data-copy-target');
        if (!targetId) return;
        const targetEl = document.getElementById(targetId);
        if (!targetEl) return;

        const text = (targetEl.textContent || '').trim();
        if (!text) return;

        const ok = await copyText(text);
        if (!ok) return;

        if (timerId !== null) {
          window.clearTimeout(timerId);
        }
        btn.textContent = 'Tersalin!';
        btn.dataset.copied = 'true';
        timerId = window.setTimeout(() => {
          btn.textContent = originalText;
          delete btn.dataset.copied;
          timerId = null;
        }, 1800);
      });
    }
  }

  function initCsvDownloads() {
    const buttons = Array.from(document.querySelectorAll('[data-download-csv]'));
    for (const btn of buttons) {
      btn.addEventListener('click', () => {
        const filename = btn.getAttribute('data-download-csv') || 'sample.csv';
        const sourceId = btn.getAttribute('data-source-target');
        const sourceEl = sourceId ? document.getElementById(sourceId) : null;
        const csvContent = sourceEl ? (sourceEl.textContent || '').trim() + '\n' : '';
        if (!csvContent.trim()) return;

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      });
    }
  }

  function initSearchFilter() {
    const input = document.getElementById('tutorial-search');
    const clearBtn = document.getElementById('search-clear');
    const statusBox = document.getElementById('search-status');
    const emptyCard = document.getElementById('search-empty');
    const emptyDetail = document.getElementById('search-empty-detail');
    const emptyResetBtn = document.getElementById('search-reset-empty');

    if (!input) return;

    const sections = Array.from(document.querySelectorAll('section[data-searchable]'));
    const faqSection = document.getElementById('faq');
    const faqItems = Array.from(document.querySelectorAll('.faq-item'));

    const applyFilter = () => {
      const rawQuery = input.value;
      const query = rawQuery.trim().toLowerCase();

      if (clearBtn) {
        clearBtn.hidden = query.length === 0;
      }

      if (!query) {
        for (const sec of sections) {
          sec.hidden = false;
        }
        for (const item of faqItems) {
          item.hidden = false;
          if (item.dataset.autoOpened === 'true') {
            item.open = false;
            delete item.dataset.autoOpened;
          }
        }
        if (statusBox) statusBox.hidden = true;
        if (emptyCard) emptyCard.hidden = true;
        return;
      }

      let visibleSectionCount = 0;
      let visibleFaqCount = 0;

      for (const sec of sections) {
        if (sec === faqSection) continue;
        const text = (sec.textContent || '').toLowerCase();
        const matches = text.includes(query);
        sec.hidden = !matches;
        if (matches) visibleSectionCount += 1;
      }

      for (const item of faqItems) {
        const text = (item.textContent || '').toLowerCase();
        const matches = text.includes(query);
        item.hidden = !matches;
        if (matches) {
          visibleFaqCount += 1;
          if (!item.open) {
            item.open = true;
            item.dataset.autoOpened = 'true';
          }
        }
      }

      if (faqSection) {
        const faqTitleText = (faqSection.querySelector('h2')?.textContent || '').toLowerCase();
        const showFaqSection = visibleFaqCount > 0 || faqTitleText.includes(query);
        faqSection.hidden = !showFaqSection;
        if (showFaqSection) visibleSectionCount += 1;
      }

      const hasAnyMatch = visibleSectionCount > 0 || visibleFaqCount > 0;
      if (emptyCard) {
        emptyCard.hidden = hasAnyMatch;
      }
      if (emptyDetail && !hasAnyMatch) {
        emptyDetail.textContent = `Tidak ada bagian panduan atau FAQ yang cocok dengan "${rawQuery.trim()}".`;
      }
      if (statusBox) {
        statusBox.hidden = false;
        statusBox.textContent = hasAnyMatch
          ? `Menampilkan ${visibleSectionCount} bagian dan ${visibleFaqCount} item FAQ untuk "${rawQuery.trim()}".`
          : `Tidak ada hasil untuk "${rawQuery.trim()}".`;
      }
    };

    input.addEventListener('input', applyFilter);

    const resetSearch = () => {
      input.value = '';
      applyFilter();
      input.focus();
      window.dispatchEvent(new CustomEvent('imacros:sync-toc'));
    };

    if (clearBtn) clearBtn.addEventListener('click', resetSearch);
    if (emptyResetBtn) emptyResetBtn.addEventListener('click', resetSearch);
  }

  function initTocAndNavigation() {
    const sidebar = document.getElementById('toc-sidebar');
    const toggleBtn = document.getElementById('toc-toggle');
    const closeBtn = document.getElementById('toc-close');
    const backdrop = document.getElementById('toc-backdrop');
    const tocLinks = Array.from(document.querySelectorAll('.toc-link'));
    const sections = Array.from(document.querySelectorAll('section[data-searchable][id]'));

    const setDrawerOpen = (open) => {
      if (!sidebar || !toggleBtn || !backdrop) return;
      sidebar.classList.toggle('is-open', open);
      toggleBtn.setAttribute('aria-expanded', String(open));
      backdrop.hidden = !open;
    };

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const isOpen = sidebar ? sidebar.classList.contains('is-open') : false;
        setDrawerOpen(!isOpen);
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener('click', () => setDrawerOpen(false));
    }
    if (backdrop) {
      backdrop.addEventListener('click', () => setDrawerOpen(false));
    }
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && sidebar && sidebar.classList.contains('is-open')) {
        setDrawerOpen(false);
        toggleBtn?.focus();
      }
    });

    const setActiveLink = (sectionId) => {
      for (const link of tocLinks) {
        const matches = link.getAttribute('href') === `#${sectionId}`;
        link.classList.toggle('is-active', matches);
        if (matches) {
          link.setAttribute('aria-current', 'location');
        } else {
          link.removeAttribute('aria-current');
        }
      }
    };

    const syncActiveSectionFromScroll = () => {
      const visibleSections = sections.filter((sec) => !sec.hidden);
      if (visibleSections.length === 0) return;

      if (window.scrollY < 140) {
        setActiveLink(visibleSections[0].id);
        return;
      }

      const threshold = Math.max(120, window.innerHeight * 0.32);
      let activeId = visibleSections[0].id;
      for (const sec of visibleSections) {
        if (sec.getBoundingClientRect().top <= threshold) {
          activeId = sec.id;
        }
      }
      setActiveLink(activeId);
    };

    for (const link of tocLinks) {
      link.addEventListener('click', () => {
        const href = link.getAttribute('href') || '';
        if (href.startsWith('#')) {
          setActiveLink(href.slice(1));
        }
        setDrawerOpen(false);
      });
    }

    if (window.location.hash && window.location.hash.length > 1) {
      setActiveLink(window.location.hash.slice(1));
    } else {
      syncActiveSectionFromScroll();
    }

    window.addEventListener('imacros:sync-toc', syncActiveSectionFromScroll);
    window.addEventListener('scroll', syncActiveSectionFromScroll, { passive: true });

    if (typeof window.IntersectionObserver === 'function' && sections.length > 0) {
      const observer = new IntersectionObserver(
        (entries) => {
          if (window.scrollY < 140) {
            syncActiveSectionFromScroll();
            return;
          }
          const visible = entries
            .filter((entry) => entry.isIntersecting && !entry.target.hidden)
            .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
          if (visible.length > 0 && visible[0].target.id) {
            setActiveLink(visible[0].target.id);
          }
        },
        {
          rootMargin: '-18% 0px -65% 0px',
          threshold: [0, 0.25],
        },
      );

      for (const sec of sections) {
        observer.observe(sec);
      }
    }
  }

  function bootstrap() {
    initTheme();
    initChecklist();
    initCopyButtons();
    initCsvDownloads();
    initSearchFilter();
    initTocAndNavigation();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();

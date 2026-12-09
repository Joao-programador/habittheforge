(function () {
  'use strict';

  const LOCAL_CACHE_KEY = 'ascend_reading_notebook_cache_v1';

  const MIGRATION_SQL_SNIPPET = `-- Execute no SQL Editor do Supabase (arquivo: supabase/migrations/20261208161500_reading_module.sql)
CREATE TABLE IF NOT EXISTS public.reading_books (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  author TEXT NOT NULL DEFAULT '',
  edition TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL DEFAULT '',
  first_page INTEGER NOT NULL DEFAULT 1,
  last_page INTEGER NOT NULL DEFAULT 200,
  start_date TEXT NOT NULL,
  target_date TEXT NOT NULL,
  sections JSONB NOT NULL DEFAULT '[]'::jsonb,
  sessions JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reading_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  active_book_id UUID REFERENCES public.reading_books(id) ON DELETE SET NULL,
  input_mode TEXT NOT NULL DEFAULT 'page' CHECK (input_mode IN ('page', 'delta')),
  active_tab TEXT NOT NULL DEFAULT 'pace' CHECK (active_tab IN ('pace', 'toc', 'log', 'calendar')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

  function toDateStr(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseDateStr(str) {
    if (!str || typeof str !== 'string') return new Date();
    const parts = str.split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return new Date();
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function diffDays(fromStr, toStr) {
    const a = parseDateStr(fromStr);
    const b = parseDateStr(toStr);
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcB - utcA) / 86400000);
  }

  function addDays(dateStr, days) {
    const dt = parseDateStr(dateStr);
    dt.setDate(dt.getDate() + days);
    return toDateStr(dt);
  }

  function formatFullDatePt(dateStr) {
    const dt = parseDateStr(dateStr);
    const formatted = dt.toLocaleDateString('pt-BR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  }

  function formatShortDatePt(dateStr) {
    const dt = parseDateStr(dateStr);
    const day = dt.getDate();
    const month = dt.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
    return `${day} ${month}`;
  }

  function makeId(prefix = 'id') {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  function makeBookUuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function deriveShortLabel(label, fallbackIndex) {
    const clean = String(label || '').trim();
    if (!clean) return String(fallbackIndex + 1);
    const matchNum = clean.match(/^(?:parte|cap[ií]tulo|cap\.?|livro|se[çc][ãa]o|ato)\s+([IVXLCDM]+|\d+)/i);
    if (matchNum) return matchNum[1].toUpperCase();
    if (clean.length <= 5) return clean;
    return String(fallbackIndex + 1);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function createSampleAnnaBook(todayStr, defaultTargetStr) {
    return {
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Anna Kariênina',
      author: 'Liev Tolstói',
      edition: 'Cosac Naify (2005) · Trad. Rubens Figueiredo',
      quote: '“Todas as famílias felizes se parecem, cada família infeliz é infeliz à sua maneira.”',
      firstPage: 15,
      lastPage: 801,
      startDate: todayStr,
      targetDate: defaultTargetStr,
      sections: [
        { id: 'ak-1', label: 'Parte I', shortLabel: 'I', title: 'A chegada a Moscou', startPage: 15, endPage: 124, subchaptersCount: 34, included: true },
        { id: 'ak-2', label: 'Parte II', shortLabel: 'II', title: 'A alta sociedade', startPage: 125, endPage: 238, subchaptersCount: 35, included: true },
        { id: 'ak-3', label: 'Parte III', shortLabel: 'III', title: 'O campo e a cidade', startPage: 239, endPage: 350, subchaptersCount: 32, included: true },
        { id: 'ak-4', label: 'Parte IV', shortLabel: 'IV', title: 'Tensões e decisões', startPage: 351, endPage: 430, subchaptersCount: 23, included: true },
        { id: 'ak-5', label: 'Parte V', shortLabel: 'V', title: 'Novos horizontes', startPage: 431, endPage: 540, subchaptersCount: 33, included: true },
        { id: 'ak-6', label: 'Parte VI', shortLabel: 'VI', title: 'O verão na propriedade', startPage: 541, endPage: 656, subchaptersCount: 32, included: true },
        { id: 'ak-7', label: 'Parte VII', shortLabel: 'VII', title: 'O retorno a Moscou', startPage: 657, endPage: 752, subchaptersCount: 31, included: true },
        { id: 'ak-8', label: 'Parte VIII', shortLabel: 'VIII', title: 'Epílogo da alma', startPage: 753, endPage: 801, subchaptersCount: 19, included: true },
      ],
      sessions: [],
    };
  }

  function computeNormalizedSections(rawSections, firstPage, lastPage) {
    const included = (Array.isArray(rawSections) ? rawSections : [])
      .filter(s => s && s.included !== false && Number.isFinite(Number(s.startPage)))
      .map((s, idx) => ({
        id: s.id || makeId('sec'),
        label: String(s.label || `Cap. ${idx + 1}`).trim(),
        shortLabel: s.shortLabel ? String(s.shortLabel).trim() : deriveShortLabel(s.label, idx),
        title: String(s.title || '').trim(),
        startPage: Math.max(1, Math.round(Number(s.startPage))),
        subchaptersCount: Number(s.subchaptersCount) > 0 ? Math.round(Number(s.subchaptersCount)) : 0,
        included: true,
      }))
      .sort((a, b) => a.startPage - b.startPage);

    if (included.length === 0) {
      return [{
        id: 'sec-full',
        index: 0,
        label: 'Texto integral',
        shortLabel: '1',
        title: 'Leitura contínua',
        startPage: firstPage,
        endPage: lastPage,
        pagesCount: Math.max(1, lastPage - firstPage + 1),
        subchaptersCount: 0,
        avgPagesPerChapter: 0,
        included: true,
        isFallback: true,
      }];
    }

    const mapped = [];
    for (let i = 0; i < included.length; i++) {
      const cur = included[i];
      const start = i === 0 ? (cur.startPage < firstPage ? firstPage : cur.startPage) : cur.startPage;
      if (start > lastPage) continue;

      const next = included[i + 1];
      const end = next
        ? Math.min(lastPage, Math.max(start, next.startPage - 1))
        : Math.max(start, lastPage);

      const pagesCount = Math.max(1, end - start + 1);
      mapped.push({
        ...cur,
        index: mapped.length,
        startPage: start,
        endPage: end,
        pagesCount,
        avgPagesPerChapter: cur.subchaptersCount > 0 ? pagesCount / cur.subchaptersCount : 0,
      });
    }

    if (mapped.length === 0) {
      return [{
        id: 'sec-full',
        index: 0,
        label: 'Texto integral',
        shortLabel: '1',
        title: 'Leitura contínua',
        startPage: firstPage,
        endPage: lastPage,
        pagesCount: Math.max(1, lastPage - firstPage + 1),
        subchaptersCount: 0,
        avgPagesPerChapter: 0,
        included: true,
        isFallback: true,
      }];
    }

    if (mapped[0].startPage > firstPage) {
      mapped.unshift({
        id: 'sec-prefacio-auto',
        index: 0,
        label: 'Início',
        shortLabel: '·',
        title: 'Páginas iniciais',
        startPage: firstPage,
        endPage: mapped[0].startPage - 1,
        pagesCount: mapped[0].startPage - firstPage,
        subchaptersCount: 0,
        avgPagesPerChapter: 0,
        included: true,
      });
      mapped.forEach((s, idx) => { s.index = idx; });
    }

    return mapped;
  }

  function normalizeBook(book, todayStr) {
    const firstPage = Math.max(1, Math.round(Number(book.firstPage) || 1));
    const lastPage = Math.max(firstPage + 1, Math.round(Number(book.lastPage) || firstPage + 200));
    return {
      id: book.id || makeId('book'),
      title: String(book.title || 'Livro sem título').trim(),
      author: String(book.author || '').trim(),
      edition: String(book.edition || '').trim(),
      quote: String(book.quote || '').trim(),
      firstPage,
      lastPage,
      startDate: book.startDate || todayStr,
      targetDate: book.targetDate || addDays(todayStr, 30),
      sections: Array.isArray(book.sections) ? book.sections : [],
      sessions: Array.isArray(book.sessions) ? book.sessions : [],
    };
  }

  function recalculateSessionBounds(book) {
    book.sessions.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.createdAt || 0) - (b.createdAt || 0);
    });

    let cursor = book.firstPage - 1;
    book.sessions.forEach(s => {
      const nextEnd = Math.min(book.lastPage, cursor + Number(s.pagesRead || 0));
      const actualRead = Math.max(0, nextEnd - cursor);
      s.startPage = cursor + 1;
      s.endPage = nextEnd;
      s.pagesRead = actualRead;
      cursor = nextEnd;
    });

    book.sessions = book.sessions.filter(s => s.pagesRead > 0);
  }

  function formatSectionHeading(sec) {
    if (!sec) return 'Leitura';
    if (sec.title && sec.label && sec.title.toLowerCase() !== sec.label.toLowerCase()) {
      return `${sec.label} · ${sec.title}`;
    }
    return sec.title || sec.label;
  }

  function findSectionForPage(sections, page) {
    return sections.find(s => page >= s.startPage && page <= s.endPage)
      || (page < sections[0].startPage ? sections[0] : sections[sections.length - 1]);
  }

  function computeBookMetrics(book, todayStr) {
    const basePage = book.firstPage - 1;
    const total = Math.max(1, book.lastPage - book.firstPage + 1);
    const sections = computeNormalizedSections(book.sections, book.firstPage, book.lastPage);

    const sorted = [...book.sessions].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.createdAt || 0) - (b.createdAt || 0);
    });

    const pagesReadTotal = Math.min(total, sorted.reduce((acc, s) => acc + s.pagesRead, 0));
    const currentPage = basePage + pagesReadTotal;
    const remainingPages = Math.max(0, total - pagesReadTotal);
    const percent = total > 0 ? Math.min(100, (pagesReadTotal / total) * 100) : 0;

    const pagesReadToday = sorted
      .filter(s => s.date === todayStr)
      .reduce((acc, s) => acc + s.pagesRead, 0);

    const pagesReadAtMorning = Math.max(0, pagesReadTotal - pagesReadToday);
    const pageAtStartOfToday = basePage + pagesReadAtMorning;

    const totalDays = Math.max(1, diffDays(book.startDate, book.targetDate) + 1);
    const daysRemainingRaw = diffDays(todayStr, book.targetDate) + 1;
    const daysRemaining = Math.max(1, daysRemainingRaw);
    const isPastDeadline = daysRemainingRaw <= 0;

    const elapsedSinceStart = diffDays(book.startDate, todayStr) + 1;
    const clampedDayIndex = Math.max(1, Math.min(totalDays, elapsedSinceStart));

    const idealPagesReadToday = elapsedSinceStart < 1
      ? 0
      : Math.min(total, Math.ceil((total / totalDays) * clampedDayIndex));
    const idealPageToday = basePage + idealPagesReadToday;

    const pagesLeftAtMorning = Math.max(0, total - pagesReadAtMorning);
    const todayTargetDelta = remainingPages === 0 && pagesReadToday === 0
      ? 0
      : Math.ceil(pagesLeftAtMorning / daysRemaining);
    const todayTargetPage = Math.min(book.lastPage, pageAtStartOfToday + todayTargetDelta);
    const remainingForToday = Math.max(0, todayTargetPage - currentPage);
    const extraToday = Math.max(0, currentPage - todayTargetPage);

    const daysForNextPace = remainingForToday === 0 && daysRemaining > 1
      ? daysRemaining - 1
      : daysRemaining;
    const neededPace = remainingPages === 0
      ? 0
      : Math.ceil(remainingPages / Math.max(1, daysForNextPace));

    let avgPace = 0;
    let projectedEndDate = null;
    let daysDeltaVsTarget = 0;

    if (sorted.length > 0 && pagesReadTotal > 0) {
      const firstDate = sorted[0].date < book.startDate ? sorted[0].date : book.startDate;
      const activeWindowDays = Math.max(1, diffDays(firstDate, todayStr) + 1);
      avgPace = pagesReadTotal / activeWindowDays;

      if (remainingPages === 0) {
        projectedEndDate = sorted[sorted.length - 1].date;
      } else if (avgPace > 0) {
        const extraDaysNeeded = Math.ceil(remainingPages / avgPace);
        projectedEndDate = addDays(todayStr, extraDaysNeeded);
      }

      if (projectedEndDate) {
        daysDeltaVsTarget = diffDays(projectedEndDate, book.targetDate);
      }
    }

    const scheduleDiff = pagesReadTotal - idealPagesReadToday;
    const lookupPage = pagesReadTotal === 0
      ? book.firstPage
      : Math.max(book.firstPage, Math.min(book.lastPage, currentPage));
    const currentSection = findSectionForPage(sections, lookupPage);
    const targetSectionToday = findSectionForPage(sections, todayTargetPage);
    const nextPageToRead = Math.min(book.lastPage, currentPage + 1);

    let estimatedSubchapter = null;
    if (pagesReadTotal > 0 && currentSection.subchaptersCount > 0) {
      const span = Math.max(1, currentSection.endPage - currentSection.startPage + 1);
      const pos = Math.max(1, currentPage - currentSection.startPage + 1);
      estimatedSubchapter = Math.max(
        1,
        Math.min(currentSection.subchaptersCount, Math.round((pos / span) * currentSection.subchaptersCount))
      );
    }

    return {
      book,
      sorted,
      basePage,
      totalReadingPages: total,
      pagesReadTotal,
      currentPage,
      nextPageToRead,
      remainingPages,
      percent,
      pagesReadToday,
      pagesReadAtMorning,
      pageAtStartOfToday,
      totalDays,
      daysRemainingRaw,
      daysRemaining,
      isPastDeadline,
      idealPagesReadToday,
      idealPageToday,
      todayTargetDelta,
      todayTargetPage,
      remainingForToday,
      extraToday,
      neededPace,
      avgPace,
      projectedEndDate,
      daysDeltaVsTarget,
      scheduleDiff,
      sections,
      currentSection,
      targetSectionToday,
      estimatedSubchapter,
    };
  }

  function buildPaceChartMarkup(m, todayStr) {
    const W = 640;
    const H = 220;
    const pad = { top: 18, right: 20, bottom: 32, left: 46 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const totalDays = m.totalDays;
    const totalPages = m.totalReadingPages;

    const xForDay = (dayIdx) => {
      if (totalDays <= 1) return pad.left + plotW;
      return pad.left + (dayIdx / (totalDays - 1)) * plotW;
    };
    const yForRead = (pagesRead) =>
      pad.top + plotH - (Math.min(totalPages, Math.max(0, pagesRead)) / totalPages) * plotH;

    const yRatios = [0, 0.25, 0.5, 0.75, 1];
    let gridSvg = '';
    yRatios.forEach((r) => {
      const readVal = Math.round(totalPages * r);
      const bookPageVal = r === 0 ? m.book.firstPage : Math.min(m.book.lastPage, m.basePage + readVal);
      const y = yForRead(readVal);
      gridSvg += `
        <line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="var(--border-hairline)" stroke-width="1" stroke-dasharray="${r === 0 ? '' : '2,3'}" />
        <text x="${pad.left - 8}" y="${y + 3.5}" text-anchor="end" font-size="10" fill="var(--ink-muted)" class="tabular">p.${bookPageVal}</text>
      `;
    });

    const midDay = Math.floor((totalDays - 1) / 2);
    const xLabelIndices = totalDays <= 2 ? [0, totalDays - 1] : [0, midDay, totalDays - 1];
    let xLabelsSvg = '';
    xLabelIndices.forEach((idx) => {
      const x = xForDay(idx);
      const dateLabel = escapeHtml(formatShortDatePt(addDays(m.book.startDate, idx)));
      const anchor = idx === 0 ? 'start' : idx === totalDays - 1 ? 'end' : 'middle';
      xLabelsSvg += `
        <text x="${x}" y="${H - 8}" text-anchor="${anchor}" font-size="10" fill="var(--ink-muted)">${dateLabel}</text>
      `;
    });

    const idealPath = `M ${xForDay(0)} ${yForRead(0)} L ${xForDay(totalDays - 1)} ${yForRead(totalPages)}`;

    const todayIdx = diffDays(m.book.startDate, todayStr);
    let todayLineSvg = '';
    if (todayIdx >= 0 && todayIdx < totalDays) {
      const tx = xForDay(todayIdx);
      todayLineSvg = `
        <line x1="${tx}" y1="${pad.top}" x2="${tx}" y2="${pad.top + plotH}" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="2,2" />
        <text x="${tx}" y="${pad.top - 5}" text-anchor="middle" font-size="9" fill="var(--ink-muted)" letter-spacing="0.08em">HOJE</text>
      `;
    }

    const dailyMap = {};
    m.sorted.forEach(s => {
      dailyMap[s.date] = (dailyMap[s.date] || 0) + s.pagesRead;
    });

    let realPathSvg = '';
    let realAreaSvg = '';
    let lastPointSvg = '';

    if (m.sorted.length > 0) {
      const maxDayToDraw = Math.max(
        0,
        Math.min(
          totalDays - 1,
          Math.max(todayIdx, diffDays(m.book.startDate, m.sorted[m.sorted.length - 1].date))
        )
      );
      let running = 0;

      m.sorted.forEach(s => {
        if (s.date < m.book.startDate) running += s.pagesRead;
      });

      const pts = [];
      for (let d = 0; d <= maxDayToDraw; d++) {
        const dStr = addDays(m.book.startDate, d);
        running = Math.min(totalPages, running + (dailyMap[dStr] || 0));
        pts.push({ x: xForDay(d), y: yForRead(running), read: running });
      }

      if (pts.length > 0) {
        const dStrPath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        const areaPath = `${dStrPath} L ${pts[pts.length - 1].x.toFixed(1)} ${yForRead(0).toFixed(1)} L ${pts[0].x.toFixed(1)} ${yForRead(0).toFixed(1)} Z`;

        realAreaSvg = `<path d="${areaPath}" fill="var(--crimson)" opacity="0.08" />`;
        realPathSvg = `<path d="${dStrPath}" fill="none" stroke="var(--crimson)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />`;

        const last = pts[pts.length - 1];
        lastPointSvg = `<circle cx="${last.x}" cy="${last.y}" r="4.5" fill="var(--bg-surface)" stroke="var(--crimson)" stroke-width="2.2" />`;
      }
    }

    return `
      ${gridSvg}
      ${todayLineSvg}
      <path d="${idealPath}" fill="none" stroke="var(--gold)" stroke-width="1.5" stroke-dasharray="5,4" />
      ${realAreaSvg}
      ${realPathSvg}
      ${lastPointSvg}
      ${xLabelsSvg}
    `;
  }

  async function compressImageFile(file, maxDim = 1600, quality = 0.86) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Imagem inválida ou corrompida.'));
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);

          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          const base64 = dataUrl.split(',')[1];
          resolve({
            id: makeId('img'),
            name: file.name || 'sumario.jpg',
            mimeType: 'image/jpeg',
            dataUrl,
            base64,
          });
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  (window.__ascendRegisterData || function (n, f) { document.addEventListener('alpine:init', function () { Alpine.data(n, f); }); })('readingNotebook', () => {
    const todayStr = toDateStr(new Date());
    const currentYear = new Date().getFullYear();
    const defaultEndOfYear = `${currentYear}-12-31`;
    const defaultTargetStr = diffDays(todayStr, defaultEndOfYear) >= 7
      ? defaultEndOfYear
      : addDays(todayStr, 30);

    let saveTimer = null;
    let saveInFlight = false;
    let saveQueued = false;
    let toastTimer = null;

    return {
        todayStr,
        defaultTargetStr,

        // Estado principal sincronizado com o banco de dados
        books: [],
        activeBookId: null,
        darkMode: false,
        dbReady: true,
        syncState: 'synced', // 'synced' | 'saving' | 'local' | 'error'

        // Estado de UI
        inputMode: 'page', // 'page' | 'delta'
        activeTab: 'pace', // 'pace' | 'toc' | 'log' | 'calendar'
        selectedSectionIndex: null,

        // Formulário de leitura
        logDate: todayStr,
        logPagesInput: '',
        logNote: '',
        showNoteField: false,
        formError: '',

        // Toast inline
        toast: { visible: false, message: '', tone: 'neutral' },

        // Modal Estante
        libraryModalOpen: false,
        pendingDeleteBookId: null,

        // Modal Editor / Scanner de Sumário
        editorModalOpen: false,
        editorDragOver: false,
        editor: {
          mode: 'new', // 'new' | 'edit'
          editingBookId: null,
          title: '',
          author: '',
          edition: '',
          firstPage: 1,
          lastPage: '',
          startDate: todayStr,
          targetDate: addDays(todayStr, 30),
          photos: [],
          sections: [],
          isAnalyzing: false,
          aiMessage: '',
          aiTone: 'info',
          error: '',
        },

        // Modal Configurações & Backup
        settingsModalOpen: false,
        settings: {
          firstPage: 1,
          lastPage: 200,
          startDate: todayStr,
          targetDate: addDays(todayStr, 30),
          error: '',
          resetConfirm: false,
        },

        async init() {
          if (window.__ascendOnLeave) {
            window.__ascendOnLeave(() => {
              if (saveTimer) {
                clearTimeout(saveTimer);
                saveTimer = null;
                this.flushSaveToDatabase();
              }
              if (toastTimer) {
                clearTimeout(toastTimer);
                toastTimer = null;
              }
            });
          }
          await this.loadAppState(window.__READING_INITIAL_STATE__);
        },

        /* -----------------------------------------------------
         * PERSISTÊNCIA NO BANCO DE DADOS (SUPABASE)
         * ----------------------------------------------------- */
        async loadAppState(prefetchedState = null) {
          let state = prefetchedState;
          if (!state) {
            try {
              const res = await fetch('/api/reading/state', { credentials: 'same-origin' });
              if (res.ok) {
                state = await res.json();
              }
            } catch (err) {
              state = null;
            }
          }

          if (state && state.dbReady !== false) {
            this.dbReady = true;
            this.syncState = 'synced';
            const serverBooks = Array.isArray(state.books) ? state.books : [];

            // Se o usuario cadastrou livros localmente antes de aplicar o SQL, sobe automaticamente para o banco
            if (serverBooks.length === 0) {
              try {
                const rawCached = localStorage.getItem(LOCAL_CACHE_KEY);
                if (rawCached) {
                  const cached = JSON.parse(rawCached);
                  if (Array.isArray(cached.books) && cached.books.length > 0) {
                    this.books = cached.books.map(b => {
                      const norm = normalizeBook(b, this.todayStr);
                      recalculateSessionBounds(norm);
                      return norm;
                    });
                    this.activeBookId = this.books.some(b => b.id === cached.activeBookId)
                      ? cached.activeBookId
                      : this.books[0].id;
                    if (typeof cached.darkMode === 'boolean') {
                      this.darkMode = cached.darkMode;
                    }
                    await this.flushSaveToDatabase();
                    return true;
                  }
                }
              } catch (err) {
                // Ignora erro de cache local
              }
            }

            this.books = serverBooks.map(b => {
              const norm = normalizeBook(b, this.todayStr);
              recalculateSessionBounds(norm);
              return norm;
            });
            this.activeBookId = this.books.some(b => b.id === state.activeBookId)
              ? state.activeBookId
              : (this.books[0]?.id || null);
            if (state.inputMode === 'page' || state.inputMode === 'delta') {
              this.inputMode = state.inputMode;
            }
            if (['pace', 'toc', 'log', 'calendar'].includes(state.activeTab)) {
              this.activeTab = state.activeTab;
            }
            try {
              const rawCached = localStorage.getItem(LOCAL_CACHE_KEY);
              const parsed = rawCached ? JSON.parse(rawCached) : null;
              if (parsed && typeof parsed.darkMode === 'boolean') {
                this.darkMode = parsed.darkMode;
              } else {
                this.darkMode = Boolean(state.darkMode);
              }
            } catch (e) {
              this.darkMode = Boolean(state.darkMode);
            }
            this.writeLocalCache();
            return true;
          }

          // Fallback temporário caso a migração SQL do Supabase ainda não tenha sido rodada
          this.dbReady = state ? Boolean(state.dbReady) : false;
          this.syncState = 'local';
          try {
            const raw = localStorage.getItem(LOCAL_CACHE_KEY);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed.books)) {
                this.books = parsed.books.map(b => {
                  const norm = normalizeBook(b, this.todayStr);
                  recalculateSessionBounds(norm);
                  return norm;
                });
                this.activeBookId = this.books.some(b => b.id === parsed.activeBookId)
                  ? parsed.activeBookId
                  : (this.books[0]?.id || null);
                if (typeof parsed.darkMode === 'boolean') {
                  this.darkMode = parsed.darkMode;
                }
                if (parsed.inputMode === 'page' || parsed.inputMode === 'delta') {
                  this.inputMode = parsed.inputMode;
                }
                if (['pace', 'toc', 'log', 'calendar'].includes(parsed.activeTab)) {
                  this.activeTab = parsed.activeTab;
                }
                return true;
              }
            }
          } catch (err) {
            // Ignora falha de leitura local
          }
          return false;
        },

        writeLocalCache() {
          try {
            localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify({
              version: 2,
              activeBookId: this.activeBookId,
              darkMode: this.darkMode,
              inputMode: this.inputMode,
              activeTab: this.activeTab,
              books: this.books,
            }));
          } catch (err) {
            // Silencioso
          }
        },

        saveAppState() {
          this.writeLocalCache();

          if (!this.dbReady) {
            this.syncState = 'local';
          } else {
            this.syncState = 'saving';
          }

          clearTimeout(saveTimer);
          saveTimer = setTimeout(() => {
            this.flushSaveToDatabase();
          }, 180);
        },

        async flushSaveToDatabase() {
          if (saveInFlight) {
            saveQueued = true;
            return;
          }
          saveInFlight = true;

          const payload = {
            activeBookId: this.activeBookId,
            darkMode: this.darkMode,
            inputMode: this.inputMode,
            activeTab: this.activeTab,
            books: this.books,
          };

          try {
            const res = await fetch('/api/reading/state', {
              method: 'PUT',
              credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });

            if (res.status === 401) {
              window.location.href = '/auth';
              return;
            }

            if (!res.ok) {
              this.syncState = 'error';
              return;
            }

            const data = await res.json();
            if (data.dbReady === false) {
              this.dbReady = false;
              this.syncState = 'local';
            } else {
              this.dbReady = true;
              if (data.idMap && typeof data.idMap === 'object') {
                let changed = false;
                this.books = this.books.map(b => {
                  const mapped = data.idMap[b.id];
                  if (mapped && mapped !== b.id) {
                    changed = true;
                    return { ...b, id: mapped };
                  }
                  return b;
                });
                if (this.activeBookId && data.idMap[this.activeBookId]) {
                  this.activeBookId = data.idMap[this.activeBookId];
                  changed = true;
                }
                if (changed) this.writeLocalCache();
              }
              this.syncState = 'synced';
            }
          } catch (err) {
            this.syncState = 'error';
          } finally {
            saveInFlight = false;
            if (saveQueued) {
              saveQueued = false;
              this.flushSaveToDatabase();
            }
          }
        },

        /* -----------------------------------------------------
         * CHAMADA AO BACKEND GEMINI VISION (extractTocFromPhotos)
         * ----------------------------------------------------- */
        async extractTocFromPhotos(photos) {
          const response = await fetch('/api/reading/extract-toc', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              photos: photos.map(p => ({
                mimeType: p.mimeType,
                base64: p.base64,
              })),
            }),
          });

          if (response.status === 401) {
            window.location.href = '/auth';
            throw new Error('Sessão expirada. Faça login novamente.');
          }

          const body = await response.json().catch(() => ({}));
          if (!response.ok) {
            throw new Error(body.detail || `Erro HTTP ${response.status}`);
          }
          if (!body || !Array.isArray(body.sections) || body.sections.length === 0) {
            throw new Error('Não foi possível identificar capítulos com números de página nessa foto.');
          }
          return body;
        },

        /* -----------------------------------------------------
         * GETTERS COMPUTADOS DO LIVRO ATIVO
         * ----------------------------------------------------- */
        getActiveBook() {
          if (!this.books || this.books.length === 0) return null;
          return this.books.find(b => b.id === this.activeBookId) || this.books[0];
        },

        get activeBook() {
          return this.getActiveBook();
        },

        get metrics() {
          const book = this.activeBook;
          if (!book) return null;
          return computeBookMetrics(book, this.todayStr);
        },

        get headerMetaLine() {
          const m = this.metrics;
          if (!m) return 'Biblioteca Pessoal · Habit Forge';
          const b = m.book;
          const parts = [];
          if (b.author) parts.push(b.author);
          if (b.edition) parts.push(b.edition);
          parts.push(`p. ${b.firstPage}–${b.lastPage} (${m.totalReadingPages} págs)`);
          return parts.join(' · ');
        },

        get todayDateLabel() {
          return formatFullDatePt(this.todayStr);
        },

        get countdownInfo() {
          const m = this.metrics;
          if (!m) return { text: '—', color: 'var(--crimson)' };
          if (m.remainingPages === 0) {
            return { text: 'Obra concluída', color: 'var(--forest)' };
          }
          if (m.isPastDeadline) {
            const late = Math.abs(m.daysRemainingRaw) + 1;
            return { text: `${late} ${late === 1 ? 'dia' : 'dias'} após o prazo`, color: 'var(--crimson)' };
          }
          return {
            text: `${m.daysRemaining} ${m.daysRemaining === 1 ? 'dia restante' : 'dias restantes'} até ${formatShortDatePt(m.book.targetDate)}`,
            color: 'var(--crimson)',
          };
        },

        get heroGoal() {
          const m = this.metrics;
          if (!m) return {};
          const b = m.book;

          let chapterHint = '';
          if (m.currentSection.avgPagesPerChapter > 0) {
            const estCaps = Math.max(1, Math.round(m.remainingForToday / m.currentSection.avgPagesPerChapter));
            chapterHint = ` (~${estCaps} ${estCaps === 1 ? 'capítulo' : 'capítulos'})`;
          } else if (!m.targetSectionToday.isFallback) {
            chapterHint = ` (${formatSectionHeading(m.targetSectionToday)})`;
          }

          if (m.remainingPages === 0) {
            return {
              kicker: 'Leitura encerrada',
              primary: `p. ${b.lastPage}`,
              delta: `${m.totalReadingPages} págs · 100%`,
              deltaColor: 'var(--forest)',
              subtext: `Você concluiu toda a leitura de ${b.title}.`,
              showQuickGoal: false,
            };
          }
          if (m.remainingForToday === 0) {
            return {
              kicker: 'Meta de hoje cumprida',
              primary: `p. ${m.currentPage}`,
              delta: m.extraToday > 0 ? `(+${m.extraToday} de folga hoje)` : `(${m.pagesReadToday} págs hoje)`,
              deltaColor: 'var(--forest)',
              subtext: `Amanhã o ritmo necessário é de ${m.neededPace} páginas por dia (a partir da p. ${m.nextPageToRead}).`,
              showQuickGoal: false,
            };
          }
          return {
            kicker: 'Meta de hoje',
            primary: `p. ${m.todayTargetPage}`,
            delta: m.pagesReadToday > 0 ? `(faltam ${m.remainingForToday} págs)` : `(+${m.remainingForToday} págs)`,
            deltaColor: 'var(--ink-secondary)',
            subtext: m.pagesReadToday > 0
              ? `Você já leu ${m.pagesReadToday} páginas hoje (parou na p. ${m.currentPage}). Vá até a p. ${m.todayTargetPage}${chapterHint} para fechar o dia.`
              : `Leia da p. ${m.nextPageToRead} até a p. ${m.todayTargetPage}${chapterHint} para garantir ${formatShortDatePt(b.targetDate)}.`,
            showQuickGoal: true,
          };
        },

        get scheduleStatus() {
          const m = this.metrics;
          if (!m) return {};
          if (m.remainingPages === 0) {
            return { dot: 'var(--forest)', text: 'Concluído', color: 'var(--forest)' };
          }
          if (m.scheduleDiff > 0) {
            return { dot: 'var(--forest)', text: `+${m.scheduleDiff} págs de margem`, color: 'var(--forest)' };
          }
          if (m.scheduleDiff === 0) {
            return { dot: 'var(--gold)', text: 'No ritmo exato do prazo', color: 'var(--ink-primary)' };
          }
          const deficit = Math.abs(m.scheduleDiff);
          const isAccumulatedDelay = m.pagesReadAtMorning < Math.max(
            0,
            m.idealPagesReadToday - Math.ceil(m.totalReadingPages / m.totalDays)
          );
          return {
            dot: isAccumulatedDelay ? 'var(--crimson)' : 'var(--gold)',
            text: isAccumulatedDelay
              ? `${deficit} págs atrás do cronograma`
              : `Faltam ${deficit} págs para o ritmo de hoje`,
            color: isAccumulatedDelay ? 'var(--crimson)' : 'var(--ink-primary)',
          };
        },

        get projectionInfo() {
          const m = this.metrics;
          if (!m) return {};
          const b = m.book;
          if (m.remainingPages === 0) {
            return {
              label: `Finalizado em ${formatShortDatePt(m.projectedEndDate || this.todayStr)}`,
              sub: m.daysDeltaVsTarget >= 0
                ? 'Dentro do prazo definido'
                : `${Math.abs(m.daysDeltaVsTarget)} dias após a meta inicial`,
              color: 'var(--forest)',
            };
          }
          if (!m.projectedEndDate) {
            return {
              label: `Alvo: ${formatShortDatePt(b.targetDate)}`,
              sub: `Ritmo base de ${m.neededPace} págs/dia`,
              color: 'var(--ink-muted)',
            };
          }
          if (m.daysDeltaVsTarget > 0) {
            return {
              label: formatShortDatePt(m.projectedEndDate),
              sub: `${m.daysDeltaVsTarget} ${m.daysDeltaVsTarget === 1 ? 'dia' : 'dias'} antes do prazo (${m.avgPace.toFixed(1)} págs/dia)`,
              color: 'var(--forest)',
            };
          }
          if (m.daysDeltaVsTarget === 0) {
            return {
              label: formatShortDatePt(m.projectedEndDate),
              sub: `Exatamente no prazo (${m.avgPace.toFixed(1)} págs/dia)`,
              color: 'var(--gold)',
            };
          }
          const late = Math.abs(m.daysDeltaVsTarget);
          return {
            label: formatShortDatePt(m.projectedEndDate),
            sub: `${late} ${late === 1 ? 'dia' : 'dias'} após o prazo (${m.avgPace.toFixed(1)} págs/dia)`,
            color: 'var(--crimson)',
          };
        },

        get inputPlaceholder() {
          const m = this.metrics;
          if (!m) return 'Ex: 40';
          if (this.inputMode === 'page') {
            return m.remainingPages > 0 ? `Ex: ${m.todayTargetPage}` : `${m.book.lastPage}`;
          }
          return m.remainingForToday > 0 ? `Ex: ${m.remainingForToday}` : 'Ex: 20';
        },

        get inputHintText() {
          const m = this.metrics;
          if (!m) return '—';
          return this.inputMode === 'page' ? `até p. ${m.book.lastPage}` : 'págs lidas';
        },

        get realSectionsCount() {
          const m = this.metrics;
          if (!m) return 0;
          return m.sections.filter(s => !s.isFallback).length;
        },

        get idealPct() {
          const m = this.metrics;
          if (!m || m.totalReadingPages <= 0) return 0;
          return Math.min(100, (m.idealPagesReadToday / m.totalReadingPages) * 100);
        },

        get idealLabelPct() {
          return Math.max(8, Math.min(92, this.idealPct));
        },

        get partDetailText() {
          const m = this.metrics;
          if (!m) return '—';
          const idx = this.selectedSectionIndex !== null && this.selectedSectionIndex < m.sections.length
            ? this.selectedSectionIndex
            : m.currentSection.index;
          const sec = m.sections[idx] || m.currentSection;
          const isCurrent = sec.index === m.currentSection.index && m.remainingPages > 0;
          const heading = formatSectionHeading(sec);

          if (isCurrent && m.pagesReadTotal > 0) {
            const leftInSec = Math.max(0, sec.endPage - m.currentPage);
            const capLabel = m.estimatedSubchapter ? ` · ~cap. ${m.estimatedSubchapter}/${sec.subchaptersCount}` : '';
            const leftLabel = leftInSec > 0 ? ` · faltam ${leftInSec} págs nesta divisão` : ' · divisão finalizada';
            return `Atual — ${heading}: págs. ${sec.startPage}–${sec.endPage}${capLabel}${leftLabel}`;
          }
          const prefix = isCurrent ? 'Atual — ' : '';
          const subLabel = sec.subchaptersCount > 0 ? ` · ${sec.subchaptersCount} caps` : '';
          return `${prefix}${heading}: págs. ${sec.startPage}–${sec.endPage} · ${sec.pagesCount} págs${subLabel}`;
        },

        get paceChartSvgMarkup() {
          const m = this.metrics;
          if (!m) return '';
          return buildPaceChartMarkup(m, this.todayStr);
        },

        get chartFootnote() {
          const m = this.metrics;
          if (!m) return '';
          if (m.sorted.length === 0) {
            return 'Registre sua primeira leitura acima para acompanhar sua curva real contra a linha ideal.';
          }
          if (m.remainingPages === 0) {
            return `Curva encerrada: você completou toda a leitura até a p. ${m.book.lastPage}.`;
          }
          if (m.scheduleDiff >= 0) {
            return `Você está acima da linha ideal (+${m.scheduleDiff} páginas de vantagem).`;
          }
          return `Sua curva está ${Math.abs(m.scheduleDiff)} páginas abaixo da linha ideal de hoje.`;
        },

        get completedSectionsCount() {
          const m = this.metrics;
          if (!m) return 0;
          return m.sections.filter(sec => m.pagesReadTotal > 0 && m.currentPage >= sec.endPage).length;
        },

        get reversedSessions() {
          const m = this.metrics;
          if (!m) return [];
          return [...m.sorted].reverse().map(session => {
            const sec = findSectionForPage(m.sections, session.endPage);
            return {
              ...session,
              sectionHeading: sec && !sec.isFallback ? formatSectionHeading(sec) : '',
            };
          });
        },

        get calendarCells() {
          const m = this.metrics;
          if (!m) return [];
          const byDate = {};
          m.sorted.forEach(s => {
            byDate[s.date] = (byDate[s.date] || 0) + s.pagesRead;
          });

          const maxCells = Math.min(m.totalDays, 62);
          let projectedCursor = m.currentPage;
          const cells = [];

          for (let i = 0; i < maxCells; i++) {
            const dStr = addDays(m.book.startDate, i);
            const dt = parseDateStr(dStr);
            const dayNum = dt.getDate();
            const monthShort = dt.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
            const isToday = dStr === this.todayStr;
            const isPast = dStr < this.todayStr;
            const pagesOnDay = byDate[dStr] || 0;

            let bottomText = '—';
            let bottomColor = 'var(--ink-muted)';
            let bottomWeight = 'font-normal';

            if (pagesOnDay > 0) {
              bottomText = `+${pagesOnDay}p`;
              bottomColor = 'var(--forest)';
              bottomWeight = 'font-medium';
            } else if (isToday) {
              if (m.remainingForToday > 0) {
                bottomText = `p. ${m.todayTargetPage}`;
                bottomColor = 'var(--crimson)';
                bottomWeight = 'font-medium';
              } else {
                bottomText = 'OK';
                bottomColor = 'var(--forest)';
              }
            } else if (!isPast) {
              projectedCursor = Math.min(m.book.lastPage, projectedCursor + m.neededPace);
              bottomText = `p. ${projectedCursor}`;
            }

            cells.push({
              date: dStr,
              dayNum,
              monthShort,
              isToday,
              pagesOnDay,
              bottomText,
              bottomColor,
              bottomWeight,
            });
          }
          return cells;
        },

        get editorSectionEndMap() {
          const lastPageVal = parseInt(this.editor.lastPage, 10) || 0;
          const includedSorted = this.editor.sections
            .filter(s => s.included && Number(s.startPage) > 0)
            .sort((a, b) => Number(a.startPage) - Number(b.startPage));

          const endMap = {};
          for (let i = 0; i < includedSorted.length; i++) {
            const cur = includedSorted[i];
            const next = includedSorted[i + 1];
            if (next) {
              endMap[cur.id] = Math.max(Number(cur.startPage), Number(next.startPage) - 1);
            } else {
              endMap[cur.id] = lastPageVal >= Number(cur.startPage) ? lastPageVal : null;
            }
          }
          return endMap;
        },

        get editorActiveSectionsCount() {
          return this.editor.sections.filter(s => s.included).length;
        },

        get editorFooterSummary() {
          const firstP = parseInt(this.editor.firstPage, 10);
          const lastP = parseInt(this.editor.lastPage, 10);
          const activeCount = this.editorActiveSectionsCount;
          if (firstP > 0 && lastP > firstP) {
            const total = lastP - firstP + 1;
            return `p. ${firstP}–${lastP} (${total} págs) · ${activeCount} ${activeCount === 1 ? 'divisão' : 'divisões'}`;
          }
          return `${activeCount} ${activeCount === 1 ? 'divisão' : 'divisões'} · defina a página final`;
        },

        get colophonText() {
          const b = this.activeBook;
          if (!b) return 'Caderno de Leitura · ASCEND';
          const parts = [b.title];
          if (b.author) parts.push(b.author);
          if (b.edition) parts.push(b.edition);
          return parts.join(' · ');
        },

        /* -----------------------------------------------------
         * HELPERS DE FORMATAÇÃO & UI
         * ----------------------------------------------------- */
        formatShortDate(dateStr) {
          return formatShortDatePt(dateStr);
        },

        formatHeading(sec) {
          return formatSectionHeading(sec);
        },

        sectionProgress(sec) {
          const m = this.metrics;
          if (!m) return { isCompleted: false, isCurrent: false, pct: 0 };
          const isCompleted = m.pagesReadTotal > 0 && m.currentPage >= sec.endPage;
          const isCurrent = m.remainingPages > 0 && sec.index === m.currentSection.index && m.pagesReadTotal > 0;
          const readInSec = m.pagesReadTotal === 0
            ? 0
            : Math.max(0, Math.min(sec.pagesCount, m.currentPage - sec.startPage + 1));
          const pct = Math.round((readInSec / sec.pagesCount) * 100);
          return { isCompleted, isCurrent, pct };
        },

        segmentWidthPct(sec) {
          const m = this.metrics;
          if (!m || m.totalReadingPages <= 0) return 100;
          return (sec.pagesCount / m.totalReadingPages) * 100;
        },

        isSegmentCovered(sec) {
          const m = this.metrics;
          if (!m || m.totalReadingPages <= 0) return false;
          const midOffset = (((sec.startPage + sec.endPage) / 2 - m.basePage) / m.totalReadingPages) * 100;
          return m.percent >= midOffset;
        },

        showToast(message, tone = 'neutral') {
          clearTimeout(toastTimer);
          this.toast = { visible: true, message, tone };
          toastTimer = setTimeout(() => {
            this.toast.visible = false;
          }, 4500);
        },

        toggleDarkMode() {
          this.darkMode = !this.darkMode;
          this.saveAppState();
        },

        setInputMode(mode) {
          this.inputMode = mode === 'delta' ? 'delta' : 'page';
          this.formError = '';
          this.saveAppState();
          this.$nextTick(() => this.$refs.inputPagesRef?.focus());
        },

        setActiveTab(tab) {
          if (['pace', 'toc', 'log', 'calendar'].includes(tab)) {
            this.activeTab = tab;
            this.saveAppState();
          }
        },

        fillQuickGoal() {
          const m = this.metrics;
          if (!m) return;
          this.logPagesInput = this.inputMode === 'page' ? String(m.todayTargetPage) : String(m.remainingForToday);
          this.formError = '';
          this.$nextTick(() => this.$refs.inputPagesRef?.focus());
        },

        toggleSectionSelection(idx) {
          this.selectedSectionIndex = this.selectedSectionIndex === idx ? null : idx;
        },

        loadSampleBook() {
          const sample = normalizeBook(
            createSampleAnnaBook(this.todayStr, this.defaultTargetStr),
            this.todayStr
          );
          this.books.unshift(sample);
          this.activeBookId = sample.id;
          this.selectedSectionIndex = null;
          this.saveAppState();
          this.showToast('Livro de exemplo “Anna Kariênina” adicionado à estante.', 'success');
        },

        async copyMigrationSql() {
          try {
            await navigator.clipboard.writeText(MIGRATION_SQL_SNIPPET);
            this.showToast('SQL copiado! Cole no SQL Editor do Supabase para ativar o banco.', 'success');
          } catch (err) {
            this.showToast('Veja o arquivo supabase/migrations/20261208161500_reading_module.sql.', 'neutral');
          }
        },

        /* -----------------------------------------------------
         * REGISTRO & REMOÇÃO DE SESSÕES
         * ----------------------------------------------------- */
        handleLogSubmit() {
          this.formError = '';
          const book = this.activeBook;
          const m = this.metrics;
          if (!book || !m) return;

          const rawVal = parseInt(this.logPagesInput, 10);
          const dateVal = this.logDate || this.todayStr;
          const noteVal = (this.logNote || '').trim();

          if (isNaN(rawVal) || rawVal <= 0) {
            this.formError = 'Informe um número de páginas válido.';
            return;
          }

          let pagesRead = 0;
          if (this.inputMode === 'page') {
            if (rawVal > book.lastPage) {
              this.formError = `A leitura está configurada até a página ${book.lastPage}.`;
              return;
            }
            if (rawVal < book.firstPage) {
              this.formError = `A leitura está configurada a partir da página ${book.firstPage}.`;
              return;
            }
            if (rawVal <= m.currentPage) {
              this.formError = `Você já registrou até a página ${m.currentPage}. Informe uma página adiante ou troque para “+ Páginas lidas”.`;
              return;
            }
            pagesRead = rawVal - m.currentPage;
          } else {
            if (m.remainingPages === 0) {
              this.formError = 'Você já completou todas as páginas deste livro.';
              return;
            }
            pagesRead = Math.min(rawVal, m.remainingPages);
          }

          book.sessions.push({
            id: makeId('ses'),
            date: dateVal,
            startPage: m.currentPage + 1,
            endPage: Math.min(book.lastPage, m.currentPage + pagesRead),
            pagesRead,
            note: noteVal,
            createdAt: Date.now(),
          });

          recalculateSessionBounds(book);
          this.saveAppState();

          this.logPagesInput = '';
          this.logNote = '';
          this.showNoteField = false;

          const updated = computeBookMetrics(book, this.todayStr);
          if (updated.remainingPages === 0) {
            this.showToast(`Leitura concluída! Você terminou ${book.title}.`, 'success');
          } else if (updated.remainingForToday === 0 && m.remainingForToday > 0) {
            this.showToast(`+${pagesRead} páginas registradas (p. ${updated.currentPage}). Meta de hoje cumprida!`, 'success');
          } else {
            this.showToast(`+${pagesRead} páginas registradas (parou na p. ${updated.currentPage}).`, 'neutral');
          }
        },

        removeSession(sessionId) {
          const book = this.activeBook;
          if (!book) return;
          book.sessions = book.sessions.filter(s => s.id !== sessionId);
          recalculateSessionBounds(book);
          this.saveAppState();
          this.showToast('Registro removido do caderno.', 'neutral');
        },

        /* -----------------------------------------------------
         * MODAL DA ESTANTE / BIBLIOTECA
         * ----------------------------------------------------- */
        openLibraryModal() {
          this.pendingDeleteBookId = null;
          this.libraryModalOpen = true;
        },

        closeLibraryModal() {
          this.libraryModalOpen = false;
          this.pendingDeleteBookId = null;
        },

        selectBook(bookId) {
          const book = this.books.find(b => b.id === bookId);
          if (!book) return;
          this.activeBookId = book.id;
          this.selectedSectionIndex = null;
          this.saveAppState();
          this.closeLibraryModal();
          this.showToast(`Livro ativo: ${book.title}`, 'neutral');
        },

        confirmDeleteBook(bookId) {
          this.books = this.books.filter(b => b.id !== bookId);
          if (this.activeBookId === bookId) {
            this.activeBookId = this.books[0]?.id || null;
            this.selectedSectionIndex = null;
          }
          this.pendingDeleteBookId = null;
          this.saveAppState();
          this.showToast('Livro removido da estante.', 'neutral');
        },

        bookCardMetrics(book) {
          return computeBookMetrics(book, this.todayStr);
        },

        bookRealSectionsCount(book) {
          return (book.sections || []).filter(s => s && s.included !== false).length;
        },

        /* -----------------------------------------------------
         * MODAL EDITOR DE LIVRO + LEITOR DE SUMÁRIO POR FOTO
         * ----------------------------------------------------- */
        openBookEditor(mode = 'new', book = null) {
          this.editor.mode = mode;
          this.editor.editingBookId = book ? book.id : null;
          this.editor.photos = [];
          this.editor.isAnalyzing = false;
          this.editor.aiMessage = '';
          this.editor.aiTone = 'info';
          this.editor.error = '';

          if (mode === 'edit' && book) {
            this.editor.title = book.title;
            this.editor.author = book.author || '';
            this.editor.edition = book.edition || '';
            this.editor.firstPage = book.firstPage;
            this.editor.lastPage = book.lastPage;
            this.editor.startDate = book.startDate;
            this.editor.targetDate = book.targetDate;
            this.editor.sections = (book.sections || []).map(s => ({
              id: s.id || makeId('sec'),
              label: s.label || '',
              shortLabel: s.shortLabel || '',
              title: s.title || '',
              startPage: Number(s.startPage) || book.firstPage,
              subchaptersCount: Number(s.subchaptersCount) || 0,
              included: s.included !== false,
            }));
          } else {
            this.editor.title = '';
            this.editor.author = '';
            this.editor.edition = '';
            this.editor.firstPage = 1;
            this.editor.lastPage = '';
            this.editor.startDate = this.todayStr;
            this.editor.targetDate = addDays(this.todayStr, 30);
            this.editor.sections = [];
          }

          this.editorModalOpen = true;
        },

        closeBookEditor() {
          if (this.editor.isAnalyzing) return;
          this.editorModalOpen = false;
        },

        async handlePhotoFilesSelected(fileList) {
          const files = Array.from(fileList || []).filter(f => f.type && f.type.startsWith('image/'));
          if (files.length === 0) return;

          try {
            this.editor.aiTone = 'info';
            this.editor.aiMessage = 'Preparando imagem(ns) do sumário...';
            for (const file of files) {
              if (this.editor.photos.length >= 6) break;
              const compressed = await compressImageFile(file);
              this.editor.photos.push(compressed);
            }
            this.editor.aiTone = 'info';
            this.editor.aiMessage = `${this.editor.photos.length} ${this.editor.photos.length === 1 ? 'foto carregada' : 'fotos carregadas'}. Clique em “Identificar capítulos e páginas com IA”.`;
          } catch (err) {
            this.editor.aiTone = 'error';
            this.editor.aiMessage = err.message || 'Erro ao carregar a imagem.';
          } finally {
            if (this.$refs.tocPhotoInput) {
              this.$refs.tocPhotoInput.value = '';
            }
          }
        },

        handlePhotoDrop(event) {
          this.editorDragOver = false;
          this.handlePhotoFilesSelected(event.dataTransfer?.files);
        },

        removeEditorPhoto(photoId) {
          if (this.editor.isAnalyzing) return;
          this.editor.photos = this.editor.photos.filter(p => p.id !== photoId);
          if (this.editor.photos.length === 0) {
            this.editor.aiMessage = '';
          }
        },

        clearEditorPhotos() {
          if (this.editor.isAnalyzing) return;
          this.editor.photos = [];
          this.editor.aiMessage = '';
        },

        async handleAnalyzeTocClick() {
          if (this.editor.isAnalyzing || this.editor.photos.length === 0) return;

          this.editor.isAnalyzing = true;
          this.editor.aiTone = 'info';
          this.editor.aiMessage = 'Analisando a foto do sumário e extraindo capítulos e números de página...';

          try {
            const data = await this.extractTocFromPhotos(this.editor.photos);

            if (data.bookTitle && !String(this.editor.title).trim()) {
              this.editor.title = data.bookTitle.trim();
            }
            if (data.author && !String(this.editor.author).trim()) {
              this.editor.author = data.author.trim();
            }
            if (data.editionNotes && !String(this.editor.edition).trim()) {
              this.editor.edition = data.editionNotes.trim();
            }

            const extracted = data.sections
              .filter(s => s && Number(s.startPage) > 0)
              .map((s, idx) => ({
                id: makeId('sec'),
                label: String(s.label || `Cap. ${idx + 1}`).trim(),
                shortLabel: deriveShortLabel(s.label, idx),
                title: String(s.title || '').trim(),
                startPage: Math.round(Number(s.startPage)),
                subchaptersCount: Number(s.subchaptersCount) > 0 ? Math.round(Number(s.subchaptersCount)) : 0,
                included: s.isMainContent !== false,
              }))
              .sort((a, b) => a.startPage - b.startPage);

            if (extracted.length > 0 && !extracted.some(s => s.included)) {
              extracted.forEach(s => { s.included = true; });
            }

            this.editor.sections = extracted;

            const includedOnly = extracted.filter(s => s.included);
            if (includedOnly.length > 0) {
              this.editor.firstPage = includedOnly[0].startPage;
              const lastIncludedStart = includedOnly[includedOnly.length - 1].startPage;

              const firstPostText = extracted.find(s => !s.included && s.startPage > lastIncludedStart);
              if (data.suggestedLastPage && data.suggestedLastPage > lastIncludedStart) {
                this.editor.lastPage = data.suggestedLastPage;
              } else if (firstPostText) {
                this.editor.lastPage = Math.max(lastIncludedStart + 1, firstPostText.startPage - 1);
              } else if (!this.editor.lastPage || Number(this.editor.lastPage) <= lastIncludedStart) {
                const avgLen = includedOnly.length > 1
                  ? Math.max(8, Math.round((lastIncludedStart - includedOnly[0].startPage) / (includedOnly.length - 1)))
                  : 20;
                this.editor.lastPage = lastIncludedStart + avgLen;
              }
            }

            const activeCount = includedOnly.length;
            const excludedCount = extracted.length - activeCount;
            const extraMsg = excludedCount > 0 ? ` (${excludedCount} pré/pós-textuais desmarcados)` : '';
            this.editor.aiTone = 'success';
            this.editor.aiMessage = `Pronto! Identificamos ${extracted.length} entradas no sumário${extraMsg}. Confira a “Última página do texto” e ajuste o que quiser abaixo.`;
          } catch (err) {
            this.editor.aiTone = 'error';
            this.editor.aiMessage = `Não foi possível ler o sumário automaticamente (${err.message}). Verifique se a foto está legível ou adicione os capítulos manualmente.`;
          } finally {
            this.editor.isAnalyzing = false;
          }
        },

        toggleSectionIncluded(sec) {
          sec.included = !sec.included;
          const included = this.editor.sections
            .filter(s => s.included && Number(s.startPage) > 0)
            .sort((a, b) => Number(a.startPage) - Number(b.startPage));

          if (included.length > 0) {
            this.editor.firstPage = included[0].startPage;
            const lastIncludedStart = Number(included[included.length - 1].startPage);
            const nextExcluded = this.editor.sections
              .filter(s => !s.included && Number(s.startPage) > lastIncludedStart)
              .sort((a, b) => Number(a.startPage) - Number(b.startPage))[0];

            const curLast = parseInt(this.editor.lastPage, 10);
            if (nextExcluded && (!curLast || curLast < lastIncludedStart)) {
              this.editor.lastPage = Math.max(lastIncludedStart + 1, Number(nextExcluded.startPage) - 1);
            }
          }
        },

        updateSectionLabel(sec, idx) {
          sec.shortLabel = deriveShortLabel(sec.label, idx);
        },

        addEditorSectionRow() {
          const prev = this.editor.sections[this.editor.sections.length - 1];
          const nextPage = prev ? Number(prev.startPage) + 15 : (parseInt(this.editor.firstPage, 10) || 1);
          const nextIdx = this.editor.sections.length + 1;
          this.editor.sections.push({
            id: makeId('sec'),
            label: `Cap. ${nextIdx}`,
            shortLabel: String(nextIdx),
            title: '',
            startPage: nextPage,
            subchaptersCount: 0,
            included: true,
          });
        },

        sortEditorSections() {
          this.editor.sections.sort((a, b) => (Number(a.startPage) || 0) - (Number(b.startPage) || 0));
        },

        removeEditorSection(secId) {
          this.editor.sections = this.editor.sections.filter(s => s.id !== secId);
        },

        handleSaveEditor() {
          this.editor.error = '';

          const title = String(this.editor.title || '').trim();
          const author = String(this.editor.author || '').trim();
          const edition = String(this.editor.edition || '').trim();
          const firstPage = parseInt(this.editor.firstPage, 10);
          const lastPage = parseInt(this.editor.lastPage, 10);
          const startDate = this.editor.startDate || this.todayStr;
          const targetDate = this.editor.targetDate || addDays(startDate, 30);

          if (!title) {
            this.editor.error = 'Informe o título do livro.';
            this.$nextTick(() => this.$refs.edTitleRef?.focus());
            return;
          }
          if (isNaN(firstPage) || isNaN(lastPage) || firstPage < 1 || lastPage <= firstPage) {
            this.editor.error = 'Informe uma página inicial e uma última página do texto válidas (a última deve ser maior que a inicial).';
            this.$nextTick(() => this.$refs.edLastPageRef?.focus());
            return;
          }
          if (diffDays(startDate, targetDate) < 0) {
            this.editor.error = 'A meta de término deve ser igual ou posterior à data de início.';
            return;
          }

          const cleanedSections = this.editor.sections
            .filter(s => Number(s.startPage) > 0 && (String(s.label || '').trim() || String(s.title || '').trim()))
            .map((s, idx) => ({
              id: s.id || makeId('sec'),
              label: String(s.label || '').trim() || `Cap. ${idx + 1}`,
              shortLabel: deriveShortLabel(String(s.label || '').trim() || String(idx + 1), idx),
              title: String(s.title || '').trim(),
              startPage: Math.round(Number(s.startPage)),
              subchaptersCount: Number(s.subchaptersCount) || 0,
              included: s.included !== false,
            }))
            .sort((a, b) => a.startPage - b.startPage);

          if (this.editor.mode === 'edit' && this.editor.editingBookId) {
            const existing = this.books.find(b => b.id === this.editor.editingBookId);
            if (existing) {
              existing.title = title;
              existing.author = author;
              existing.edition = edition;
              existing.firstPage = firstPage;
              existing.lastPage = lastPage;
              existing.startDate = startDate;
              existing.targetDate = targetDate;
              existing.sections = cleanedSections;
              recalculateSessionBounds(existing);
              this.activeBookId = existing.id;
              this.selectedSectionIndex = null;
            }
            this.saveAppState();
            this.closeBookEditor();
            this.showToast(`Sumário e dados de “${title}” atualizados.`, 'success');
          } else {
            const newBook = normalizeBook({
              id: makeBookUuid(),
              title,
              author,
              edition,
              quote: '',
              firstPage,
              lastPage,
              startDate,
              targetDate,
              sections: cleanedSections,
              sessions: [],
            }, this.todayStr);
            this.books.unshift(newBook);
            this.activeBookId = newBook.id;
            this.selectedSectionIndex = null;
            this.saveAppState();
            this.closeBookEditor();
            this.showToast(`“${title}” adicionado à sua estante!`, 'success');
          }
        },

        /* -----------------------------------------------------
         * MODAL CONFIGURAÇÕES & BACKUP JSON
         * ----------------------------------------------------- */
        openSettings() {
          const book = this.activeBook;
          if (book) {
            this.settings.firstPage = book.firstPage;
            this.settings.lastPage = book.lastPage;
            this.settings.startDate = book.startDate;
            this.settings.targetDate = book.targetDate;
          }
          this.settings.error = '';
          this.settings.resetConfirm = false;
          this.settingsModalOpen = true;
        },

        closeSettings() {
          this.settingsModalOpen = false;
        },

        handleSettingsSave() {
          const book = this.activeBook;
          if (!book) return;

          this.settings.error = '';
          const newFirst = parseInt(this.settings.firstPage, 10);
          const newLast = parseInt(this.settings.lastPage, 10);
          const newStart = this.settings.startDate;
          const newTarget = this.settings.targetDate;

          if (isNaN(newFirst) || isNaN(newLast) || newFirst < 1 || newLast <= newFirst || newLast > 25000) {
            this.settings.error = 'Informe uma faixa de páginas válida.';
            return;
          }
          if (!newStart || !newTarget || diffDays(newStart, newTarget) < 0) {
            this.settings.error = 'A data limite deve ser igual ou posterior à data de início.';
            return;
          }

          book.firstPage = newFirst;
          book.lastPage = newLast;
          book.startDate = newStart;
          book.targetDate = newTarget;
          recalculateSessionBounds(book);
          this.saveAppState();
          this.closeSettings();
          this.showToast('Ajustes salvos e metas recalculadas.', 'success');
        },

        confirmResetSessions() {
          const book = this.activeBook;
          if (!book) return;
          book.sessions = [];
          this.selectedSectionIndex = null;
          this.saveAppState();
          this.closeSettings();
          this.showToast('Sessões de leitura deste livro zeradas.', 'neutral');
        },

        exportBackupJson() {
          try {
            const payload = {
              app: 'Caderno de Leitura Universal',
              version: 2,
              exportedAt: new Date().toISOString(),
              activeBookId: this.activeBookId,
              books: this.books,
            };
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `caderno-de-leitura-backup-${this.todayStr}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            this.showToast('Backup da biblioteca exportado (.json).', 'success');
          } catch (err) {
            this.showToast('Não foi possível exportar o arquivo.', 'error');
          }
        },

        importBackupJson(event) {
          const file = event.target.files?.[0];
          if (!file) return;

          const reader = new FileReader();
          reader.onload = () => {
            try {
              const data = JSON.parse(String(reader.result));

              if (Array.isArray(data.books) && data.books.length > 0) {
                this.books = data.books.map(b => {
                  const norm = normalizeBook(b, this.todayStr);
                  recalculateSessionBounds(norm);
                  return norm;
                });
                this.activeBookId = this.books.some(b => b.id === data.activeBookId)
                  ? data.activeBookId
                  : this.books[0].id;
              } else if (Array.isArray(data.sessions)) {
                const anna = createSampleAnnaBook(this.todayStr, this.defaultTargetStr);
                if (data.book) anna.title = String(data.book);
                if (typeof data.firstPage === 'number' && typeof data.lastPage === 'number') {
                  anna.firstPage = data.firstPage;
                  anna.lastPage = data.lastPage;
                }
                if (data.startDate) anna.startDate = data.startDate;
                if (data.targetDate) anna.targetDate = data.targetDate;
                anna.sessions = data.sessions;
                recalculateSessionBounds(anna);
                this.books.unshift(anna);
                this.activeBookId = anna.id;
              } else {
                throw new Error('Formato não reconhecido');
              }

              this.selectedSectionIndex = null;
              this.saveAppState();
              this.closeSettings();
              this.showToast('Biblioteca importada com sucesso.', 'success');
            } catch (err) {
              this.showToast('Arquivo .json inválido para o Caderno de Leitura.', 'error');
            } finally {
              event.target.value = '';
            }
          };
          reader.readAsText(file);
        },

        handleEscapeKey() {
          if (this.settingsModalOpen) {
            this.closeSettings();
            return;
          }
          if (this.bookEditorModalOpenCompat()) {
            this.closeBookEditor();
            return;
          }
          if (this.libraryModalOpen) {
            this.closeLibraryModal();
          }
        },

        bookEditorModalOpenCompat() {
          return this.editorModalOpen;
        },
      };
  });
})();

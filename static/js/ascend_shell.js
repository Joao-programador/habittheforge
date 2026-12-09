(function () {
  'use strict';

  const WOJAK_QUOTES = {
    doomer: [
      "It's over...",
      "Nothing ever happens.",
      "Acabou. It's over pro beto.",
      "Não sobrou absolutamente nada pro beto.",
      "Why are we still here? Just to suffer?",
      "Realidade brutal: o tempo tá passando e o beto continua parado.",
      "Born to dilly-dally, forced to lock in.",
      "No habits? No discipline? No aura? It's over.",
    ],
    soyjak: [
      "I MUST CONSOOM DOPAMINE!",
      "Só mais um Reels mano, eu juro que começo às 20h00 em ponto!",
      "Mentalidade de beto em ação: deixando tudo pra 'segunda-feira que vem'.",
      "Fiz um hábito só, já conta como dia produtivo né?!",
    ],
    wojak: [
      "We're so back.",
      "Lock in. Step by Step.",
      "Silêncio. O homem está deixando de ser beto.",
      "Metade do caminho. Sem choro, sem plateia, só execução.",
      "A dor da disciplina pesa gramas; a dor de continuar sendo um beto pesa toneladas.",
    ],
    bloomer: [
      "Feels good man.",
      "Nature is healing. Hora de tocar na grama.",
      "Hopepill tomada. Hoje foi um grande dia.",
      "Quase 100%. Respira fundo e aprecia a jornada, irmão.",
      "Touched grass, lifted heavy, drank water. Life is good.",
    ],
    gigachad: [
      "Yes.",
      "Average Disciplina Enjoyer.",
      "> acorda > conclui 100% dos hábitos > se recusa a elaborar > vai embora.",
      "Aura máxima atingida. Os deuses do Olimpo aprovam este dashboard.",
      "100% concluído. Você oficialmente moggou a sua versão de ontem.",
    ],
  };

  function toDateStr(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseDateStr(str) {
    const parts = String(str || '').slice(0, 10).split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return new Date();
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function addDaysStr(dateStr, delta) {
    const dt = parseDateStr(dateStr);
    dt.setDate(dt.getDate() + delta);
    return toDateStr(dt);
  }

  function formatAntiDateTitle(dateStr) {
    const dt = parseDateStr(dateStr);
    const formatted = dt.toLocaleDateString('pt-BR', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
    });
    return formatted.replace('.', '');
  }

  window.__ascendAlpineBooted = Boolean(window.Alpine && window.Alpine.version);
  window.__ascendPendingData = window.__ascendPendingData || {};
  window.__ascendLeaveCallbacks = window.__ascendLeaveCallbacks || [];
  window.__ascendLastNavWasSwap = false;

  if (!window.__ascendRegisterData) {
    window.__ascendRegisterData = function (name, factory) {
      if (window.__ascendAlpineBooted && window.Alpine && typeof window.Alpine.data === 'function') {
        window.Alpine.data(name, factory);
        return;
      }
      window.__ascendPendingData[name] = factory;
    };
  }

  if (!window.__ascendOnLeave) {
    window.__ascendOnLeave = function (fn) {
      if (typeof fn === 'function') {
        window.__ascendLeaveCallbacks.push(fn);
      }
    };
  }

  const _scriptPromises = window.__ascendScriptPromises || {};
  window.__ascendScriptPromises = _scriptPromises;
  if (!window.__ascendLoadScripts) {
    window.__ascendLoadScripts = function (urls) {
      return Promise.all((urls || []).map((url) => {
        if (_scriptPromises[url]) return _scriptPromises[url];
        _scriptPromises[url] = new Promise((resolve, reject) => {
          const existing = document.querySelector(`script[src="${url}"]`);
          if (existing && existing.dataset.loaded === '1') {
            resolve();
            return;
          }
          const script = document.createElement('script');
          script.src = url;
          script.async = false;
          script.onload = () => {
            script.dataset.loaded = '1';
            resolve();
          };
          script.onerror = () => {
            delete _scriptPromises[url];
            reject(new Error(`Falha ao carregar script: ${url}`));
          };
          document.head.appendChild(script);
        });
        return _scriptPromises[url];
      }));
    };
  }

  let _iconRaf = 0;
  window.__ascendRefreshIcons = function () {
    if (!window.lucide) return;
    if (_iconRaf) cancelAnimationFrame(_iconRaf);
    _iconRaf = requestAnimationFrame(() => {
      _iconRaf = 0;
      if (window.lucide) window.lucide.createIcons();
    });
  };

  function runLeaveCleanup() {
    const callbacks = window.__ascendLeaveCallbacks.splice(0);
    for (const fn of callbacks) {
      try {
        fn();
      } catch (err) {
        console.error('Cleanup error:', err);
      }
    }
  }

  function syncShellWithMain() {
    if (!window.Alpine || !Alpine.store) return;
    const store = Alpine.store('ascend');
    if (!store) return;

    const path = window.location.pathname || '/';
    store.currentPath = path;
    store.moreOpen = false;
    store.wojakMinimized = (path === '/reading');

    const syncEl = document.getElementById('ascend-wojak-sync');
    if (syncEl) {
      try {
        const parsed = JSON.parse(syncEl.textContent || '{}');
        if (parsed && typeof parsed === 'object' && typeof parsed.percentage === 'number') {
          store.setWojak(parsed);
        }
      } catch (e) {}
    }
  }

  if (!window.__ascendHtmxHooksBound) {
    window.__ascendHtmxHooksBound = true;

    document.addEventListener('htmx:beforeSwap', (evt) => {
      if (evt.detail && evt.detail.target && evt.detail.target.id === 'main-content') {
        window.__ascendLastNavWasSwap = true;
        runLeaveCleanup();
      }
    });

    document.addEventListener('htmx:afterSettle', (evt) => {
      const target = evt.detail && evt.detail.target;
      if (!target || target.id !== 'main-content') return;

      syncShellWithMain();
      window.__ascendRefreshIcons();

      if (window.__ascendLastNavWasSwap) {
        window.__ascendLastNavWasSwap = false;
        const mainEl = document.getElementById('main-content');
        if (mainEl) {
          window.scrollTo({ top: 0, behavior: 'instant' });
          mainEl.focus({ preventScroll: true });
        }
      }
    });

    window.addEventListener('popstate', () => {
      syncShellWithMain();
    });
  }

  document.addEventListener('alpine:init', () => {
    window.__ascendAlpineBooted = true;
    const initData = window.__ASCEND_SHELL_INIT__ || {};
    const ahInit = initData.antiHabits || {};
    const todayStr = toDateStr(new Date());
    const initialPath = window.location.pathname || '/';

    Alpine.store('ascend', {
      todayStr,
      currentPath: initialPath,
      sidebarCollapsed: false,
      moreOpen: false,
      wojakMinimized: initialPath === '/reading',
      userEmail: initData.userEmail || '',
      wojak: initData.wojak || {
        completedCount: 0,
        totalHabits: 0,
        percentage: 0,
        isPenaltyActive: false,
        stageId: 'doomer',
        stageTitle: 'Withered Doomer',
      },

      antiHabits: Array.isArray(ahInit.antiHabits) ? ahInit.antiHabits : [],
      antiLogs: Array.isArray(ahInit.logs) ? ahInit.logs : [],
      presets: Array.isArray(ahInit.presets) ? ahInit.presets : [],
      emojis: Array.isArray(ahInit.emojis) ? ahInit.emojis : ['🛡️', '📵', '🚫', '🍬', '⏰'],
      colors: Array.isArray(ahInit.colors) ? ahInit.colors : ['#10b981', '#06b6d4', '#8b5cf6', '#f59e0b', '#ef4444'],

      antiModalOpen: false,
      antiActiveDate: todayStr,
      formMode: 'closed', // 'closed' | 'create' | 'edit'
      editingId: null,
      formName: '',
      formEmoji: '🛡️',
      formColor: '#10b981',
      confirmDeleteId: null,

      toasts: [],
      quoteIndex: 0,

      shuffleQuote() {
        this.quoteIndex += 1;
      },

      toast(message, description = '', tone = 'success') {
        const id = Date.now() + Math.random();
        this.toasts.push({ id, message, description, tone });
        setTimeout(() => {
          this.toasts = this.toasts.filter(t => t.id !== id);
        }, 4200);
      },

      setWojak(wojakObj) {
        if (wojakObj && typeof wojakObj === 'object') {
          this.wojak = wojakObj;
        }
      },

      get floatingQuote() {
        const stage = this.wojak?.stageId || 'doomer';
        const list = WOJAK_QUOTES[stage] || WOJAK_QUOTES.doomer;
        return list[this.quoteIndex % list.length];
      },

      /* ---------------------------------------------------
       * ANTI-HÁBITOS: CÁLCULOS & FORMATAÇÃO
       * --------------------------------------------------- */
      get isAntiToday() {
        return this.antiActiveDate === this.todayStr;
      },

      get canGoAntiForward() {
        return addDaysStr(this.antiActiveDate, 1) <= this.todayStr;
      },

      get antiActiveDateLabel() {
        return formatAntiDateTitle(this.antiActiveDate);
      },

      get antiActiveYearLabel() {
        return this.isAntiToday ? 'Hoje' : this.antiActiveDate.slice(0, 4);
      },

      get availablePresets() {
        const existing = new Set(this.antiHabits.map(h => (h.name || '').trim().toLowerCase()));
        return this.presets.filter(p => !existing.has((p.name || '').trim().toLowerCase()));
      },

      getAntiStatus(antiHabitId, dateStr = this.antiActiveDate) {
        const target = String(dateStr || this.todayStr).slice(0, 10);
        const found = this.antiLogs.find(l => l.anti_habit_id === antiHabitId && l.date === target);
        return found ? found.status : null;
      },

      getAntiDaySummary(dateStr = this.todayStr) {
        const total = this.antiHabits.length;
        if (total === 0) {
          return { total: 0, cleanCount: 0, relapseCount: 0, neutralCount: 0, allClean: false };
        }
        let cleanCount = 0;
        let relapseCount = 0;
        for (const item of this.antiHabits) {
          const st = this.getAntiStatus(item.id, dateStr);
          if (st === 'clean') cleanCount += 1;
          else if (st === 'relapse') relapseCount += 1;
        }
        return {
          total,
          cleanCount,
          relapseCount,
          neutralCount: Math.max(0, total - cleanCount - relapseCount),
          allClean: cleanCount === total,
        };
      },

      getAntiStreak(antiHabitId, refDateStr = this.antiActiveDate) {
        const stToday = this.getAntiStatus(antiHabitId, refDateStr);
        if (stToday === 'relapse') return 0;

        let cursor = stToday === 'clean' ? refDateStr : addDaysStr(refDateStr, -1);
        let streak = 0;
        for (let guard = 0; guard < 400; guard++) {
          if (this.getAntiStatus(antiHabitId, cursor) !== 'clean') break;
          streak += 1;
          cursor = addDaysStr(cursor, -1);
        }
        return streak;
      },

      getAntiBestStreak(antiHabitId) {
        const cleanDates = Array.from(new Set(
          this.antiLogs
            .filter(l => l.anti_habit_id === antiHabitId && l.status === 'clean')
            .map(l => l.date)
        )).sort();

        if (cleanDates.length === 0) return 0;
        let best = 1;
        let cur = 1;
        for (let i = 1; i < cleanDates.length; i++) {
          const prev = parseDateStr(cleanDates[i - 1]);
          const curr = parseDateStr(cleanDates[i]);
          const diff = Math.round((curr - prev) / 86400000);
          if (diff === 1) {
            cur += 1;
            if (cur > best) best = cur;
          } else if (diff > 1) {
            cur = 1;
          }
        }
        return best;
      },

      getLast7Days(antiHabitId, endDateStr = this.antiActiveDate) {
        const cells = [];
        for (let offset = 6; offset >= 0; offset--) {
          const dStr = addDaysStr(endDateStr, -offset);
          const dt = parseDateStr(dStr);
          const shortLabel = dt.toLocaleDateString('pt-BR', { weekday: 'narrow' }).toUpperCase();
          cells.push({
            dateStr: dStr,
            dayNum: String(dt.getDate()).padStart(2, '0'),
            shortDate: dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
            shortLabel,
            status: this.getAntiStatus(antiHabitId, dStr),
            isSelected: dStr === this.antiActiveDate,
          });
        }
        return cells;
      },

      /* ---------------------------------------------------
       * ANTI-HÁBITOS: AÇÕES DO MODAL & API
       * --------------------------------------------------- */
      openAntiModal(dateStr = null) {
        this.antiActiveDate = dateStr ? String(dateStr).slice(0, 10) : this.todayStr;
        this.formMode = 'closed';
        this.editingId = null;
        this.confirmDeleteId = null;
        this.antiModalOpen = true;
        this.refreshIcons();
      },

      closeAntiModal() {
        this.antiModalOpen = false;
        this.formMode = 'closed';
        this.editingId = null;
        this.confirmDeleteId = null;
      },

      prevAntiDay() {
        this.antiActiveDate = addDaysStr(this.antiActiveDate, -1);
      },

      nextAntiDay() {
        if (!this.canGoAntiForward) return;
        this.antiActiveDate = addDaysStr(this.antiActiveDate, 1);
      },

      goAntiToday() {
        this.antiActiveDate = this.todayStr;
      },

      openCreateAntiForm() {
        this.formMode = 'create';
        this.editingId = null;
        this.formName = '';
        this.formEmoji = '🛡️';
        this.formColor = '#10b981';
      },

      openEditAntiForm(item) {
        this.formMode = 'edit';
        this.editingId = item.id;
        this.formName = item.name;
        this.formEmoji = item.emoji;
        this.formColor = item.color;
      },

      async submitAntiForm() {
        const trimmed = (this.formName || '').trim();
        if (!trimmed) return;

        if (this.formMode === 'edit' && this.editingId) {
          const res = await fetch(`/api/anti-habits/${this.editingId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: trimmed,
              emoji: this.formEmoji,
              color: this.formColor,
            }),
          });
          if (res.ok) {
            const idx = this.antiHabits.findIndex(a => a.id === this.editingId);
            if (idx !== -1) {
              this.antiHabits[idx] = {
                ...this.antiHabits[idx],
                name: trimmed,
                emoji: this.formEmoji,
                color: this.formColor,
              };
            }
            this.toast('Regra atualizada!');
          }
        } else {
          const res = await fetch('/api/anti-habits', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: trimmed,
              emoji: this.formEmoji,
              color: this.formColor,
            }),
          });
          if (res.ok) {
            const created = await res.json();
            this.antiHabits.push(created);
            this.toast('Nova blindagem adicionada!');
          }
        }

        this.formMode = 'closed';
        this.editingId = null;
        this.formName = '';
        this.refreshIcons();
      },

      async addPresetAnti(preset) {
        const res = await fetch('/api/anti-habits', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(preset),
        });
        if (res.ok) {
          const created = await res.json();
          this.antiHabits.push(created);
          this.toast(`${preset.emoji} ${preset.name} adicionado!`);
          this.refreshIcons();
        }
      },

      async toggleAntiStatus(antiHabitId, targetStatus) {
        const res = await fetch(`/api/anti-habits/${antiHabitId}/toggle`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            date: this.antiActiveDate,
            status: targetStatus,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.logs)) {
            this.antiLogs = data.logs;
          }
          if (Array.isArray(data.unlockedBadges)) {
            data.unlockedBadges.forEach(b => {
              this.toast(`Conquista desbloqueada: ${b.name}!`, b.description || '');
            });
          }
          this.refreshIcons();
        }
      },

      async deleteAnti(id) {
        if (this.confirmDeleteId !== id) {
          this.confirmDeleteId = id;
          return;
        }
        const res = await fetch(`/api/anti-habits/${id}`, { method: 'DELETE' });
        if (res.ok) {
          this.antiHabits = this.antiHabits.filter(a => a.id !== id);
          this.antiLogs = this.antiLogs.filter(l => l.anti_habit_id !== id);
          this.confirmDeleteId = null;
          if (this.editingId === id) {
            this.formMode = 'closed';
            this.editingId = null;
          }
          this.toast('Anti-hábito removido.');
          this.refreshIcons();
        }
      },

      refreshIcons() {
        if (window.__ascendRefreshIcons) {
          window.__ascendRefreshIcons();
        } else if (window.lucide) {
          window.lucide.createIcons();
        }
      },
    });

    const pending = window.__ascendPendingData || {};
    for (const [name, factory] of Object.entries(pending)) {
      Alpine.data(name, factory);
      delete pending[name];
    }
  });
})();

import {
  loadAllEnabledLevelData,
  loadGrammarData,
  loadLevelData,
  loadLevels,
} from './dataLoader.js';
import { stopShadowingSession } from './recognition.js';
import {
  getRate,
  initSpeech,
  onEngineFallback,
  onRateChange,
  stopSpeech,
  toggleRate,
} from './speech.js';
import {
  getCustomWords,
  getDueSrsEntries,
  getTheme,
  resetLevelData,
  setLastSession,
  setTheme,
} from './storage.js';
import { closeConfirmDialog } from './utils.js';
import { mountDataManagerView } from './views/dataManagerView.js';
import { mountFlashcardView } from './views/flashcardView.js';
import { mountGamesView } from './views/gamesView.js';
import { mountGrammarView } from './views/grammarView.js';
import { renderHomeView } from './views/homeView.js';
import { renderLevelHubView } from './views/levelHubView.js';
import { mountMistakeView } from './views/mistakeView.js';
import { mountQuizView } from './views/quizView.js';
import { mountSavedView } from './views/savedView.js';
import { mountSearchView } from './views/searchView.js';
import { mountSrsView } from './views/srsView.js';
import { closeWordDetailModal, openWordDetailModal } from './views/wordDetailModal.js';

const CUSTOM_LEVEL_META = {
  id: 'custom',
  name: '自訂單字本',
  badge: 'Custom',
  group: 'practical',
  icon: '📝',
  subtitle: '你匯入的多益、學測或個人筆記專屬單字清單',
  enabled: true,
};

const LEVEL_SCOPED_ROUTES = new Set(['level', 'flashcards', 'quiz', 'mistakes']);
const TOP_ROUTES = new Set(['home', 'search', 'srs', 'games', 'grammar', 'saved', 'manage']);

const state = {
  route: 'home',
  theme: getTheme(),
  levels: [],
  wordCounts: {},
  baseSearchEntries: [],
  allSearchEntries: [],
  wotdOffset: 0,
  searchInitialQuery: '',
  manageInitialTab: 'goal',
  pendingAutoStartGame: null,
  grammarData: null,
  currentLevelId: null,
  currentLevelData: null,
  selectedUnit: 'ALL',
  hubSearchQuery: '',
  bootstrapped: false,
};

let activeViewController = null;
let suppressHashChange = false;
let toastTimer = null;

const els = {
  main: document.getElementById('app-main'),
  btnHomeBrand: document.getElementById('btn-home-brand'),
  btnNavSearch: document.getElementById('btn-nav-search'),
  btnNavSrs: document.getElementById('btn-nav-srs'),
  navSrsBadge: document.getElementById('nav-srs-badge'),
  btnNavGames: document.getElementById('btn-nav-games'),
  btnNavGrammar: document.getElementById('btn-nav-grammar'),
  btnNavSaved: document.getElementById('btn-nav-saved'),
  btnBackHome: document.getElementById('btn-back-home'),
  btnFooterBackup: document.getElementById('btn-footer-backup'),
  btnSpeechRate: document.getElementById('btn-speech-rate'),
  speechRateLabel: document.getElementById('speech-rate-label'),
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  themeToggleLabel: document.getElementById('theme-toggle-label'),
  btnTabHome: document.getElementById('btn-tab-home'),
  btnTabSearch: document.getElementById('btn-tab-search'),
  btnTabSrs: document.getElementById('btn-tab-srs'),
  tabSrsBadge: document.getElementById('tab-srs-badge'),
  btnTabGames: document.getElementById('btn-tab-games'),
  btnTabGrammar: document.getElementById('btn-tab-grammar'),
  pwaUpdateBanner: document.getElementById('pwa-update-banner'),
  toastRegion: document.getElementById('toast-region'),
};

function showToast(message) {
  if (!els.toastRegion) return;
  els.toastRegion.innerHTML = '';
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  els.toastRegion.appendChild(toast);

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toastRegion.innerHTML = '';
  }, 2600);
}

function applyTheme(theme) {
  state.theme = setTheme(theme);
  document.documentElement.setAttribute('data-theme', state.theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', state.theme === 'dark' ? '#0b1220' : '#2563eb');
  }
  if (els.themeToggleLabel) {
    els.themeToggleLabel.textContent = state.theme === 'dark' ? '🌙' : '☀️';
  }
}

function cleanupActiveView() {
  closeConfirmDialog();
  closeWordDetailModal({ silent: true });
  if (activeViewController && typeof activeViewController.destroy === 'function') {
    activeViewController.destroy();
  }
  activeViewController = null;
}

function updateSpeechRateUI(rate) {
  const isSlow = rate === 0.7;
  els.speechRateLabel.textContent = isSlow ? '0.7x' : '1.0x';
  els.btnSpeechRate.classList.toggle('is-slow', isSlow);
  els.btnSpeechRate.setAttribute(
    'aria-label',
    `目前朗讀語速：${isSlow ? '慢速 0.7 倍' : '正常 1.0 倍'}，點擊切換`
  );
}

function rebuildCustomEntries() {
  const customWords = getCustomWords();
  state.wordCounts.custom = customWords.length;
  const customEntries = customWords.map((word) => ({
    levelMeta: CUSTOM_LEVEL_META,
    word,
  }));
  state.allSearchEntries = [...state.baseSearchEntries, ...customEntries];
}

function getEffectiveLevels() {
  const customCount = state.wordCounts.custom || 0;
  return customCount > 0 ? [...state.levels, CUSTOM_LEVEL_META] : state.levels;
}

/* =========================================================
   Hash 路由（支援手機實體返回鍵與重新整理保留頁面）
   ========================================================= */
function buildHashFromState() {
  if (LEVEL_SCOPED_ROUTES.has(state.route) && state.currentLevelId) {
    return `#${state.route}/${encodeURIComponent(state.currentLevelId)}`;
  }
  if (state.route === 'manage') {
    return state.manageInitialTab && state.manageInitialTab !== 'goal'
      ? `#manage/${encodeURIComponent(state.manageInitialTab)}`
      : '#manage';
  }
  if (state.route === 'search' && state.searchInitialQuery) {
    return `#search?q=${encodeURIComponent(state.searchInitialQuery)}`;
  }
  if (state.route === 'home') {
    return '#home';
  }
  return `#${state.route}`;
}

function parseLocationHash(rawHash = window.location.hash) {
  const cleaned = String(rawHash || '').replace(/^#\/?/, '').trim();
  if (!cleaned) return { route: 'home', param: null, query: '' };

  const [pathPart, queryString = ''] = cleaned.split('?');
  const [seg0, seg1] = pathPart.split('/');
  const route = decodeURIComponent(seg0 || 'home');
  const param = seg1 ? decodeURIComponent(seg1) : null;
  const params = new URLSearchParams(queryString);
  const query = params.get('q') || '';

  if (LEVEL_SCOPED_ROUTES.has(route) && param) {
    return { route, param, query };
  }
  if (TOP_ROUTES.has(route)) {
    return { route, param, query };
  }
  return { route: 'home', param: null, query: '' };
}

function syncLocationHash({ replace = false } = {}) {
  const targetHash = buildHashFromState();
  if (window.location.hash === targetHash) return;
  if (replace && window.history && typeof window.history.replaceState === 'function') {
    window.history.replaceState(null, '', targetHash);
    return;
  }
  suppressHashChange = true;
  window.location.hash = targetHash;
}

function renderError(message) {
  cleanupActiveView();
  els.main.innerHTML = `
    <section class="error-panel" role="alert">
      <h2 class="error-panel__title">題庫載入發生問題</h2>
      <p class="error-panel__msg"></p>
      <button type="button" id="btn-retry-load" class="btn btn--primary">重新載入</button>
    </section>
  `;
  const msgEl = els.main.querySelector('.error-panel__msg');
  if (msgEl) msgEl.textContent = message;
  els.main.querySelector('#btn-retry-load')?.addEventListener('click', () => bootstrap());
}

function refreshDueBadges() {
  const dueCount = state.bootstrapped ? getDueSrsEntries(state.allSearchEntries).length : 0;
  const label = dueCount > 99 ? '99+' : String(dueCount);

  if (els.tabSrsBadge) {
    els.tabSrsBadge.textContent = label;
    els.tabSrsBadge.classList.toggle('hidden', dueCount === 0);
  }
  if (els.navSrsBadge) {
    els.navSrsBadge.textContent = label;
    els.navSrsBadge.classList.toggle('hidden', dueCount === 0);
  }
}

function updateHeaderNav() {
  const isHomeRelated = state.route === 'home' || LEVEL_SCOPED_ROUTES.has(state.route) || state.route === 'manage';
  els.btnBackHome?.classList.toggle('hidden', state.route === 'home');

  els.btnNavSearch?.classList.toggle('is-nav-active', state.route === 'search');
  els.btnNavSrs?.classList.toggle('is-nav-active', state.route === 'srs');
  els.btnNavGames?.classList.toggle('is-nav-active', state.route === 'games');
  els.btnNavGrammar?.classList.toggle('is-nav-active', state.route === 'grammar');
  els.btnNavSaved?.classList.toggle('is-nav-active', state.route === 'saved');

  els.btnTabHome?.classList.toggle('is-tab-active', isHomeRelated);
  els.btnTabSearch?.classList.toggle('is-tab-active', state.route === 'search');
  els.btnTabSrs?.classList.toggle('is-tab-active', state.route === 'srs');
  els.btnTabGames?.classList.toggle('is-tab-active', state.route === 'games');
  els.btnTabGrammar?.classList.toggle('is-tab-active', state.route === 'grammar');

  refreshDueBadges();
}

function navigateTo(route, { replaceHash = false } = {}) {
  stopSpeech();
  stopShadowingSession();
  state.route = route;
  syncLocationHash({ replace: replaceHash });
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openGamesRoute(autoStartGame = null) {
  state.pendingAutoStartGame = autoStartGame;
  navigateTo('games');
}

function openManageRoute(tab = 'goal') {
  state.manageInitialTab = ['goal', 'backup', 'custom'].includes(tab) ? tab : 'goal';
  navigateTo('manage');
}

function openSearchWithQuery(query = '') {
  state.searchInitialQuery = query;
  navigateTo('search');
}

function handleOpenWordDetail(levelMeta, word, onChangedCallback) {
  openWordDetailModal({
    levelMeta,
    word,
    onSearchSynonym: (syn) => openSearchWithQuery(syn),
    onDataChanged: () => {
      refreshDueBadges();
      if (typeof onChangedCallback === 'function') {
        onChangedCallback();
      }
    },
    onCloseAfterChange: () => {
      refreshDueBadges();
      if (!onChangedCallback && (state.route === 'home' || state.route === 'level')) {
        renderCurrentView();
      }
    },
    onShowToast: showToast,
  });
}

function renderCurrentView() {
  cleanupActiveView();
  updateHeaderNav();

  if (state.route === 'home') {
    renderHomeView(els.main, {
      levels: getEffectiveLevels(),
      wordCounts: state.wordCounts,
      allEntries: state.allSearchEntries,
      wotdOffset: state.wotdOffset,
      grammarLessons: state.grammarData?.lessons || [],
      onSelectLevel: openLevel,
      onContinueSession: (session) => {
        openLevel(session.levelId, {
          initialUnit: session.unit || 'ALL',
          initialMode: session.mode || 'level',
        });
      },
      onLockedClick: (name) => {
        showToast(`「${name}」級別目前規劃中，敬請期待！`);
      },
      onOpenSearch: (query) => openSearchWithQuery(query || ''),
      onOpenSrs: () => navigateTo('srs'),
      onOpenManage: (tab) => openManageRoute(tab || 'goal'),
      onQuickPlacement: () => openGamesRoute('vocab-test'),
      onNextWotd: () => {
        state.wotdOffset += 1;
        renderCurrentView();
      },
      onOpenWordDetail: (levelMeta, word) => handleOpenWordDetail(levelMeta, word),
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'srs') {
    activeViewController = mountSrsView(els.main, {
      allEntries: state.allSearchEntries,
      onBackHome: () => navigateTo('home'),
      onOpenLevels: () => navigateTo('home'),
      onQueueChanged: refreshDueBadges,
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'manage') {
    activeViewController = mountDataManagerView(els.main, {
      initialTab: state.manageInitialTab,
      onTabChange: (tab) => {
        state.manageInitialTab = tab;
        syncLocationHash({ replace: true });
      },
      onBackHome: () => navigateTo('home'),
      onDataReloaded: () => {
        rebuildCustomEntries();
        applyTheme(getTheme());
        updateSpeechRateUI(getRate());
        refreshDueBadges();
      },
      onOpenCustomLevel: () => openLevel('custom'),
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'search') {
    activeViewController = mountSearchView(els.main, {
      allEntries: state.allSearchEntries,
      levels: getEffectiveLevels(),
      initialQuery: state.searchInitialQuery,
      onBackHome: () => navigateTo('home'),
      onOpenWordDetail: (levelMeta, word, refreshCb) =>
        handleOpenWordDetail(levelMeta, word, refreshCb),
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'games') {
    const autoStartGame = state.pendingAutoStartGame;
    state.pendingAutoStartGame = null;
    activeViewController = mountGamesView(els.main, {
      allEntries: state.allSearchEntries,
      levels: getEffectiveLevels(),
      autoStartGame,
      onBackHome: () => navigateTo('home'),
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'saved') {
    activeViewController = mountSavedView(els.main, {
      allEntries: state.allSearchEntries,
      onBackHome: () => navigateTo('home'),
      onOpenSearch: () => openSearchWithQuery(''),
      onOpenWordDetail: (levelMeta, word, refreshCb) =>
        handleOpenWordDetail(levelMeta, word, refreshCb),
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'grammar') {
    if (!state.grammarData) {
      renderError('無法讀取文法課程資料。');
      return;
    }
    activeViewController = mountGrammarView(els.main, {
      grammarData: state.grammarData,
      onBackHome: () => navigateTo('home'),
      onShowToast: showToast,
    });
    return;
  }

  const levelMeta = getEffectiveLevels().find((item) => item.id === state.currentLevelId);
  if (!levelMeta || !state.currentLevelData) {
    navigateTo('home', { replaceHash: true });
    return;
  }

  if (state.route === 'level') {
    activeViewController = renderLevelHubView(els.main, {
      levelMeta,
      levelData: state.currentLevelData,
      selectedUnit: state.selectedUnit,
      searchQuery: state.hubSearchQuery,
      onSelectUnit: (unit) => {
        state.selectedUnit = unit;
        setLastSession({
          levelId: levelMeta.id,
          levelName: levelMeta.name,
          unit,
          mode: 'level',
        });
        renderCurrentView();
      },
      onSearchChange: (val) => {
        state.hubSearchQuery = val;
      },
      onOpenMode: (mode) => {
        if (mode === 'flashcards' || mode === 'quiz' || mode === 'mistakes') {
          setLastSession({
            levelId: levelMeta.id,
            levelName: levelMeta.name,
            unit: state.selectedUnit,
            mode,
          });
          navigateTo(mode);
        }
      },
      onOpenUnitMode: (unit, mode) => {
        state.selectedUnit = unit;
        if (mode === 'flashcards' || mode === 'quiz') {
          setLastSession({
            levelId: levelMeta.id,
            levelName: levelMeta.name,
            unit,
            mode,
          });
          navigateTo(mode);
        }
      },
      onOpenWordDetail: (lvlMeta, word, refreshCb) =>
        handleOpenWordDetail(lvlMeta, word, refreshCb),
      onResetLevel: () => {
        resetLevelData(levelMeta.id);
        refreshDueBadges();
        showToast(`已重設「${levelMeta.name}」級別的學習進度與錯題紀錄。`);
        renderCurrentView();
      },
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'flashcards') {
    activeViewController = mountFlashcardView(els.main, {
      levelMeta,
      levelData: state.currentLevelData,
      initialUnit: state.selectedUnit,
      onBackToHub: () => navigateTo('level'),
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'quiz') {
    activeViewController = mountQuizView(els.main, {
      levelMeta,
      levelData: state.currentLevelData,
      initialUnit: state.selectedUnit,
      onBackToHub: () => navigateTo('level'),
      onGoMistakes: () => navigateTo('mistakes'),
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'mistakes') {
    activeViewController = mountMistakeView(els.main, {
      levelMeta,
      levelData: state.currentLevelData,
      onBackToHub: () => navigateTo('level'),
      onGoQuiz: () => navigateTo('quiz'),
      onGoFlashcards: () => navigateTo('flashcards'),
      onShowToast: showToast,
    });
  }
}

async function openLevel(
  levelId,
  { initialUnit = 'ALL', initialMode = 'level', fromHash = false } = {}
) {
  if (levelId === 'custom') {
    const customWords = getCustomWords();
    if (customWords.length === 0) {
      showToast('目前尚未匯入自訂單字，已為你開啟自訂單字本分頁。');
      openManageRoute('custom');
      return;
    }
    stopSpeech();
    stopShadowingSession();
    cleanupActiveView();
    const units = [...new Set(customWords.map((w) => w.unit))];
    state.currentLevelId = 'custom';
    state.currentLevelData = {
      level: 'custom',
      title: '自訂單字本',
      description: '你匯入的多益、學測或個人專屬字彙，完整支援單字卡、選擇填空、錯題本與智慧複習。',
      words: customWords,
      units,
    };
    state.selectedUnit = units.includes(initialUnit) ? initialUnit : 'ALL';
    state.hubSearchQuery = '';
    const targetMode = ['flashcards', 'quiz', 'mistakes'].includes(initialMode)
      ? initialMode
      : 'level';
    setLastSession({
      levelId: 'custom',
      levelName: CUSTOM_LEVEL_META.name,
      unit: state.selectedUnit,
      mode: targetMode,
    });
    state.route = targetMode;
    if (!fromHash) syncLocationHash();
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  const levelMeta = state.levels.find((item) => item.id === levelId);
  if (!levelMeta || !levelMeta.enabled) {
    showToast('此級別目前尚未開放，敬請期待！');
    if (fromHash) navigateTo('home', { replaceHash: true });
    return;
  }

  stopSpeech();
  stopShadowingSession();
  cleanupActiveView();
  els.main.innerHTML = `
    <div class="loading-state" role="status">
      <div class="spinner" aria-hidden="true"></div>
      <p>正在載入「${levelMeta.name}」題庫...</p>
    </div>
  `;

  try {
    const levelData = await loadLevelData(levelMeta);
    state.currentLevelId = levelId;
    state.currentLevelData = levelData;
    state.wordCounts[levelId] = levelData.words.length;
    state.selectedUnit = levelData.units.includes(initialUnit) ? initialUnit : 'ALL';
    state.hubSearchQuery = '';
    const targetMode = ['flashcards', 'quiz', 'mistakes'].includes(initialMode)
      ? initialMode
      : 'level';
    setLastSession({
      levelId,
      levelName: levelMeta.name,
      unit: state.selectedUnit,
      mode: targetMode,
    });
    state.route = targetMode;
    if (!fromHash) syncLocationHash();
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    renderError(err.message);
  }
}

async function applyRouteFromHash() {
  const parsed = parseLocationHash(window.location.hash);
  stopSpeech();
  stopShadowingSession();

  if (LEVEL_SCOPED_ROUTES.has(parsed.route) && parsed.param) {
    if (state.currentLevelId === parsed.param && state.currentLevelData) {
      state.route = parsed.route;
      renderCurrentView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    await openLevel(parsed.param, {
      initialMode: parsed.route,
      fromHash: true,
    });
    return;
  }

  if (parsed.route === 'manage') {
    state.manageInitialTab = ['goal', 'backup', 'custom'].includes(parsed.param)
      ? parsed.param
      : 'goal';
  }
  if (parsed.route === 'search') {
    state.searchInitialQuery = parsed.query || '';
  }

  state.route = parsed.route;
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function goHome() {
  navigateTo('home');
}

function bindGlobalControls() {
  els.btnHomeBrand?.addEventListener('click', goHome);
  els.btnBackHome?.addEventListener('click', goHome);
  els.btnNavSearch?.addEventListener('click', () => openSearchWithQuery(''));
  els.btnNavSrs?.addEventListener('click', () => navigateTo('srs'));
  els.btnNavGames?.addEventListener('click', () => openGamesRoute(null));
  els.btnNavGrammar?.addEventListener('click', () => navigateTo('grammar'));
  els.btnNavSaved?.addEventListener('click', () => navigateTo('saved'));
  els.btnFooterBackup?.addEventListener('click', () => openManageRoute('backup'));

  // 行動版底部五格 Tab 導覽
  els.btnTabHome?.addEventListener('click', goHome);
  els.btnTabSearch?.addEventListener('click', () => openSearchWithQuery(''));
  els.btnTabSrs?.addEventListener('click', () => navigateTo('srs'));
  els.btnTabGames?.addEventListener('click', () => openGamesRoute(null));
  els.btnTabGrammar?.addEventListener('click', () => navigateTo('grammar'));

  els.btnThemeToggle?.addEventListener('click', () => {
    const nextTheme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);
    showToast(nextTheme === 'dark' ? '已切換為深色模式 🌙' : '已切換為淺色模式 ☀️');
  });

  els.btnSpeechRate?.addEventListener('click', () => {
    const nextRate = toggleRate();
    showToast(`已切換為${nextRate === 0.7 ? '慢速（0.7x）' : '正常（1.0x）'}朗讀`);
    if (activeViewController && typeof activeViewController.refreshRateUI === 'function') {
      activeViewController.refreshRateUI();
    }
  });

  window.addEventListener('hashchange', () => {
    if (suppressHashChange) {
      suppressHashChange = false;
      return;
    }
    if (!state.bootstrapped) return;
    applyRouteFromHash();
  });

  onRateChange(updateSpeechRateUI);
  onEngineFallback((msg) => showToast(msg));
}

/* =========================================================
   PWA Service Worker 註冊與前台一鍵更新提示
   ========================================================= */
function showPwaUpdatePrompt(waitingWorker) {
  if (!els.pwaUpdateBanner || !waitingWorker) return;
  els.pwaUpdateBanner.classList.remove('hidden');
  els.pwaUpdateBanner.innerHTML = `
    <span>✨ 發現新版本內容，更新後即可套用最新功能</span>
    <div class="pwa-update-banner__actions">
      <button type="button" id="btn-pwa-apply-update" class="pill-btn pill-btn--rate mistake-remove-btn">立即更新</button>
      <button type="button" id="btn-pwa-dismiss-update" class="pill-btn pill-btn--ghost mistake-remove-btn" aria-label="稍後更新">✕</button>
    </div>
  `;

  els.pwaUpdateBanner.querySelector('#btn-pwa-apply-update')?.addEventListener('click', () => {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  });
  els.pwaUpdateBanner.querySelector('#btn-pwa-dismiss-update')?.addEventListener('click', () => {
    els.pwaUpdateBanner.classList.add('hidden');
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const isSecureContext =
    window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';
  if (!isSecureContext) return;

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          showPwaUpdatePrompt(reg.waiting);
        }
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              showPwaUpdatePrompt(newWorker);
            }
          });
        });
      })
      .catch(() => {
        // 離線快取註冊失敗不影響正常使用
      });
  });
}

async function bootstrap() {
  applyTheme(state.theme);
  initSpeech();
  updateSpeechRateUI(getRate());

  try {
    const [levels, grammarData] = await Promise.all([
      loadLevels(),
      loadGrammarData(),
    ]);
    state.levels = levels;
    state.grammarData = grammarData;

    const allLoaded = await loadAllEnabledLevelData(levels);
    const searchEntries = [];
    for (const { levelMeta, data } of allLoaded) {
      state.wordCounts[levelMeta.id] = data.words.length;
      for (const word of data.words) {
        searchEntries.push({ levelMeta, word });
      }
    }
    state.baseSearchEntries = searchEntries;
    rebuildCustomEntries();
    state.bootstrapped = true;

    await applyRouteFromHash();
    syncLocationHash({ replace: true });
  } catch (err) {
    renderError(err.message);
  }
}

bindGlobalControls();
registerServiceWorker();
bootstrap();

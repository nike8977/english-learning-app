import {
  loadAllEnabledLevelData,
  loadGrammarData,
  loadLevelData,
  loadLevels,
} from './dataLoader.js';
import { getRate, initSpeech, onRateChange, stopSpeech, toggleRate } from './speech.js';
import { getTheme, resetLevelData, setTheme } from './storage.js';
import { mountFlashcardView } from './views/flashcardView.js';
import { mountGamesView } from './views/gamesView.js';
import { mountGrammarView } from './views/grammarView.js';
import { renderHomeView } from './views/homeView.js';
import { renderLevelHubView } from './views/levelHubView.js';
import { mountMistakeView } from './views/mistakeView.js';
import { mountQuizView } from './views/quizView.js';
import { mountSavedView } from './views/savedView.js';
import { mountSearchView } from './views/searchView.js';
import { closeWordDetailModal, openWordDetailModal } from './views/wordDetailModal.js';

const state = {
  route: 'home', // 'home' | 'level' | 'flashcards' | 'quiz' | 'mistakes' | 'search' | 'grammar' | 'games' | 'saved'
  theme: getTheme(),
  levels: [],
  wordCounts: {},
  allSearchEntries: [],
  wotdOffset: 0,
  searchInitialQuery: '',
  grammarData: null,
  currentLevelId: null,
  currentLevelData: null,
  selectedUnit: 'ALL',
  hubSearchQuery: '',
};

let activeViewController = null;

const els = {
  main: document.getElementById('app-main'),
  btnHomeBrand: document.getElementById('btn-home-brand'),
  btnNavSearch: document.getElementById('btn-nav-search'),
  btnNavGames: document.getElementById('btn-nav-games'),
  btnNavGrammar: document.getElementById('btn-nav-grammar'),
  btnNavSaved: document.getElementById('btn-nav-saved'),
  btnBackHome: document.getElementById('btn-back-home'),
  btnSpeechRate: document.getElementById('btn-speech-rate'),
  speechRateLabel: document.getElementById('speech-rate-label'),
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  themeToggleLabel: document.getElementById('theme-toggle-label'),
  toastRegion: document.getElementById('toast-region'),
};

let toastTimer = null;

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
    els.themeToggleLabel.textContent = state.theme === 'dark' ? '🌙 深色' : '☀️ 淺色';
  }
}

function cleanupActiveView() {
  closeWordDetailModal({ silent: true });
  if (activeViewController && typeof activeViewController.destroy === 'function') {
    activeViewController.destroy();
  }
  activeViewController = null;
}

function updateSpeechRateUI(rate) {
  const isSlow = rate === 0.7;
  els.speechRateLabel.textContent = isSlow ? '慢速 0.7x' : '正常 1.0x';
  els.btnSpeechRate.classList.toggle('is-slow', isSlow);
  els.btnSpeechRate.setAttribute(
    'aria-label',
    `目前朗讀語速：${isSlow ? '慢速 0.7 倍' : '正常 1.0 倍'}，點擊切換`
  );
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
  const retryBtn = els.main.querySelector('#btn-retry-load');
  if (retryBtn) {
    retryBtn.addEventListener('click', () => bootstrap());
  }
}

function updateHeaderNav() {
  const showBack = state.route !== 'home';
  els.btnBackHome.classList.toggle('hidden', !showBack);
  els.btnNavSearch?.classList.toggle('is-nav-active', state.route === 'search');
  els.btnNavGames?.classList.toggle('is-nav-active', state.route === 'games');
  els.btnNavGrammar?.classList.toggle('is-nav-active', state.route === 'grammar');
  els.btnNavSaved?.classList.toggle('is-nav-active', state.route === 'saved');
}

function navigateTo(route) {
  stopSpeech();
  state.route = route;
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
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
      if (typeof onChangedCallback === 'function') {
        onChangedCallback();
      }
    },
    onCloseAfterChange: () => {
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
      levels: state.levels,
      wordCounts: state.wordCounts,
      allEntries: state.allSearchEntries,
      wotdOffset: state.wotdOffset,
      grammarLessons: state.grammarData?.lessons || [],
      onSelectLevel: openLevel,
      onLockedClick: (name) => {
        showToast(`「${name}」級別目前規劃中，敬請期待！`);
      },
      onOpenSearch: (query) => openSearchWithQuery(query || ''),
      onOpenGames: () => navigateTo('games'),
      onOpenGrammar: () => navigateTo('grammar'),
      onOpenSaved: () => navigateTo('saved'),
      onNextWotd: () => {
        state.wotdOffset += 1;
        renderCurrentView();
      },
      onOpenWordDetail: (levelMeta, word) => handleOpenWordDetail(levelMeta, word),
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'search') {
    activeViewController = mountSearchView(els.main, {
      allEntries: state.allSearchEntries,
      levels: state.levels,
      initialQuery: state.searchInitialQuery,
      onBackHome: () => navigateTo('home'),
      onOpenWordDetail: (levelMeta, word, refreshCb) =>
        handleOpenWordDetail(levelMeta, word, refreshCb),
      onShowToast: showToast,
    });
    return;
  }

  if (state.route === 'games') {
    activeViewController = mountGamesView(els.main, {
      allEntries: state.allSearchEntries,
      levels: state.levels,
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

  const levelMeta = state.levels.find((item) => item.id === state.currentLevelId);
  if (!levelMeta || !state.currentLevelData) {
    state.route = 'home';
    renderCurrentView();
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
        renderCurrentView();
      },
      onSearchChange: (val) => {
        state.hubSearchQuery = val;
      },
      onOpenMode: (mode) => {
        if (mode === 'flashcards' || mode === 'quiz' || mode === 'mistakes') {
          navigateTo(mode);
        }
      },
      onOpenUnitMode: (unit, mode) => {
        state.selectedUnit = unit;
        if (mode === 'flashcards' || mode === 'quiz') {
          navigateTo(mode);
        }
      },
      onOpenWordDetail: (lvlMeta, word, refreshCb) =>
        handleOpenWordDetail(lvlMeta, word, refreshCb),
      onResetLevel: () => {
        resetLevelData(levelMeta.id);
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

async function openLevel(levelId) {
  const levelMeta = state.levels.find((item) => item.id === levelId);
  if (!levelMeta || !levelMeta.enabled) {
    showToast('此級別目前尚未開放，敬請期待！');
    return;
  }

  stopSpeech();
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
    state.selectedUnit = 'ALL';
    state.hubSearchQuery = '';
    state.route = 'level';
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    renderError(err.message);
  }
}

function goHome() {
  navigateTo('home');
}

function bindGlobalControls() {
  els.btnHomeBrand.addEventListener('click', goHome);
  els.btnBackHome.addEventListener('click', goHome);
  els.btnNavSearch?.addEventListener('click', () => openSearchWithQuery(''));
  els.btnNavGames?.addEventListener('click', () => navigateTo('games'));
  els.btnNavGrammar?.addEventListener('click', () => navigateTo('grammar'));
  els.btnNavSaved?.addEventListener('click', () => navigateTo('saved'));

  els.btnThemeToggle?.addEventListener('click', () => {
    const nextTheme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);
    showToast(nextTheme === 'dark' ? '已切換為深色模式 🌙' : '已切換為淺色模式 ☀️');
  });

  els.btnSpeechRate.addEventListener('click', () => {
    const nextRate = toggleRate();
    showToast(`已切換為${nextRate === 0.7 ? '慢速（0.7x）' : '正常（1.0x）'}朗讀`);
    if (activeViewController && typeof activeViewController.refreshRateUI === 'function') {
      activeViewController.refreshRateUI();
    }
  });

  onRateChange(updateSpeechRateUI);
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
    state.allSearchEntries = searchEntries;

    renderCurrentView();
  } catch (err) {
    renderError(err.message);
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const isSecureContext =
    window.location.protocol === 'https:' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1';
  if (!isSecureContext) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // 離線快取註冊失敗不影響正常使用
    });
  });
}

bindGlobalControls();
registerServiceWorker();
bootstrap();

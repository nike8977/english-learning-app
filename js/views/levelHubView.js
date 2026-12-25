import { getLevelProgress, getLevelSummary } from '../storage.js';
import {
  getEffectiveEngine,
  getRate,
  speakText,
  toggleEngine,
} from '../speech.js';
import {
  escapeHtml,
  getCefrBadgeHtml,
  getStatusBadgeHtml,
  openConfirmDialog,
} from '../utils.js';

const PAGE_SIZE = 24;

export function renderLevelHubView(
  container,
  {
    levelMeta,
    levelData,
    selectedUnit,
    searchQuery = '',
    onSelectUnit,
    onSearchChange,
    onOpenMode,
    onOpenUnitMode,
    onOpenWordDetail,
    onResetLevel,
    onShowToast,
  }
) {
  const words = levelData.words;
  const units = levelData.units;
  const validWordIds = new Set(words.map((w) => w.id));
  const activeUnit = selectedUnit && units.includes(selectedUnit) ? selectedUnit : 'ALL';
  let currentQuery = searchQuery;
  let visibleLimit = PAGE_SIZE;

  const progress = getLevelProgress(levelMeta.id);
  const summary = getLevelSummary(levelMeta.id, words.length, validWordIds);
  const currentRate = getRate();
  const effectiveEngine = getEffectiveEngine();
  const engineLabel =
    effectiveEngine === 'online' ? '線上發音（手機推薦）' : '系統內建語音（離線可用）';

  const unitWords =
    activeUnit === 'ALL' ? words : words.filter((item) => item.unit === activeUnit);

  function filterWordList(rawQuery) {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return unitWords;
    return unitWords.filter(
      (item) =>
        item.word.toLowerCase().includes(q) ||
        item.meaning.toLowerCase().includes(q) ||
        String(item.definitionEn || '').toLowerCase().includes(q) ||
        String(item.etymology || '').toLowerCase().includes(q) ||
        item.pos.toLowerCase().includes(q) ||
        item.example.toLowerCase().includes(q) ||
        item.exampleZh.toLowerCase().includes(q)
    );
  }

  // 主題單元視覺化總覽卡片（含各單元熟練度進度條與一鍵字卡／測驗）
  const unitCardsHtml = units
    .map((unit) => {
      const list = words.filter((w) => w.unit === unit);
      const masteredInUnit = list.filter((w) => progress[w.id] === 'mastered').length;
      const pct = list.length > 0 ? Math.round((masteredInUnit / list.length) * 100) : 0;
      const isSelected = activeUnit === unit;
      const sampleWords = list
        .slice(0, 4)
        .map((w) => w.word)
        .join(' · ');

      return `
        <div class="unit-card ${isSelected ? 'is-selected' : ''}" data-unit-card="${escapeHtml(unit)}">
          <button type="button" class="unit-card__select" data-unit="${escapeHtml(unit)}">
            <div class="unit-card__head">
              <strong class="unit-card__title">${escapeHtml(unit)}</strong>
              <span class="status-badge ${pct === 100 ? 'status-badge--open' : 'status-badge--neutral'}" data-unit-badge>${masteredInUnit}/${list.length}</span>
            </div>
            <p class="unit-card__samples">${escapeHtml(sampleWords)} ...</p>
            <div class="progress-track" style="height:6px; margin-top:0.45rem;">
              <div class="progress-fill" data-unit-fill style="width:${pct}%;"></div>
            </div>
          </button>
          <div class="unit-card__actions">
            <button type="button" class="unit-mini-btn" data-unit-launch="flashcards" data-launch-unit="${escapeHtml(unit)}">🃏 字卡</button>
            <button type="button" class="unit-mini-btn" data-unit-launch="quiz" data-launch-unit="${escapeHtml(unit)}">✏️ 測驗</button>
          </div>
        </div>
      `;
    })
    .join('');

  function buildWordCardsHtml(list, queryText) {
    const freshProgress = getLevelProgress(levelMeta.id);
    if (list.length === 0) {
      return `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-state__icon" aria-hidden="true">🔎</div>
          <h3 class="empty-state__title">本範圍找不到符合「${escapeHtml(queryText)}」的單字</h3>
          <p class="empty-state__desc">可以清除關鍵字，或點選頂部「🔍 詞典」跨全部九大層級尋找。</p>
        </div>
      `;
    }

    return list
      .map(
        (item) => `
          <article class="word-card">
            <div class="word-card__header">
              <div>
                <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap; margin-bottom:0.35rem;">
                  ${getCefrBadgeHtml(item.cefr)}
                  <span class="word-card__unit" style="margin-bottom:0;">${escapeHtml(item.unit)}</span>
                  ${getStatusBadgeHtml(freshProgress[item.id])}
                </div>
                <div class="word-card__word-row">
                  <button type="button" class="word-link-btn" data-detail-id="${escapeHtml(item.id)}">${escapeHtml(item.word)}</button>
                  ${item.syllables ? `<span class="dict-syllables" style="font-size:0.78rem;">${escapeHtml(item.syllables)}</span>` : ''}
                  <span class="word-card__phonetic">${escapeHtml(item.phonetic)}</span>
                </div>
              </div>
              <div class="accent-btn-group">
                <button
                  type="button"
                  class="accent-mini-btn accent-btn--uk"
                  data-speak="${escapeHtml(item.word)}"
                  data-accent="UK"
                  aria-label="英式朗讀 ${escapeHtml(item.word)}"
                >
                  UK 🔊
                </button>
                <button
                  type="button"
                  class="accent-mini-btn accent-btn--us"
                  data-speak="${escapeHtml(item.word)}"
                  data-accent="US"
                  aria-label="美式朗讀 ${escapeHtml(item.word)}"
                >
                  US 🔊
                </button>
              </div>
            </div>

            <div class="word-card__meaning-row">
              <span class="pos-tag">${escapeHtml(item.pos)}</span>
              <strong>${escapeHtml(item.meaning)}</strong>
            </div>

            ${
              item.definitionEn
                ? `<p class="wotd-card__def-en" style="font-size:0.86rem;">${escapeHtml(item.definitionEn)}</p>`
                : ''
            }

            <div class="word-card__example-box">
              <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 0.5rem;">
                <div>
                  <p class="word-card__example-en">${escapeHtml(item.example)}</p>
                  <p class="word-card__example-zh">${escapeHtml(item.exampleZh)}</p>
                </div>
                <button
                  type="button"
                  class="accent-mini-btn accent-btn--us"
                  data-speak="${escapeHtml(item.example)}"
                  data-accent="US"
                  aria-label="朗讀例句"
                >
                  🔈
                </button>
              </div>
            </div>

            <div class="search-item-footer">
              <button type="button" class="pill-btn pill-btn--rate mistake-remove-btn" data-detail-id="${escapeHtml(item.id)}">
                📖 詞典／同反義詞／字源
              </button>
            </div>
          </article>
        `
      )
      .join('');
  }

  container.innerHTML = `
    <section class="hero-banner">
      <span class="hero-banner__eyebrow">${escapeHtml(levelMeta.badge || 'Level')}｜${units.length} 個主題單元・共 ${words.length} 字</span>
      <h1 class="hero-banner__title">${escapeHtml(levelMeta.icon || '🎒')} ${escapeHtml(levelData.title || levelMeta.name)}</h1>
      <p class="hero-banner__desc">${escapeHtml(levelData.description || levelMeta.subtitle)}</p>
    </section>

    <section class="stats-grid" aria-label="學習進度統計">
      <div class="stat-box">
        <div class="stat-box__label">題庫總字數</div>
        <div class="stat-box__value stat-box__value--primary">${summary.total}</div>
      </div>
      <div class="stat-box">
        <div class="stat-box__label">已熟記</div>
        <div id="hub-stat-mastered" class="stat-box__value stat-box__value--success">${summary.mastered}</div>
      </div>
      <div class="stat-box">
        <div class="stat-box__label">需加強</div>
        <div id="hub-stat-review" class="stat-box__value">${summary.review}</div>
      </div>
      <div class="stat-box">
        <div class="stat-box__label">待複習錯題</div>
        <div id="hub-stat-mistakes" class="stat-box__value stat-box__value--danger">${summary.mistakes}</div>
      </div>
    </section>

    <section class="speech-bar" aria-label="語音朗讀與引擎設定">
      <div class="speech-bar__info">
        <strong>雙口音發音（UK／US）</strong>：目前為 <strong id="hub-engine-label">${engineLabel}</strong>・語速 <strong data-rate-text>${currentRate === 0.7 ? '慢速 0.7x' : '正常 1.0x'}</strong>。手機若無聲可切換引擎，iPhone 請關閉左側靜音鍵。
      </div>
      <div class="speech-bar__actions">
        <button type="button" id="btn-switch-engine" class="pill-btn pill-btn--ghost">
          🔄 切換為${effectiveEngine === 'online' ? '系統語音' : '線上發音'}
        </button>
        <button type="button" id="btn-test-speech-uk" class="accent-btn accent-btn--uk">UK 🔊 試聽</button>
        <button type="button" id="btn-test-speech-us" class="accent-btn accent-btn--us">US 🔊 試聽</button>
      </div>
    </section>

    <section aria-labelledby="modes-heading">
      <div class="section-header">
        <h2 id="modes-heading" class="section-title">選擇學習模式</h2>
        <span class="section-hint">三大核心學習模式皆已開放，進度依級別獨立保存</span>
      </div>

      <div class="mode-grid">
        <button type="button" class="mode-card mode-card--active" data-mode="flashcards">
          <div>
            <div class="mode-card__head">
              <span class="mode-card__icon" aria-hidden="true">🃏</span>
              <span class="status-badge status-badge--open">已開放</span>
            </div>
            <h3 class="mode-card__title">單字卡</h3>
            <p class="mode-card__desc">3D 翻面、UK／US 雙發音與中英定義，可標記「已熟記」或「需加強」。</p>
          </div>
          <div class="mode-card__cta">
            <span>開始翻卡學習</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>

        <button type="button" class="mode-card mode-card--active" data-mode="quiz">
          <div>
            <div class="mode-card__head">
              <span class="mode-card__icon" aria-hidden="true">✏️</span>
              <span class="status-badge status-badge--open">已開放</span>
            </div>
            <h3 class="mode-card__title">選擇與填空練習</h3>
            <p class="mode-card__desc">4 選 1（看英選中／聽音選中）與例句挖空拼字練習，含首字母提示。</p>
          </div>
          <div class="mode-card__cta">
            <span>開始測驗練習</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>

        <button type="button" class="mode-card mode-card--active" data-mode="mistakes">
          <div>
            <div class="mode-card__head">
              <span class="mode-card__icon" aria-hidden="true">🔁</span>
              <span id="hub-mistake-badge" class="status-badge ${summary.mistakes > 0 ? 'status-badge--danger' : 'status-badge--open'}">${summary.mistakes > 0 ? `待複習 ${summary.mistakes} 題` : '目前無錯題'}</span>
            </div>
            <h3 class="mode-card__title">錯題複習</h3>
            <p class="mode-card__desc">集中複習練習中答錯的單字，答對後即可自動移出錯題本。</p>
          </div>
          <div class="mode-card__cta">
            <span>進入錯題本</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>
      </div>
    </section>

    <section aria-labelledby="units-heading" style="margin-bottom: 1.75rem;">
      <div class="section-header">
        <h2 id="units-heading" class="section-title">📚 主題單元總覽（${units.length} 大單元）</h2>
        <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
          <span class="section-hint">點單元卡片篩選單字，或直接練字卡／測驗</span>
          ${
            activeUnit !== 'ALL'
              ? `<button type="button" id="btn-show-all-units" class="pill-btn pill-btn--rate mistake-remove-btn">顯示全部 ${words.length} 字</button>`
              : ''
          }
        </div>
      </div>

      <div class="unit-overview-grid">
        ${unitCardsHtml}
      </div>
    </section>

    <section aria-labelledby="words-heading">
      <div class="section-header">
        <h2 id="words-heading" class="section-title"></h2>
        <span class="section-hint">點擊單字可查看完整釋義、音節拆解、字源與口說跟讀</span>
      </div>

      <div class="search-box">
        <label for="hub-word-search" class="sr-only">搜尋本級別單字</label>
        <input
          id="hub-word-search"
          type="search"
          class="search-input"
          placeholder="搜尋本範圍英文單字、中文意思、字源或例句..."
          value="${escapeHtml(searchQuery)}"
          autocomplete="off"
        />
        <button
          type="button"
          id="btn-hub-search-clear"
          class="search-clear-btn ${searchQuery ? '' : 'hidden'}"
          aria-label="清除搜尋文字"
        >
          ✕
        </button>
      </div>

      <div id="hub-word-grid" class="word-preview-grid"></div>
      <div id="hub-pagination-wrap" class="hub-pagination-wrap"></div>
    </section>

    <div class="hub-footer-actions">
      <span class="section-hint">所有熟練度與錯題紀錄皆保存於本機瀏覽器。</span>
      <button type="button" id="btn-reset-level" class="btn btn--danger-outline">
        🗑️ 重設${escapeHtml(levelMeta.name)}學習進度
      </button>
    </div>
  `;

  const wordById = new Map(words.map((w) => [w.id, w]));

  function refreshHubProgressUI() {
    const freshProgress = getLevelProgress(levelMeta.id);
    const freshSummary = getLevelSummary(levelMeta.id, words.length, validWordIds);

    const masteredEl = container.querySelector('#hub-stat-mastered');
    const reviewEl = container.querySelector('#hub-stat-review');
    const mistakesEl = container.querySelector('#hub-stat-mistakes');
    if (masteredEl) masteredEl.textContent = String(freshSummary.mastered);
    if (reviewEl) reviewEl.textContent = String(freshSummary.review);
    if (mistakesEl) mistakesEl.textContent = String(freshSummary.mistakes);

    const mistakeBadgeEl = container.querySelector('#hub-mistake-badge');
    if (mistakeBadgeEl) {
      mistakeBadgeEl.className = `status-badge ${freshSummary.mistakes > 0 ? 'status-badge--danger' : 'status-badge--open'}`;
      mistakeBadgeEl.textContent =
        freshSummary.mistakes > 0 ? `待複習 ${freshSummary.mistakes} 題` : '目前無錯題';
    }

    container.querySelectorAll('[data-unit-card]').forEach((cardEl) => {
      const unitName = cardEl.getAttribute('data-unit-card');
      const list = words.filter((w) => w.unit === unitName);
      const masteredInUnit = list.filter((w) => freshProgress[w.id] === 'mastered').length;
      const pct = list.length > 0 ? Math.round((masteredInUnit / list.length) * 100) : 0;

      const badgeEl = cardEl.querySelector('[data-unit-badge]');
      if (badgeEl) {
        badgeEl.className = `status-badge ${pct === 100 ? 'status-badge--open' : 'status-badge--neutral'}`;
        badgeEl.textContent = `${masteredInUnit}/${list.length}`;
      }
      const fillEl = cardEl.querySelector('[data-unit-fill]');
      if (fillEl) {
        fillEl.style.width = `${pct}%`;
      }
    });

    renderWordListArea();
  }

  function bindCardInteractions(rootEl) {
    rootEl.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        const result = speakText(btn.getAttribute('data-speak'), {
          accent: btn.getAttribute('data-accent') || 'US',
        });
        if (!result.ok && result.reason === 'unsupported') {
          onShowToast('此瀏覽器不支援語音朗讀功能。');
        }
      });
    });

    rootEl.querySelectorAll('[data-detail-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = wordById.get(btn.getAttribute('data-detail-id'));
        if (w) {
          onOpenWordDetail?.(levelMeta, w, refreshHubProgressUI);
        }
      });
    });
  }

  function renderWordListArea() {
    const filtered = filterWordList(currentQuery);
    const shouldPaginate = activeUnit === 'ALL' && !currentQuery.trim();
    const shown = shouldPaginate ? filtered.slice(0, visibleLimit) : filtered;

    const headingEl = container.querySelector('#words-heading');
    if (headingEl) {
      const scopeLabel = activeUnit === 'ALL' ? `${levelMeta.name}全部單字` : activeUnit;
      headingEl.textContent = `${scopeLabel}（${filtered.length} 字）`;
    }

    const clearBtn = container.querySelector('#btn-hub-search-clear');
    if (clearBtn) {
      clearBtn.classList.toggle('hidden', !currentQuery);
    }

    const gridEl = container.querySelector('#hub-word-grid');
    if (gridEl) {
      gridEl.innerHTML = buildWordCardsHtml(shown, currentQuery);
      bindCardInteractions(gridEl);
    }

    const pageWrap = container.querySelector('#hub-pagination-wrap');
    if (pageWrap) {
      if (shouldPaginate && shown.length < filtered.length) {
        pageWrap.innerHTML = `
          <button type="button" id="btn-load-more-words" class="btn btn--soft">
            展開更多單字（目前已顯示 ${shown.length} / ${filtered.length} 字）
          </button>
          <button type="button" id="btn-show-all-words" class="pill-btn pill-btn--ghost">
            一次顯示全部
          </button>
        `;
        pageWrap.querySelector('#btn-load-more-words')?.addEventListener('click', () => {
          visibleLimit += PAGE_SIZE;
          renderWordListArea();
        });
        pageWrap.querySelector('#btn-show-all-words')?.addEventListener('click', () => {
          visibleLimit = filtered.length;
          renderWordListArea();
        });
      } else {
        pageWrap.innerHTML = '';
      }
    }
  }

  renderWordListArea();

  container.querySelector('#btn-switch-engine')?.addEventListener('click', (e) => {
    const next = toggleEngine();
    const isOnline = next === 'online';
    const labelEl = container.querySelector('#hub-engine-label');
    if (labelEl) {
      labelEl.textContent = isOnline ? '線上發音（手機推薦）' : '系統內建語音（離線可用）';
    }
    e.currentTarget.textContent = `🔄 切換為${isOnline ? '系統語音' : '線上發音'}`;
    onShowToast(
      isOnline
        ? '已切換為「線上發音」（手機與 App 瀏覽器推薦）'
        : '已切換為「系統內建語音」（離線可用）'
    );
  });

  container.querySelector('#btn-test-speech-uk')?.addEventListener('click', () => {
    const result = speakText('Welcome! Let us learn British English pronunciation.', { accent: 'UK' });
    if (!result.ok && result.reason === 'unsupported') {
      onShowToast('此瀏覽器不支援語音朗讀功能。');
    }
  });

  container.querySelector('#btn-test-speech-us')?.addEventListener('click', () => {
    const result = speakText('Welcome! Let us learn American English pronunciation.', { accent: 'US' });
    if (!result.ok && result.reason === 'unsupported') {
      onShowToast('此瀏覽器不支援語音朗讀功能。');
    }
  });

  const searchInput = container.querySelector('#hub-word-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      currentQuery = e.target.value;
      onSearchChange(currentQuery);
      renderWordListArea();
    });
  }

  container.querySelector('#btn-hub-search-clear')?.addEventListener('click', () => {
    currentQuery = '';
    onSearchChange('');
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    renderWordListArea();
  });

  container.querySelector('#btn-show-all-units')?.addEventListener('click', () => {
    onSelectUnit('ALL');
  });

  container.querySelectorAll('[data-unit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetUnit = btn.getAttribute('data-unit');
      onSelectUnit(targetUnit === activeUnit ? 'ALL' : targetUnit);
    });
  });

  container.querySelectorAll('[data-unit-launch]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const mode = btn.getAttribute('data-unit-launch');
      const unit = btn.getAttribute('data-launch-unit');
      if (typeof onOpenUnitMode === 'function') {
        onOpenUnitMode(unit, mode);
      } else {
        onSelectUnit(unit);
        onOpenMode(mode);
      }
    });
  });

  container.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onOpenMode(btn.getAttribute('data-mode'));
    });
  });

  container.querySelector('#btn-reset-level')?.addEventListener('click', () => {
    const latest = getLevelSummary(levelMeta.id, words.length, validWordIds);
    const affectedProgress = latest.mastered + latest.review;
    openConfirmDialog({
      title: `確定要重設「${levelMeta.name}」學習進度？`,
      message: `這將清除本級別目前已累積的 ${affectedProgress} 筆單字熟練度標記、${latest.mistakes} 筆待複習錯題與對應的智慧複習排程，此動作無法復原。`,
      confirmLabel: '確定重設進度',
      cancelLabel: '保留紀錄',
      danger: true,
      onConfirm: () => {
        onResetLevel();
      },
    });
  });

  return {
    refreshRateUI() {
      const rateLabel = getRate() === 0.7 ? '慢速 0.7x' : '正常 1.0x';
      container.querySelectorAll('[data-rate-text]').forEach((el) => {
        el.textContent = rateLabel;
      });
    },
    destroy() {},
  };
}

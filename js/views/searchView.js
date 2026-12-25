import {
  clearRecentLookups,
  getLevelProgress,
  getRecentLookups,
  setWordStatus,
} from '../storage.js';
import { speakText } from '../speech.js';
import {
  escapeHtml,
  getCefrBadgeHtml,
  getStatusBadgeHtml,
} from '../utils.js';

const CEFR_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

export function mountSearchView(
  container,
  {
    allEntries,
    levels,
    initialQuery = '',
    onBackHome,
    onOpenWordDetail,
    onShowToast,
  }
) {
  const localState = {
    query: initialQuery,
    levelFilter: 'ALL',
    cefrFilter: 'ALL',
  };

  const entryLookupMap = new Map(
    allEntries.map((e) => [`${e.levelMeta.id}::${e.word.id}`, e])
  );

  function getFilteredEntries() {
    const q = localState.query.trim().toLowerCase();
    return allEntries.filter(({ levelMeta, word }) => {
      if (localState.levelFilter !== 'ALL' && levelMeta.id !== localState.levelFilter) {
        return false;
      }
      if (localState.cefrFilter !== 'ALL' && String(word.cefr || '').toUpperCase() !== localState.cefrFilter) {
        return false;
      }
      if (!q) return true;
      const inCollocations = Array.isArray(word.collocations)
        ? word.collocations.some((c) => c.toLowerCase().includes(q))
        : false;
      const inSynonyms = Array.isArray(word.synonyms)
        ? word.synonyms.some((s) => s.toLowerCase().includes(q))
        : false;
      const inAntonyms = Array.isArray(word.antonyms)
        ? word.antonyms.some((a) => a.toLowerCase().includes(q))
        : false;
      return (
        word.word.toLowerCase().includes(q) ||
        word.meaning.toLowerCase().includes(q) ||
        String(word.definitionEn || '').toLowerCase().includes(q) ||
        String(word.etymology || '').toLowerCase().includes(q) ||
        word.phonetic.toLowerCase().includes(q) ||
        word.pos.toLowerCase().includes(q) ||
        word.unit.toLowerCase().includes(q) ||
        word.example.toLowerCase().includes(q) ||
        word.exampleZh.toLowerCase().includes(q) ||
        inCollocations ||
        inSynonyms ||
        inAntonyms
      );
    });
  }

  function renderRecentBar() {
    const recentWrap = container.querySelector('#recent-lookups-region');
    if (!recentWrap) return;
    const recents = getRecentLookups();
    if (recents.length === 0) {
      recentWrap.innerHTML = '';
      return;
    }

    recentWrap.innerHTML = `
      <div class="recent-lookups-bar">
        <span class="recent-lookups-label">🕒 最近查詢：</span>
        ${recents
          .map(
            (r) => `
            <button
              type="button"
              class="dict-phrase-chip"
              style="min-height:32px; padding:0.2rem 0.65rem; font-size:0.82rem;"
              data-recent-key="${escapeHtml(`${r.levelId}::${r.wordId}`)}"
            >
              ${escapeHtml(r.word)}
            </button>
          `
          )
          .join('')}
        <button
          type="button"
          id="btn-clear-recents"
          class="pill-btn pill-btn--ghost"
          style="min-height:32px; padding:0.15rem 0.6rem; font-size:0.78rem;"
        >
          清除
        </button>
      </div>
    `;

    recentWrap.querySelectorAll('[data-recent-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = entryLookupMap.get(btn.getAttribute('data-recent-key'));
        if (entry) {
          onOpenWordDetail?.(entry.levelMeta, entry.word, () => {
            renderResultsOnly();
            renderRecentBar();
          });
        }
      });
    });

    recentWrap.querySelector('#btn-clear-recents')?.addEventListener('click', () => {
      clearRecentLookups();
      renderRecentBar();
    });
  }

  function renderResultsOnly() {
    const resultsWrap = container.querySelector('#search-results-region');
    const countLabel = container.querySelector('#search-result-count');
    const clearBtn = container.querySelector('#btn-search-clear');
    if (!resultsWrap) return;

    if (clearBtn) {
      clearBtn.classList.toggle('hidden', !localState.query);
    }

    const filtered = getFilteredEntries();
    const displayLimit =
      localState.query.trim() || localState.cefrFilter !== 'ALL'
        ? filtered.length
        : Math.min(filtered.length, 40);
    const shown = filtered.slice(0, displayLimit);

    if (countLabel) {
      countLabel.textContent =
        localState.query.trim() || localState.cefrFilter !== 'ALL' || localState.levelFilter !== 'ALL'
          ? `找到 ${filtered.length} 筆符合的單字`
          : `全站共收錄 ${filtered.length} 字（預設顯示前 ${shown.length} 筆，輸入關鍵字或選 CEFR 即時篩選）`;
    }

    if (shown.length === 0) {
      const trimmedQ = localState.query.trim();
      const cambridgeFallbackUrl = trimmedQ
        ? `https://dictionary.cambridge.org/zht/%E8%A9%9E%E5%85%B8/%E8%8B%B1%E8%AA%9E-%E6%BC%A2%E8%AA%9E-%E7%B9%81%E9%AB%94/${encodeURIComponent(trimmedQ)}`
        : '';
      const mwFallbackUrl = trimmedQ
        ? `https://www.merriam-webster.com/dictionary/${encodeURIComponent(trimmedQ)}`
        : '';

      resultsWrap.innerHTML = `
        <div class="empty-state">
          <div class="empty-state__icon" aria-hidden="true">🔎</div>
          <h3 class="empty-state__title">站內詞庫找不到符合「${escapeHtml(localState.query)}」的單字</h3>
          <p class="empty-state__desc">可以嘗試其他拼字、中文意思，或直接前往外部權威字典查詢：</p>
          ${
            trimmedQ
              ? `
                <div class="summary-actions">
                  <a href="${cambridgeFallbackUrl}" target="_blank" rel="noopener noreferrer" class="btn btn--soft" style="text-decoration:none;">📘 查劍橋詞典（繁中）↗</a>
                  <a href="${mwFallbackUrl}" target="_blank" rel="noopener noreferrer" class="btn btn--soft" style="text-decoration:none;">📕 查 Merriam-Webster 韋氏字典 ↗</a>
                </div>
              `
              : ''
          }
        </div>
      `;
      return;
    }

    resultsWrap.innerHTML = `
      <div class="word-preview-grid">
        ${shown
          .map(({ levelMeta, word }, idx) => {
            const progress = getLevelProgress(levelMeta.id);
            const status = progress[word.id] || null;

            return `
              <article class="word-card">
                <div class="word-card__header">
                  <div>
                    <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap; margin-bottom:0.35rem;">
                      ${getCefrBadgeHtml(word.cefr)}
                      <span class="status-badge status-badge--info">${escapeHtml(levelMeta.icon || '📘')} ${escapeHtml(levelMeta.name)}</span>
                      ${getStatusBadgeHtml(status)}
                    </div>
                    <div class="word-card__word-row">
                      <button type="button" class="word-link-btn" data-detail-idx="${idx}">${escapeHtml(word.word)}</button>
                      ${word.syllables ? `<span class="dict-syllables" style="font-size:0.8rem;">${escapeHtml(word.syllables)}</span>` : ''}
                      <span class="word-card__phonetic">${escapeHtml(word.phonetic)}</span>
                    </div>
                  </div>
                  <div class="accent-btn-group">
                    <button type="button" class="accent-mini-btn accent-btn--uk" data-speak="${escapeHtml(word.word)}" data-accent="UK" aria-label="英式朗讀 ${escapeHtml(word.word)}">UK 🔊</button>
                    <button type="button" class="accent-mini-btn accent-btn--us" data-speak="${escapeHtml(word.word)}" data-accent="US" aria-label="美式朗讀 ${escapeHtml(word.word)}">US 🔊</button>
                  </div>
                </div>

                <div class="word-card__meaning-row">
                  <span class="pos-tag">${escapeHtml(word.pos)}</span>
                  <strong>${escapeHtml(word.meaning)}</strong>
                </div>

                ${
                  word.definitionEn
                    ? `<p class="wotd-card__def-en" style="font-size:0.86rem;">${escapeHtml(word.definitionEn)}</p>`
                    : ''
                }

                <div class="word-card__example-box">
                  <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:0.5rem;">
                    <div>
                      <p class="word-card__example-en">${escapeHtml(word.example)}</p>
                      <p class="word-card__example-zh">${escapeHtml(word.exampleZh)}</p>
                    </div>
                    <button
                      type="button"
                      class="accent-mini-btn accent-btn--us"
                      data-speak="${escapeHtml(word.example)}"
                      data-accent="US"
                      aria-label="朗讀例句"
                    >
                      🔈
                    </button>
                  </div>
                </div>

                <div class="search-item-footer">
                  <button type="button" class="pill-btn pill-btn--rate mistake-remove-btn" data-detail-idx="${idx}">
                    📖 詞典／同反義詞／字源
                  </button>
                  <button
                    type="button"
                    class="pill-btn pill-btn--ghost mistake-remove-btn"
                    data-mark-level="${escapeHtml(levelMeta.id)}"
                    data-mark-id="${escapeHtml(word.id)}"
                    data-mark-word="${escapeHtml(word.word)}"
                    data-mark-status="review"
                  >
                    ${status === 'review' ? '⭐ 取消需加強' : '⭐ 需加強'}
                  </button>
                  <button
                    type="button"
                    class="pill-btn pill-btn--ghost mistake-remove-btn"
                    data-mark-level="${escapeHtml(levelMeta.id)}"
                    data-mark-id="${escapeHtml(word.id)}"
                    data-mark-word="${escapeHtml(word.word)}"
                    data-mark-status="mastered"
                  >
                    ${status === 'mastered' ? '✅ 取消熟記' : '✅ 已熟記'}
                  </button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;

    resultsWrap.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const res = speakText(btn.getAttribute('data-speak'), {
          accent: btn.getAttribute('data-accent') || 'US',
        });
        if (!res.ok && res.reason === 'unsupported') {
          onShowToast('此瀏覽器不支援語音朗讀功能。');
        }
      });
    });

    resultsWrap.querySelectorAll('[data-detail-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-detail-idx'));
        const entry = shown[idx];
        if (entry) {
          onOpenWordDetail?.(entry.levelMeta, entry.word, () => {
            renderResultsOnly();
            renderRecentBar();
          });
        }
      });
    });

    resultsWrap.querySelectorAll('[data-mark-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const levelId = btn.getAttribute('data-mark-level');
        const wordId = btn.getAttribute('data-mark-id');
        const wordText = btn.getAttribute('data-mark-word');
        const target = btn.getAttribute('data-mark-status');
        const current = getLevelProgress(levelId)[wordId] || null;
        const next = current === target ? null : target;
        setWordStatus(levelId, wordId, next);
        onShowToast(
          next === 'mastered'
            ? `已將「${wordText}」標記為已熟記`
            : next === 'review'
              ? `已將「${wordText}」標記為需加強`
              : `已取消「${wordText}」的標記`
        );
        renderResultsOnly();
      });
    });
  }

  function renderShell() {
    const levelChipsHtml = [
      `<button type="button" class="chip-btn ${localState.levelFilter === 'ALL' ? 'is-active' : ''}" data-level-filter="ALL" aria-pressed="${localState.levelFilter === 'ALL' ? 'true' : 'false'}">全部級別（${allEntries.length}）</button>`,
      ...levels
        .filter((l) => l.enabled)
        .map((l) => {
          const count = allEntries.filter((e) => e.levelMeta.id === l.id).length;
          const isActive = localState.levelFilter === l.id;
          return `<button type="button" class="chip-btn ${isActive ? 'is-active' : ''}" data-level-filter="${escapeHtml(l.id)}" aria-pressed="${isActive ? 'true' : 'false'}">${escapeHtml(l.icon || '')} ${escapeHtml(l.name)}（${count}）</button>`;
        }),
    ].join('');

    const cefrChipsHtml = [
      `<button type="button" class="filter-pill ${localState.cefrFilter === 'ALL' ? 'is-active' : ''}" data-cefr-filter="ALL" aria-pressed="${localState.cefrFilter === 'ALL' ? 'true' : 'false'}">全部 CEFR</button>`,
      ...CEFR_LEVELS.map((code) => {
        const count = allEntries.filter((e) => String(e.word.cefr || '').toUpperCase() === code).length;
        const isActive = localState.cefrFilter === code;
        return `<button type="button" class="filter-pill ${isActive ? 'is-active' : ''}" data-cefr-filter="${code}" aria-pressed="${isActive ? 'true' : 'false'}">${code}（${count}）</button>`;
      }),
    ].join('');

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-search-back" class="pill-btn pill-btn--ghost">← 回首頁</button>
          <h1 class="subpage-title">🔍 雙語詞典與同反義詞搜尋</h1>
        </div>
      </div>

      <section class="toolbar-card">
        <div class="search-box" style="margin-bottom: 0;">
          <label for="global-search-input" class="sr-only">輸入英文單字、中文意思、搭配詞或同反義詞</label>
          <input
            id="global-search-input"
            type="search"
            class="search-input"
            placeholder="輸入英文、中文、同反義詞或字根故事關鍵字（例如：serendipity、通勤、拉丁文）"
            value="${escapeHtml(localState.query)}"
            autocomplete="off"
          />
          <button
            type="button"
            id="btn-search-clear"
            class="search-clear-btn ${localState.query ? '' : 'hidden'}"
            aria-label="清除搜尋文字"
          >
            ✕
          </button>
        </div>

        <div class="chip-bar" style="margin-bottom: 0;" role="group" aria-label="篩選學習級別">
          ${levelChipsHtml}
        </div>

        <div class="filter-pills" role="group" aria-label="篩選 CEFR 等級">
          ${cefrChipsHtml}
        </div>

        <div id="recent-lookups-region"></div>
      </section>

      <div class="section-header">
        <h2 id="search-result-count" class="section-title"></h2>
        <span class="section-hint">點擊單字可開啟韋氏 × 劍橋雙頁籤詞典詳情</span>
      </div>

      <div id="search-results-region"></div>
    `;

    container.querySelector('#btn-search-back')?.addEventListener('click', onBackHome);

    const inputEl = container.querySelector('#global-search-input');
    if (inputEl) {
      inputEl.addEventListener('input', (e) => {
        localState.query = e.target.value;
        renderResultsOnly();
      });
      if (window.matchMedia('(pointer: fine)').matches) {
        inputEl.focus();
      }
    }

    container.querySelector('#btn-search-clear')?.addEventListener('click', () => {
      localState.query = '';
      if (inputEl) {
        inputEl.value = '';
        inputEl.focus();
      }
      renderResultsOnly();
    });

    container.querySelectorAll('[data-level-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.levelFilter = btn.getAttribute('data-level-filter');
        container.querySelectorAll('[data-level-filter]').forEach((b) => {
          const active = b.getAttribute('data-level-filter') === localState.levelFilter;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        renderResultsOnly();
      });
    });

    container.querySelectorAll('[data-cefr-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.cefrFilter = btn.getAttribute('data-cefr-filter');
        container.querySelectorAll('[data-cefr-filter]').forEach((b) => {
          const active = b.getAttribute('data-cefr-filter') === localState.cefrFilter;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        renderResultsOnly();
      });
    });

    renderRecentBar();
    renderResultsOnly();
  }

  renderShell();

  return {
    destroy() {},
  };
}

import { getSavedWords, toggleSavedWord } from '../storage.js';
import { speakText } from '../speech.js';
import { escapeHtml, getCefrBadgeHtml } from '../utils.js';

export function mountSavedView(
  container,
  { allEntries, onBackHome, onOpenSearch, onOpenWordDetail, onShowToast }
) {
  const entryMap = new Map(
    allEntries.map((e) => [`${e.levelMeta.id}::${e.word.id}`, e])
  );

  function render() {
    const savedRaw = getSavedWords();
    const savedEntries = savedRaw
      .map((item) => entryMap.get(`${item.levelId}::${item.wordId}`))
      .filter(Boolean);

    if (savedEntries.length === 0) {
      container.innerHTML = `
        <div class="subpage-header">
          <div class="subpage-header__title-group">
            <button type="button" id="btn-saved-home" class="pill-btn pill-btn--ghost">← 回首頁</button>
            <h1 class="subpage-title">🔖 我的收藏單字本</h1>
          </div>
        </div>

        <section class="empty-state">
          <div class="empty-state__icon" aria-hidden="true">🔖</div>
          <h2 class="empty-state__title">目前還沒有收藏任何單字</h2>
          <p class="empty-state__desc">
            在詞典詳情卡、搜尋結果或每日一詞點擊「🔖 收藏」，就能打造專屬於自己的複習單字清單！
          </p>
          <button type="button" id="btn-saved-go-search" class="btn btn--primary">🔍 前往雙語詞典探索單字</button>
        </section>
      `;

      container.querySelector('#btn-saved-home')?.addEventListener('click', onBackHome);
      container.querySelector('#btn-saved-go-search')?.addEventListener('click', onOpenSearch);
      return;
    }

    const cardsHtml = savedEntries
      .map(
        ({ levelMeta, word }, idx) => `
        <article class="word-card">
          <div class="word-card__header">
            <div>
              <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap; margin-bottom:0.35rem;">
                ${getCefrBadgeHtml(word.cefr)}
                <span class="status-badge status-badge--info">${escapeHtml(levelMeta.icon || '📘')} ${escapeHtml(levelMeta.name)}</span>
              </div>
              <div class="word-card__word-row">
                <button type="button" class="word-link-btn" data-detail-idx="${idx}">${escapeHtml(word.word)}</button>
                ${word.syllables ? `<span class="dict-syllables" style="font-size:0.78rem;">${escapeHtml(word.syllables)}</span>` : ''}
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

          ${word.definitionEn ? `<p class="wotd-card__def-en" style="font-size:0.86rem;">${escapeHtml(word.definitionEn)}</p>` : ''}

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
              📖 詞典與同反義詞
            </button>
            <button
              type="button"
              class="pill-btn pill-btn--ghost mistake-remove-btn"
              data-unsave-level="${escapeHtml(levelMeta.id)}"
              data-unsave-id="${escapeHtml(word.id)}"
              data-unsave-word="${escapeHtml(word.word)}"
            >
              ✕ 移除收藏
            </button>
          </div>
        </article>
      `
      )
      .join('');

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-saved-home" class="pill-btn pill-btn--ghost">← 回首頁</button>
          <h1 class="subpage-title">🔖 我的收藏單字本</h1>
        </div>
        <span class="status-badge status-badge--info">已收藏：${savedEntries.length} 字</span>
      </div>

      <div class="word-preview-grid">
        ${cardsHtml}
      </div>
    `;

    container.querySelector('#btn-saved-home')?.addEventListener('click', onBackHome);

    container.querySelectorAll('[data-speak]').forEach((btn) => {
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

    container.querySelectorAll('[data-detail-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const entry = savedEntries[Number(btn.getAttribute('data-detail-idx'))];
        if (entry) {
          onOpenWordDetail?.(entry.levelMeta, entry.word, () => render());
        }
      });
    });

    container.querySelectorAll('[data-unsave-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const levelId = btn.getAttribute('data-unsave-level');
        const wordId = btn.getAttribute('data-unsave-id');
        const wordText = btn.getAttribute('data-unsave-word');
        toggleSavedWord(levelId, wordId);
        onShowToast(`已從收藏單字本移除「${wordText}」`);
        render();
      });
    });
  }

  render();

  return {
    destroy() {},
  };
}

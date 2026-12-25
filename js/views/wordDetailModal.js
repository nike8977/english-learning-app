import {
  isSpeechRecognitionSupported,
  startShadowingSession,
  stopShadowingSession,
} from '../recognition.js';
import {
  addMistake,
  addRecentLookup,
  getLevelMistakes,
  getLevelProgress,
  isWordSaved,
  removeMistake,
  setWordStatus,
  toggleSavedWord,
} from '../storage.js';
import { getRate, speakText } from '../speech.js';
import {
  escapeHtml,
  getCefrBadgeHtml,
  renderShadowingResultHtml,
  renderUnsupportedShadowingHintHtml,
} from '../utils.js';

let activeModalEl = null;
let activeEscHandler = null;
let activeCloseHook = null;
let previouslyFocusedEl = null;

export function closeWordDetailModal({ silent = false } = {}) {
  stopShadowingSession();
  if (activeModalEl) {
    activeModalEl.remove();
    activeModalEl = null;
  }
  if (activeEscHandler) {
    window.removeEventListener('keydown', activeEscHandler);
    activeEscHandler = null;
  }
  document.body.style.overflow = '';
  const hook = activeCloseHook;
  const restoreTarget = previouslyFocusedEl;
  activeCloseHook = null;
  previouslyFocusedEl = null;
  if (!silent) {
    if (typeof hook === 'function') {
      hook();
    }
    if (restoreTarget && typeof restoreTarget.focus === 'function' && restoreTarget.isConnected) {
      restoreTarget.focus({ preventScroll: true });
    }
  }
}

export function openWordDetailModal({
  levelMeta,
  word,
  onSearchSynonym,
  onDataChanged,
  onCloseAfterChange,
  onShowToast,
}) {
  closeWordDetailModal({ silent: true });
  previouslyFocusedEl = document.activeElement;

  // 記錄至最近查詢清單（韋氏與劍橋必備體驗）
  addRecentLookup(levelMeta.id, word.id, word.word);

  let hasMutated = false;
  let activeTab = 'dictionary'; // 'dictionary' | 'thesaurus'
  let hideExampleText = false;
  let isListening = false;
  let shadowResult = null;

  activeCloseHook = () => {
    if (hasMutated && typeof onCloseAfterChange === 'function') {
      onCloseAfterChange();
    }
  };

  const modalEl = document.createElement('div');
  modalEl.className = 'dict-modal-backdrop';
  modalEl.setAttribute('role', 'dialog');
  modalEl.setAttribute('aria-modal', 'true');
  modalEl.setAttribute('aria-label', `${word.word} 雙語詞典與同反義詞詳情`);

  const hasThesaurusData =
    (Array.isArray(word.synonyms) && word.synonyms.length > 0) ||
    (Array.isArray(word.antonyms) && word.antonyms.length > 0);

  function renderModalContent() {
    const progress = getLevelProgress(levelMeta.id);
    const mistakes = getLevelMistakes(levelMeta.id);
    const status = progress[word.id] || null;
    const isMistake = Boolean(mistakes[word.id]);
    const saved = isWordSaved(levelMeta.id, word.id);
    const rateLabel = getRate() === 0.7 ? '0.7x' : '1.0x';

    const cambridgeUrl = `https://dictionary.cambridge.org/zht/%E8%A9%9E%E5%85%B8/%E8%8B%B1%E8%AA%9E-%E6%BC%A2%E8%AA%9E-%E7%B9%81%E9%AB%94/${encodeURIComponent(word.word)}`;
    const mwUrl = `https://www.merriam-webster.com/dictionary/${encodeURIComponent(word.word)}`;
    const mwThesaurusUrl = `https://www.merriam-webster.com/thesaurus/${encodeURIComponent(word.word)}`;

    const collocationsHtml =
      Array.isArray(word.collocations) && word.collocations.length > 0
        ? `
          <section class="dict-section">
            <h3 class="dict-section__title">🧩 常用搭配與片語（Collocations）</h3>
            <div class="dict-chip-list">
              ${word.collocations
                .map(
                  (col) => `
                  <button type="button" class="dict-phrase-chip" data-speak="${escapeHtml(col)}" data-accent="US" title="點擊朗讀搭配詞">
                    🔊 ${escapeHtml(col)}
                  </button>
                `
                )
                .join('')}
            </div>
          </section>
        `
        : '';

    const etymologyHtml = word.etymology
      ? `
        <section class="dict-section">
          <h3 class="dict-section__title">📜 字源與記憶故事（Word History）</h3>
          <div class="etymology-box">
            ${escapeHtml(word.etymology)}
          </div>
        </section>
      `
      : '';

    const dictionaryTabHtml = `
      <section class="dict-definition-box">
        ${
          word.definitionEn
            ? `<p class="dict-definition-en">${escapeHtml(word.definitionEn)}</p>`
            : ''
        }
        <p class="dict-definition-zh">${escapeHtml(word.meaning)}</p>
      </section>

      <section class="dict-section">
        <div class="subpage-header" style="margin-bottom:0.25rem;">
          <h3 class="dict-section__title">💬 精選例句與聽說練習</h3>
          <button
            type="button"
            id="btn-modal-blind-ex"
            class="pill-btn ${hideExampleText ? 'pill-btn--rate' : 'pill-btn--ghost'} mistake-remove-btn"
          >
            ${hideExampleText ? '👁️ 顯示字幕' : '🙈 盲聽例句'}
          </button>
        </div>
        <div class="dict-example-card">
          <div>
            ${
              hideExampleText
                ? '<p class="word-card__example-en" style="font-size:0.96rem; color:var(--color-text-subtle);">🎧 盲聽練習中：先點右側 UK／US 聽例句，再點「顯示字幕」核對</p>'
                : `
                  <p class="word-card__example-en" style="font-size:1.02rem;">${escapeHtml(word.example)}</p>
                  <p class="word-card__example-zh" style="font-size:0.92rem;">${escapeHtml(word.exampleZh)}</p>
                `
            }
          </div>
          <div class="dict-example-audio">
            <button type="button" class="accent-mini-btn accent-btn--uk" data-speak="${escapeHtml(word.example)}" data-accent="UK" title="英式朗讀例句">UK 🔈</button>
            <button type="button" class="accent-mini-btn accent-btn--us" data-speak="${escapeHtml(word.example)}" data-accent="US" title="美式朗讀例句">US 🔈</button>
          </div>
        </div>
        ${
          isSpeechRecognitionSupported()
            ? `
              <div class="shadowing-bar" style="justify-content:flex-start; margin-top:0.25rem;">
                <button type="button" id="btn-modal-shadow-word" class="pill-btn ${isListening ? 'pill-btn--rate' : 'pill-btn--ghost'} mistake-remove-btn">
                  ${isListening ? '🎙️ 聆聽中…停止' : '🎤 跟讀單字'}
                </button>
                <button type="button" id="btn-modal-shadow-ex" class="pill-btn pill-btn--ghost mistake-remove-btn" ${isListening ? 'disabled' : ''}>
                  🗣️ 跟讀整句例句
                </button>
              </div>
              ${renderShadowingResultHtml(shadowResult)}
            `
            : renderUnsupportedShadowingHintHtml()
        }
      </section>

      ${collocationsHtml}
      ${etymologyHtml}
    `;

    const synonymsList = Array.isArray(word.synonyms) ? word.synonyms : [];
    const antonymsList = Array.isArray(word.antonyms) ? word.antonyms : [];

    const thesaurusTabHtml = `
      <section class="dict-section">
        <h3 class="dict-section__title">🔁 同義詞 / 近義字（Synonyms）</h3>
        ${
          synonymsList.length > 0
            ? `<div class="dict-chip-list">
                ${synonymsList
                  .map(
                    (syn) => `
                    <button type="button" class="dict-syn-chip dict-syn-chip--syn" data-synonym="${escapeHtml(syn)}">
                      🔍 ${escapeHtml(syn)}
                    </button>
                  `
                  )
                  .join('')}
              </div>`
            : '<p class="section-hint">本詞條尚無站內同義詞標籤，可點擊下方韋氏同義詞庫查看更多。</p>'
        }
      </section>

      <section class="dict-section">
        <h3 class="dict-section__title">↔️ 反義詞（Antonyms）</h3>
        ${
          antonymsList.length > 0
            ? `<div class="dict-chip-list">
                ${antonymsList
                  .map(
                    (ant) => `
                    <button type="button" class="dict-syn-chip dict-syn-chip--ant" data-synonym="${escapeHtml(ant)}">
                      🔍 ${escapeHtml(ant)}
                    </button>
                  `
                  )
                  .join('')}
              </div>`
            : '<p class="section-hint">此單字無常見直接反義詞，或可至韋氏同義詞庫查詢相關對比字。</p>'
        }
      </section>

      <div class="etymology-box">
        💡 點擊上方任何同義詞或反義詞，都會直接在全站雙語詞庫搜尋；若想延伸閱讀更多近義詞，可開啟下方外部參考詞典。
      </div>
    `;

    modalEl.innerHTML = `
      <div class="dict-modal-card">
        <div class="dict-modal-head">
          <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
            ${getCefrBadgeHtml(word.cefr)}
            <span class="status-badge status-badge--info">${escapeHtml(levelMeta.icon || '📘')} ${escapeHtml(levelMeta.name)}</span>
            <span class="word-card__unit" style="margin-bottom:0;">${escapeHtml(word.unit)}</span>
          </div>
          <div style="display:flex; align-items:center; gap:0.4rem;">
            <button
              type="button"
              id="btn-modal-bookmark"
              class="pill-btn ${saved ? 'pill-btn--rate' : 'pill-btn--ghost'} mistake-remove-btn"
              aria-pressed="${saved ? 'true' : 'false'}"
            >
              ${saved ? '🔖 已收藏' : '🔖 收藏'}
            </button>
            <button type="button" id="btn-close-dict-modal" class="dict-close-btn" aria-label="關閉詞典詳情">✕</button>
          </div>
        </div>

        <div class="dict-entry-header">
          <div class="dict-entry-word-row">
            <h2 class="dict-entry-word">${escapeHtml(word.word)}</h2>
            ${
              word.syllables
                ? `<span class="dict-syllables" title="音節拆解（Syllabification）">${escapeHtml(word.syllables)}</span>`
                : ''
            }
            <span class="pos-tag" style="font-size:0.9rem; padding:0.18rem 0.6rem;">${escapeHtml(word.pos)}</span>
          </div>

          <div class="dict-pron-row">
            <button type="button" class="accent-btn accent-btn--uk" data-speak="${escapeHtml(word.word)}" data-accent="UK">
              <span class="accent-btn__tag">UK</span>
              <span>🔊</span>
              <span class="accent-btn__ipa">${escapeHtml(word.phoneticUk || word.phonetic)}</span>
            </button>
            <button type="button" class="accent-btn accent-btn--us" data-speak="${escapeHtml(word.word)}" data-accent="US">
              <span class="accent-btn__tag">US</span>
              <span>🔊</span>
              <span class="accent-btn__ipa">${escapeHtml(word.phonetic)}</span>
            </button>
            <span class="section-hint" style="font-size:0.8rem;">語速 ${rateLabel}</span>
          </div>
        </div>

        <div class="dict-tabs" role="tablist" aria-label="詞典與同反義詞頁籤">
          <button type="button" class="dict-tab ${activeTab === 'dictionary' ? 'is-active' : ''}" data-dict-tab="dictionary" role="tab" aria-selected="${activeTab === 'dictionary' ? 'true' : 'false'}">
            📖 詞典釋義（Dictionary）
          </button>
          <button type="button" class="dict-tab ${activeTab === 'thesaurus' ? 'is-active' : ''}" data-dict-tab="thesaurus" role="tab" aria-selected="${activeTab === 'thesaurus' ? 'true' : 'false'}">
            📚 同反義詞（Thesaurus${hasThesaurusData ? ` ${synonymsList.length + antonymsList.length}` : ''}）
          </button>
        </div>

        ${activeTab === 'dictionary' ? dictionaryTabHtml : thesaurusTabHtml}

        <div class="dict-modal-actions">
          <button type="button" id="btn-modal-review" class="mark-btn mark-btn--review ${status === 'review' ? 'is-selected' : ''}">
            ⭐ ${status === 'review' ? '已標記需加強' : '標記需加強'}
          </button>
          <button type="button" id="btn-modal-mastered" class="mark-btn mark-btn--mastered ${status === 'mastered' ? 'is-selected' : ''}">
            ✅ ${status === 'mastered' ? '已標記熟記' : '標記已熟記'}
          </button>
          <button type="button" id="btn-modal-mistake" class="pill-btn pill-btn--ghost" style="grid-column: 1 / -1;">
            ${isMistake ? '🗑️ 從錯題本移出' : '📌 手動加入錯題本'}
          </button>
        </div>

        <div class="dict-modal-footer dict-ext-links">
          <a href="${cambridgeUrl}" target="_blank" rel="noopener noreferrer" class="cambridge-ext-link">
            📘 劍橋詞典（繁中）↗
          </a>
          <span class="section-hint">•</span>
          <a href="${mwUrl}" target="_blank" rel="noopener noreferrer" class="cambridge-ext-link">
            📕 Merriam-Webster 韋氏字典 ↗
          </a>
          <span class="section-hint">•</span>
          <a href="${mwThesaurusUrl}" target="_blank" rel="noopener noreferrer" class="cambridge-ext-link">
            📚 韋氏同義詞庫 ↗
          </a>
        </div>
      </div>
    `;

    modalEl.querySelector('#btn-close-dict-modal')?.addEventListener('click', () => {
      closeWordDetailModal();
    });

    modalEl.querySelectorAll('[data-dict-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-dict-tab');
        renderModalContent();
      });
    });

    modalEl.querySelector('#btn-modal-bookmark')?.addEventListener('click', () => {
      const res = toggleSavedWord(levelMeta.id, word.id);
      hasMutated = true;
      onShowToast?.(
        res.saved
          ? `🔖 已將「${word.word}」收藏至我的單字本`
          : `已從我的單字本移除「${word.word}」`
      );
      onDataChanged?.();
      renderModalContent();
    });

    modalEl.querySelector('#btn-modal-blind-ex')?.addEventListener('click', () => {
      hideExampleText = !hideExampleText;
      renderModalContent();
      if (hideExampleText) {
        speakText(word.example, { accent: 'US' });
      }
    });

    function runModalShadowing(targetText) {
      if (isListening) {
        stopShadowingSession();
        isListening = false;
        renderModalContent();
        return;
      }
      shadowResult = null;
      const res = startShadowingSession({
        targetText,
        lang: 'en-US',
        onStart: () => {
          isListening = true;
          renderModalContent();
        },
        onResult: (evalRes) => {
          isListening = false;
          shadowResult = evalRes;
          renderModalContent();
        },
        onError: (msg) => {
          isListening = false;
          shadowResult = { error: msg };
          renderModalContent();
        },
        onEnd: () => {
          if (isListening) {
            isListening = false;
            renderModalContent();
          }
        },
      });
      if (!res.ok) isListening = false;
    }

    modalEl.querySelector('#btn-modal-shadow-word')?.addEventListener('click', () => {
      runModalShadowing(word.word);
    });
    modalEl.querySelector('#btn-modal-shadow-ex')?.addEventListener('click', () => {
      runModalShadowing(word.example);
    });

    modalEl.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.getAttribute('data-speak');
        const accent = btn.getAttribute('data-accent') || 'US';
        const res = speakText(text, { accent });
        if (!res.ok && res.reason === 'unsupported') {
          onShowToast?.('此瀏覽器不支援語音朗讀功能。');
        }
      });
    });

    modalEl.querySelectorAll('[data-synonym]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const syn = btn.getAttribute('data-synonym');
        closeWordDetailModal({ silent: true });
  previouslyFocusedEl = document.activeElement;
        onSearchSynonym?.(syn);
      });
    });

    modalEl.querySelector('#btn-modal-review')?.addEventListener('click', () => {
      const next = status === 'review' ? null : 'review';
      setWordStatus(levelMeta.id, word.id, next);
      hasMutated = true;
      onShowToast?.(next ? `已將「${word.word}」標記為需加強` : '已取消標記');
      onDataChanged?.();
      renderModalContent();
    });

    modalEl.querySelector('#btn-modal-mastered')?.addEventListener('click', () => {
      const next = status === 'mastered' ? null : 'mastered';
      setWordStatus(levelMeta.id, word.id, next);
      hasMutated = true;
      onShowToast?.(next ? `已將「${word.word}」標記為已熟記` : '已取消標記');
      onDataChanged?.();
      renderModalContent();
    });

    modalEl.querySelector('#btn-modal-mistake')?.addEventListener('click', () => {
      if (isMistake) {
        removeMistake(levelMeta.id, word.id);
        onShowToast?.(`已將「${word.word}」移出錯題本`);
      } else {
        addMistake(levelMeta.id, word.id);
        onShowToast?.(`已將「${word.word}」加入錯題本`);
      }
      hasMutated = true;
      onDataChanged?.();
      renderModalContent();
    });
  }

  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) {
      closeWordDetailModal();
    }
  });

  activeEscHandler = (e) => {
    if (e.key === 'Escape') closeWordDetailModal();
  };
  window.addEventListener('keydown', activeEscHandler);

  renderModalContent();
  document.body.appendChild(modalEl);
  document.body.style.overflow = 'hidden';
  activeModalEl = modalEl;
  modalEl.querySelector('#btn-close-dict-modal')?.focus({ preventScroll: true });
}

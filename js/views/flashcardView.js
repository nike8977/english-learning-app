import {
  isSpeechRecognitionSupported,
  startShadowingSession,
  stopShadowingSession,
} from '../recognition.js';
import { SRS_QUALITY } from '../srs.js';
import {
  getLevelProgress,
  recordSrsOutcome,
  recordStudyActivity,
  setWordStatus,
} from '../storage.js';
import { getRate, speakText } from '../speech.js';
import {
  escapeHtml,
  getCefrBadgeHtml,
  getStatusBadgeHtml,
  renderShadowingResultHtml,
  renderUnsupportedShadowingHintHtml,
  shuffleArray,
} from '../utils.js';

export function mountFlashcardView(
  container,
  { levelMeta, levelData, initialUnit = 'ALL', onBackToHub, onShowToast }
) {
  const allWords = levelData.words;
  const units = levelData.units;

  const localState = {
    unit: initialUnit && units.includes(initialUnit) ? initialUnit : 'ALL',
    statusFilter: 'all', // 'all' | 'unmarked' | 'review' | 'mastered'
    shuffled: false,
    showFrontMeaning: true, // 預設正面直接顯示詞性與中文翻譯，可一鍵切換為自測隱藏
    hideExampleText: false, // 盲聽模式：隱藏背面例句字幕，先聽音再揭曉
    deck: [],
    currentIndex: 0,
    isFlipped: false,
    isListening: false,
    shadowResult: null,
  };

  function getUnitWords() {
    return localState.unit === 'ALL'
      ? allWords
      : allWords.filter((item) => item.unit === localState.unit);
  }

  function rebuildDeck(preserveWordId = null) {
    const progress = getLevelProgress(levelMeta.id);
    const unitWords = getUnitWords();

    let filtered = unitWords;
    if (localState.statusFilter === 'mastered') {
      filtered = unitWords.filter((w) => progress[w.id] === 'mastered');
    } else if (localState.statusFilter === 'review') {
      filtered = unitWords.filter((w) => progress[w.id] === 'review');
    } else if (localState.statusFilter === 'unmarked') {
      filtered = unitWords.filter((w) => !progress[w.id]);
    }

    localState.deck = localState.shuffled ? shuffleArray(filtered) : [...filtered];

    if (preserveWordId) {
      const idx = localState.deck.findIndex((w) => w.id === preserveWordId);
      localState.currentIndex = idx >= 0 ? idx : 0;
    } else {
      localState.currentIndex = 0;
    }
    localState.isFlipped = false;
  }

  function computeUnitCounts() {
    const progress = getLevelProgress(levelMeta.id);
    const unitWords = getUnitWords();
    let mastered = 0;
    let review = 0;
    let unmarked = 0;

    for (const w of unitWords) {
      const st = progress[w.id];
      if (st === 'mastered') mastered += 1;
      else if (st === 'review') review += 1;
      else unmarked += 1;
    }

    return {
      all: unitWords.length,
      unmarked,
      review,
      mastered,
    };
  }

  function flipCard() {
    if (localState.deck.length === 0) return;
    localState.isFlipped = !localState.isFlipped;
    const cardEl = container.querySelector('#flashcard-card');
    if (cardEl) {
      cardEl.classList.toggle('is-flipped', localState.isFlipped);
    }
  }

  function goStep(delta) {
    if (localState.deck.length === 0) return;
    const nextIdx = localState.currentIndex + delta;
    if (nextIdx < 0 || nextIdx >= localState.deck.length) return;
    stopShadowingSession();
    localState.isListening = false;
    localState.shadowResult = null;
    localState.currentIndex = nextIdx;
    localState.isFlipped = false;
    render();
  }

  function startFlashcardShadowing(targetText) {
    if (localState.isListening) {
      stopShadowingSession();
      localState.isListening = false;
      render();
      return;
    }
    localState.shadowResult = null;
    const res = startShadowingSession({
      targetText,
      lang: 'en-US',
      onStart: () => {
        localState.isListening = true;
        render();
      },
      onResult: (evalRes) => {
        localState.isListening = false;
        localState.shadowResult = evalRes;
        render();
      },
      onError: (msg) => {
        localState.isListening = false;
        localState.shadowResult = { error: msg };
        render();
      },
      onEnd: () => {
        if (localState.isListening) {
          localState.isListening = false;
          render();
        }
      },
    });
    if (!res.ok) localState.isListening = false;
  }

  function markCurrentWord(targetStatus) {
    const currentWord = localState.deck[localState.currentIndex];
    if (!currentWord) return;

    const progress = getLevelProgress(levelMeta.id);
    const currentStatus = progress[currentWord.id];
    const nextStatus = currentStatus === targetStatus ? null : targetStatus;

    setWordStatus(levelMeta.id, currentWord.id, nextStatus);
    if (nextStatus === 'mastered') {
      recordSrsOutcome(levelMeta.id, currentWord.id, SRS_QUALITY.GOOD);
      recordStudyActivity(1);
    } else if (nextStatus === 'review') {
      recordSrsOutcome(levelMeta.id, currentWord.id, SRS_QUALITY.AGAIN);
      recordStudyActivity(1);
    }

    if (nextStatus === 'mastered') {
      onShowToast(`已將「${currentWord.word}」標記為已熟記`);
    } else if (nextStatus === 'review') {
      onShowToast(`已將「${currentWord.word}」標記為需加強`);
    } else {
      onShowToast(`已取消「${currentWord.word}」的學習標記`);
    }

    if (localState.statusFilter !== 'all') {
      const prevIdx = localState.currentIndex;
      rebuildDeck();
      localState.currentIndex = Math.min(prevIdx, Math.max(0, localState.deck.length - 1));
    }

    render();
  }

  function triggerSpeak(text, accent = 'US') {
    const result = speakText(text, { accent });
    if (!result.ok && result.reason === 'unsupported') {
      onShowToast('此瀏覽器不支援語音朗讀功能。');
    }
  }

  function render() {
    const counts = computeUnitCounts();
    const progress = getLevelProgress(levelMeta.id);
    const currentWord = localState.deck[localState.currentIndex] || null;
    const total = localState.deck.length;
    const currentStatus = currentWord ? progress[currentWord.id] || null : null;
    const rateLabel = getRate() === 0.7 ? '慢速 0.7x' : '正常 1.0x';
    const progressPercent = total > 0 ? Math.round(((localState.currentIndex + 1) / total) * 100) : 0;

    const unitOptionsHtml = [
      `<option value="ALL" ${localState.unit === 'ALL' ? 'selected' : ''}>全部單元（${allWords.length} 字）</option>`,
      ...units.map((u) => {
        const uCount = allWords.filter((w) => w.unit === u).length;
        return `<option value="${escapeHtml(u)}" ${localState.unit === u ? 'selected' : ''}>${escapeHtml(u)}（${uCount} 字）</option>`;
      }),
    ].join('');

    const frontMeaningHtml = currentWord
      ? localState.showFrontMeaning
        ? `
          <div class="flashcard-front-meaning">
            <span class="pos-tag">${escapeHtml(currentWord.pos)}</span>
            <span class="flashcard-front-meaning__text">${escapeHtml(currentWord.meaning)}</span>
          </div>
        `
        : `<div class="flashcard-front-meaning flashcard-front-meaning--hidden">（自測模式：點擊翻面查看中文翻譯）</div>`
      : '';

    const stageContentHtml = currentWord
      ? `
        <div class="deck-progress">
          <div class="deck-progress__meta">
            <span>進度：第 ${localState.currentIndex + 1} / ${total} 張</span>
            <span>${progressPercent}%</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuenow="${progressPercent}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill" style="width: ${progressPercent}%;"></div>
          </div>
        </div>

        <div class="flashcard-stage">
          <div class="flashcard-scene">
            <div
              id="flashcard-card"
              class="flashcard-card ${localState.isFlipped ? 'is-flipped' : ''}"
              role="button"
              tabindex="0"
              aria-label="單字卡，點擊可翻面"
            >
              <!-- 正面 -->
              <section class="flashcard-face flashcard-face--front" aria-label="單字卡正面">
                <div class="flashcard-face__top">
                  <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                    ${getCefrBadgeHtml(currentWord.cefr)}
                    <span class="word-card__unit" style="margin-bottom:0;">${escapeHtml(currentWord.unit)}</span>
                  </div>
                  ${getStatusBadgeHtml(currentStatus, { showUnmarked: true })}
                </div>

                <div class="flashcard-face__center">
                  <div class="flashcard-word">${escapeHtml(currentWord.word)}</div>
                  <div class="flashcard-phonetic">${escapeHtml(currentWord.phonetic)}</div>
                  ${frontMeaningHtml}
                  <div class="accent-btn-group" style="margin-top:0.35rem; justify-content:center;">
                    <button
                      type="button"
                      class="accent-btn accent-btn--uk"
                      data-speak-word="${escapeHtml(currentWord.word)}"
                      data-accent="UK"
                      aria-label="英式朗讀 ${escapeHtml(currentWord.word)}"
                    >
                      <span class="accent-btn__tag">UK</span> 🔊
                      <span class="accent-btn__ipa">${escapeHtml(currentWord.phoneticUk || currentWord.phonetic)}</span>
                    </button>
                    <button
                      type="button"
                      class="accent-btn accent-btn--us"
                      data-speak-word="${escapeHtml(currentWord.word)}"
                      data-accent="US"
                      aria-label="美式朗讀 ${escapeHtml(currentWord.word)}"
                    >
                      <span class="accent-btn__tag">US</span> 🔊
                      <span data-rate-text>${rateLabel}</span>
                    </button>
                  </div>
                </div>

                <div class="flashcard-hint">👆 點擊卡片翻面看完整例句、英英釋義與搭配（左右滑動可換卡）</div>
              </section>

              <!-- 背面 -->
              <section class="flashcard-face flashcard-face--back" aria-label="單字卡背面">
                <div class="flashcard-face__top">
                  <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
                    ${getCefrBadgeHtml(currentWord.cefr)}
                    <span class="word-card__unit" style="margin-bottom:0;">${escapeHtml(currentWord.word)}</span>
                    ${getStatusBadgeHtml(currentStatus, { showUnmarked: true })}
                  </div>
                  <div class="accent-btn-group">
                    <button type="button" class="accent-mini-btn accent-btn--uk" data-speak-word="${escapeHtml(currentWord.word)}" data-accent="UK">UK 🔊</button>
                    <button type="button" class="accent-mini-btn accent-btn--us" data-speak-word="${escapeHtml(currentWord.word)}" data-accent="US">US 🔊</button>
                  </div>
                </div>

                <div class="flashcard-face__center" style="gap: 0.75rem;">
                  <div class="flashcard-back-meaning">
                    <span class="pos-tag" style="font-size: 0.92rem; padding: 0.2rem 0.6rem;">${escapeHtml(currentWord.pos)}</span>
                    <span class="flashcard-meaning-text">${escapeHtml(currentWord.meaning)}</span>
                  </div>

                  ${
                    currentWord.definitionEn
                      ? `<p class="wotd-card__def-en" style="font-size:0.9rem;">${escapeHtml(currentWord.definitionEn)}</p>`
                      : ''
                  }

                  <div class="flashcard-example">
                    <div>
                      ${
                        localState.hideExampleText
                          ? '<p class="flashcard-example__en" style="color:var(--color-text-subtle);">🎧 盲聽模式：例句字幕已隱藏，點擊右側喇叭聆聽後再點「顯示字幕」</p>'
                          : `
                            <p class="flashcard-example__en">${escapeHtml(currentWord.example)}</p>
                            <p class="flashcard-example__zh">${escapeHtml(currentWord.exampleZh)}</p>
                          `
                      }
                    </div>
                    <div class="accent-btn-group">
                      <button
                        type="button"
                        class="accent-mini-btn accent-btn--uk"
                        data-speak-example="${escapeHtml(currentWord.example)}"
                        data-accent="UK"
                        aria-label="英式朗讀例句"
                        title="英式朗讀例句"
                      >
                        UK 🔈
                      </button>
                      <button
                        type="button"
                        class="accent-mini-btn accent-btn--us"
                        data-speak-example="${escapeHtml(currentWord.example)}"
                        data-accent="US"
                        aria-label="美式朗讀例句"
                        title="美式朗讀例句"
                      >
                        US 🔈
                      </button>
                    </div>
                  </div>

                  <div class="shadowing-bar" data-no-flip>
                    <button
                      type="button"
                      id="btn-toggle-blind-ex"
                      class="pill-btn ${localState.hideExampleText ? 'pill-btn--rate' : 'pill-btn--ghost'} mistake-remove-btn"
                    >
                      ${localState.hideExampleText ? '👁️ 顯示例句字幕' : '🙈 盲聽例句'}
                    </button>
                    ${
                      isSpeechRecognitionSupported()
                        ? `
                          <button
                            type="button"
                            id="btn-fc-shadow-word"
                            class="pill-btn ${localState.isListening ? 'pill-btn--rate' : 'pill-btn--ghost'} mistake-remove-btn"
                          >
                            ${localState.isListening ? '🎙️ 停止錄音' : '🎤 跟讀單字'}
                          </button>
                          <button
                            type="button"
                            id="btn-fc-shadow-ex"
                            class="pill-btn pill-btn--ghost mistake-remove-btn"
                            ${localState.isListening ? 'disabled' : ''}
                          >
                            🗣️ 跟讀例句
                          </button>
                        `
                        : ''
                    }
                  </div>
                  ${renderShadowingResultHtml(localState.shadowResult)}
                  ${!isSpeechRecognitionSupported() ? `<div data-no-flip>${renderUnsupportedShadowingHintHtml()}</div>` : ''}

                  ${
                    Array.isArray(currentWord.collocations) && currentWord.collocations.length > 0
                      ? `<div class="dict-chip-list" style="justify-content:center;">${currentWord.collocations.map((c) => `<span class="pos-tag">${escapeHtml(c)}</span>`).join('')}</div>`
                      : ''
                  }
                </div>

                <div class="flashcard-hint">👆 再次點擊翻回正面</div>
              </section>
            </div>
          </div>

          <div class="flashcard-mark-row">
            <button
              type="button"
              id="btn-mark-review"
              class="mark-btn mark-btn--review ${currentStatus === 'review' ? 'is-selected' : ''}"
              aria-pressed="${currentStatus === 'review' ? 'true' : 'false'}"
            >
              <span>⭐</span>
              <span>${currentStatus === 'review' ? '已標記：需加強' : '需加強'}</span>
            </button>
            <button
              type="button"
              id="btn-mark-mastered"
              class="mark-btn mark-btn--mastered ${currentStatus === 'mastered' ? 'is-selected' : ''}"
              aria-pressed="${currentStatus === 'mastered' ? 'true' : 'false'}"
            >
              <span>✅</span>
              <span>${currentStatus === 'mastered' ? '已標記：已熟記' : '已熟記'}</span>
            </button>
          </div>

          <div class="flashcard-nav-row">
            <button
              type="button"
              id="btn-prev-card"
              class="flashcard-nav-btn"
              ${localState.currentIndex === 0 ? 'disabled' : ''}
            >
              ← 上一張
            </button>
            <button type="button" id="btn-flip-card" class="flashcard-flip-btn">
              🔄 翻面看例句
            </button>
            <button
              type="button"
              id="btn-next-card"
              class="flashcard-nav-btn"
              ${localState.currentIndex >= total - 1 ? 'disabled' : ''}
            >
              下一張 →
            </button>
          </div>
        </div>
      `
      : `
        <div class="empty-state">
          <div class="empty-state__icon" aria-hidden="true">🎉</div>
          <h3 class="empty-state__title">目前篩選條件沒有單字</h3>
          <p class="empty-state__desc">請切換其他狀態篩選或選擇不同單元來繼續練習。</p>
          <button type="button" id="btn-reset-filter" class="btn btn--primary">顯示本單元全部單字</button>
        </div>
      `;

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-back-hub" class="pill-btn pill-btn--ghost">← 回${escapeHtml(levelMeta.name)}總覽</button>
          <h1 class="subpage-title">🃏 ${escapeHtml(levelMeta.name)}・單字卡練習</h1>
        </div>
      </div>

      <section class="toolbar-card" aria-label="單字卡篩選與顯示控制">
        <div class="toolbar-row">
          <label for="fc-unit-select" class="sr-only">選擇主題單元</label>
          <select id="fc-unit-select" class="select-field">
            ${unitOptionsHtml}
          </select>
          <button
            type="button"
            id="btn-toggle-meaning"
            class="pill-btn ${localState.showFrontMeaning ? 'pill-btn--rate' : 'pill-btn--ghost'}"
          >
            ${localState.showFrontMeaning ? '👁️ 正面中文：顯示' : '🙈 正面中文：隱藏（自測）'}
          </button>
          <button
            type="button"
            id="btn-toggle-shuffle"
            class="pill-btn ${localState.shuffled ? 'pill-btn--rate' : 'pill-btn--ghost'}"
          >
            ${localState.shuffled ? '🔀 隨機順序中' : '📋 依序排列'}
          </button>
        </div>

        <div class="filter-pills" role="group" aria-label="熟練度篩選">
          <button type="button" class="filter-pill ${localState.statusFilter === 'all' ? 'is-active' : ''}" data-filter="all" aria-pressed="${localState.statusFilter === 'all' ? 'true' : 'false'}">
            全部（${counts.all}）
          </button>
          <button type="button" class="filter-pill ${localState.statusFilter === 'unmarked' ? 'is-active' : ''}" data-filter="unmarked" aria-pressed="${localState.statusFilter === 'unmarked' ? 'true' : 'false'}">
            未標記（${counts.unmarked}）
          </button>
          <button type="button" class="filter-pill ${localState.statusFilter === 'review' ? 'is-active' : ''}" data-filter="review" aria-pressed="${localState.statusFilter === 'review' ? 'true' : 'false'}">
            ⭐ 需加強（${counts.review}）
          </button>
          <button type="button" class="filter-pill ${localState.statusFilter === 'mastered' ? 'is-active' : ''}" data-filter="mastered" aria-pressed="${localState.statusFilter === 'mastered' ? 'true' : 'false'}">
            ✅ 已熟記（${counts.mastered}）
          </button>
        </div>
      </section>

      ${stageContentHtml}
    `;

    bindEvents();
  }

  function bindEvents() {
    const backBtn = container.querySelector('#btn-back-hub');
    if (backBtn) backBtn.addEventListener('click', onBackToHub);

    const unitSelect = container.querySelector('#fc-unit-select');
    if (unitSelect) {
      unitSelect.addEventListener('change', (e) => {
        localState.unit = e.target.value;
        rebuildDeck();
        render();
      });
    }

    const meaningBtn = container.querySelector('#btn-toggle-meaning');
    if (meaningBtn) {
      meaningBtn.addEventListener('click', () => {
        localState.showFrontMeaning = !localState.showFrontMeaning;
        render();
        onShowToast(
          localState.showFrontMeaning
            ? '已在單字卡正面顯示中文翻譯'
            : '已隱藏正面中文翻譯（翻面可看答案）'
        );
      });
    }

    const shuffleBtn = container.querySelector('#btn-toggle-shuffle');
    if (shuffleBtn) {
      shuffleBtn.addEventListener('click', () => {
        localState.shuffled = !localState.shuffled;
        rebuildDeck();
        render();
        onShowToast(localState.shuffled ? '已切換為隨機洗牌順序' : '已恢復單元原本順序');
      });
    }

    container.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.statusFilter = btn.getAttribute('data-filter');
        rebuildDeck();
        render();
      });
    });

    const resetFilterBtn = container.querySelector('#btn-reset-filter');
    if (resetFilterBtn) {
      resetFilterBtn.addEventListener('click', () => {
        localState.statusFilter = 'all';
        rebuildDeck();
        render();
      });
    }

    container.querySelectorAll('[data-speak-word]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        triggerSpeak(btn.getAttribute('data-speak-word'), btn.getAttribute('data-accent') || 'US');
      });
    });

    container.querySelectorAll('[data-speak-example]').forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        triggerSpeak(btn.getAttribute('data-speak-example'), btn.getAttribute('data-accent') || 'US');
      });
    });

    container.querySelector('#btn-toggle-blind-ex')?.addEventListener('click', (e) => {
      e.stopPropagation();
      localState.hideExampleText = !localState.hideExampleText;
      render();
      if (localState.hideExampleText && localState.deck[localState.currentIndex]) {
        triggerSpeak(localState.deck[localState.currentIndex].example, 'US');
      }
    });

    container.querySelector('#btn-fc-shadow-word')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const w = localState.deck[localState.currentIndex];
      if (w) startFlashcardShadowing(w.word);
    });

    container.querySelector('#btn-fc-shadow-ex')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const w = localState.deck[localState.currentIndex];
      if (w) startFlashcardShadowing(w.example);
    });

    const cardEl = container.querySelector('#flashcard-card');
    if (cardEl) {
      let touchStartX = 0;
      let touchStartY = 0;
      let swiped = false;

      cardEl.addEventListener(
        'touchstart',
        (e) => {
          if (e.touches.length !== 1) return;
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
          swiped = false;
        },
        { passive: true }
      );

      cardEl.addEventListener(
        'touchend',
        (e) => {
          if (e.changedTouches.length !== 1) return;
          const dx = e.changedTouches[0].clientX - touchStartX;
          const dy = e.changedTouches[0].clientY - touchStartY;
          if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            swiped = true;
            if (dx < 0) goStep(1);
            else goStep(-1);
          }
        },
        { passive: true }
      );

      cardEl.addEventListener('click', (e) => {
        if (e.target && e.target.closest('[data-no-flip], .shadowing-result')) {
          return;
        }
        if (swiped) {
          swiped = false;
          return;
        }
        flipCard();
      });

      cardEl.addEventListener('keydown', (e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          flipCard();
        }
      });
    }

    const markReviewBtn = container.querySelector('#btn-mark-review');
    if (markReviewBtn) {
      markReviewBtn.addEventListener('click', () => markCurrentWord('review'));
    }

    const markMasteredBtn = container.querySelector('#btn-mark-mastered');
    if (markMasteredBtn) {
      markMasteredBtn.addEventListener('click', () => markCurrentWord('mastered'));
    }

    const prevBtn = container.querySelector('#btn-prev-card');
    if (prevBtn) prevBtn.addEventListener('click', () => goStep(-1));

    const nextBtn = container.querySelector('#btn-next-card');
    if (nextBtn) nextBtn.addEventListener('click', () => goStep(1));

    const flipBtn = container.querySelector('#btn-flip-card');
    if (flipBtn) flipBtn.addEventListener('click', flipCard);
  }

  function handleKeydown(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goStep(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      goStep(1);
    } else if (e.key === ' ' && !['BUTTON', 'A'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      flipCard();
    }
  }

  window.addEventListener('keydown', handleKeydown);

  rebuildDeck();
  render();

  return {
    refreshRateUI() {
      const rateLabel = getRate() === 0.7 ? '慢速 0.7x' : '正常 1.0x';
      container.querySelectorAll('[data-rate-text]').forEach((el) => {
        el.textContent = rateLabel;
      });
    },
    destroy() {
      stopShadowingSession();
      window.removeEventListener('keydown', handleKeydown);
    },
  };
}

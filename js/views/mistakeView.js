import { SRS_QUALITY } from '../srs.js';
import {
  addMistake,
  getLevelMistakes,
  recordSrsOutcome,
  recordStudyActivity,
  removeMistake,
} from '../storage.js';
import { getRate, speakText } from '../speech.js';
import {
  buildBlankedSentenceHtml,
  buildChoices,
  buildWordHint,
  escapeHtml,
  getCefrBadgeHtml,
  shuffleArray,
} from '../utils.js';

export function mountMistakeView(
  container,
  { levelMeta, levelData, onBackToHub, onGoQuiz, onGoFlashcards, onShowToast }
) {
  const allWords = levelData.words;
  const wordById = new Map(allWords.map((w) => [w.id, w]));

  const localState = {
    phase: 'list', // 'list' | 'reviewing' | 'summary'
    mode: 'mc-read', // 'mc-read' | 'mc-listen' | 'fill'
    questions: [],
    currentIndex: 0,
    answered: false,
    isCorrect: false,
    selectedOptionId: null,
    userInput: '',
    hintShown: false,
    clearedCount: 0,
    stillWrongItems: [],
  };

  function getMistakeEntries() {
    const rawMap = getLevelMistakes(levelMeta.id);
    const entries = [];

    for (const [wordId, meta] of Object.entries(rawMap)) {
      const word = wordById.get(wordId);
      if (word) {
        entries.push({
          word,
          wrongCount: meta?.wrongCount || 1,
          lastWrongAt: meta?.lastWrongAt || '',
        });
      }
    }

    // 依最近答錯時間由新到舊排序
    entries.sort((a, b) => String(b.lastWrongAt).localeCompare(String(a.lastWrongAt)));
    return entries;
  }

  function triggerSpeak(text) {
    const result = speakText(text);
    if (!result.ok && result.reason === 'unsupported') {
      onShowToast('此瀏覽器不支援語音朗讀功能。');
    }
  }

  function startReview() {
    const entries = getMistakeEntries();
    if (entries.length === 0) {
      onShowToast('目前沒有待複習的錯題！');
      localState.phase = 'list';
      render();
      return;
    }

    const pool = shuffleArray(entries.map((entry) => entry.word));
    localState.questions = pool.map((word) => ({
      word,
      choices: localState.mode === 'fill' ? [] : buildChoices(word, allWords),
    }));

    localState.currentIndex = 0;
    localState.answered = false;
    localState.isCorrect = false;
    localState.selectedOptionId = null;
    localState.userInput = '';
    localState.hintShown = false;
    localState.clearedCount = 0;
    localState.stillWrongItems = [];
    localState.phase = 'reviewing';

    // 聽發音模式於同步點擊事件內朗讀第 1 題（相容 iOS Safari）
    if (localState.mode === 'mc-listen' && localState.questions[0]) {
      triggerSpeak(localState.questions[0].word.word);
    }

    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function recordOutcome(word, correct) {
    localState.answered = true;
    localState.isCorrect = correct;

    recordSrsOutcome(levelMeta.id, word.id, correct ? SRS_QUALITY.GOOD : SRS_QUALITY.AGAIN);
    recordStudyActivity(1);

    if (correct) {
      removeMistake(levelMeta.id, word.id);
      localState.clearedCount += 1;
    } else {
      addMistake(levelMeta.id, word.id);
      localState.stillWrongItems.push(word);
    }
  }

  function handleSelectChoice(wordId) {
    if (localState.answered) return;
    const currentQ = localState.questions[localState.currentIndex];
    if (!currentQ) return;

    localState.selectedOptionId = wordId;
    recordOutcome(currentQ.word, wordId === currentQ.word.id);
    render();
  }

  function handleSubmitFill(rawValue) {
    if (localState.answered) return;
    const currentQ = localState.questions[localState.currentIndex];
    if (!currentQ) return;

    const cleaned = String(rawValue || '').trim();
    if (!cleaned) {
      onShowToast('請輸入英文單字，或點擊「不會，看答案」。');
      container.querySelector('#mistake-fill-input')?.focus();
      return;
    }

    localState.userInput = cleaned;
    const isCorrect = cleaned.toLowerCase() === currentQ.word.word.trim().toLowerCase();
    recordOutcome(currentQ.word, isCorrect);
    render();
  }

  function handleGiveUpFill() {
    if (localState.answered) return;
    const currentQ = localState.questions[localState.currentIndex];
    if (!currentQ) return;

    localState.userInput = '（略過）';
    recordOutcome(currentQ.word, false);
    render();
  }

  function goNextQuestion() {
    if (localState.currentIndex + 1 >= localState.questions.length) {
      localState.phase = 'summary';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    localState.currentIndex += 1;
    localState.answered = false;
    localState.isCorrect = false;
    localState.selectedOptionId = null;
    localState.userInput = '';
    localState.hintShown = false;

    const nextQ = localState.questions[localState.currentIndex];
    if (localState.mode === 'mc-listen' && nextQ) {
      triggerSpeak(nextQ.word.word);
    }

    render();
  }

  function renderList() {
    const entries = getMistakeEntries();

    if (entries.length === 0) {
      container.innerHTML = `
        <div class="subpage-header">
          <div class="subpage-header__title-group">
            <button type="button" id="btn-back-hub" class="pill-btn pill-btn--ghost">← 回${escapeHtml(levelMeta.name)}總覽</button>
            <h1 class="subpage-title">🔁 ${escapeHtml(levelMeta.name)}・錯題複習</h1>
          </div>
        </div>

        <section class="empty-state">
          <div class="empty-state__icon" aria-hidden="true">🎉</div>
          <h2 class="empty-state__title">目前錯題本是空的！</h2>
          <p class="empty-state__desc">
            你在練習中答錯的單字會自動收錄到這裡。快去做幾題選擇或填空練習，測試看看自己的實力吧！
          </p>
          <div class="summary-actions">
            <button type="button" id="btn-go-quiz" class="btn btn--primary">✏️ 前往選擇與填空練習</button>
            <button type="button" id="btn-go-fc" class="btn btn--soft">🃏 複習單字卡</button>
          </div>
        </section>
      `;

      container.querySelector('#btn-back-hub')?.addEventListener('click', onBackToHub);
      container.querySelector('#btn-go-quiz')?.addEventListener('click', onGoQuiz);
      container.querySelector('#btn-go-fc')?.addEventListener('click', onGoFlashcards);
      return;
    }

    const listCardsHtml = entries
      .map(
        ({ word, wrongCount }) => `
        <article class="word-card mistake-item-card">
          <div class="word-card__header">
            <div>
              <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap; margin-bottom:0.35rem;">
                ${getCefrBadgeHtml(word.cefr)}
                <span class="word-card__unit" style="margin-bottom:0;">${escapeHtml(word.unit)}</span>
                <span class="status-badge status-badge--danger">答錯 ${wrongCount} 次</span>
              </div>
              <div class="word-card__word-row">
                <h3 class="word-card__word">${escapeHtml(word.word)}</h3>
                <span class="word-card__phonetic">${escapeHtml(word.phonetic)}</span>
              </div>
            </div>
            <button
              type="button"
              class="speak-icon-btn"
              data-speak="${escapeHtml(word.word)}"
              aria-label="朗讀單字 ${escapeHtml(word.word)}"
            >
              🔊
            </button>
          </div>

          <div class="word-card__meaning-row">
            <span class="pos-tag">${escapeHtml(word.pos)}</span>
            <strong>${escapeHtml(word.meaning)}</strong>
          </div>

          <div class="word-card__example-box">
            <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 0.5rem;">
              <div>
                <p class="word-card__example-en">${escapeHtml(word.example)}</p>
                <p class="word-card__example-zh">${escapeHtml(word.exampleZh)}</p>
              </div>
              <button
                type="button"
                class="speak-icon-btn"
                style="min-width:40px; min-height:40px; padding:0.35rem 0.55rem;"
                data-speak="${escapeHtml(word.example)}"
                aria-label="朗讀例句"
              >
                🔈
              </button>
            </div>
          </div>

          <div class="mistake-item-card__footer">
            <button
              type="button"
              class="pill-btn pill-btn--ghost mistake-remove-btn"
              data-remove-id="${escapeHtml(word.id)}"
              data-remove-word="${escapeHtml(word.word)}"
            >
              ✓ 我已記熟，移出錯題本
            </button>
          </div>
        </article>
      `
      )
      .join('');

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-back-hub" class="pill-btn pill-btn--ghost">← 回${escapeHtml(levelMeta.name)}總覽</button>
          <h1 class="subpage-title">🔁 ${escapeHtml(levelMeta.name)}・錯題複習</h1>
        </div>
        <span class="status-badge status-badge--danger">待複習：${entries.length} 題</span>
      </div>

      <section class="quiz-setup-card" style="margin-bottom: 1.5rem;">
        <div class="quiz-setup-section" style="margin-bottom: 1rem;">
          <h2 class="quiz-setup-label">選擇錯題複習方式（答對即自動移出錯題本）</h2>
          <div class="quiz-mode-grid">
            <button type="button" class="quiz-mode-option ${localState.mode === 'mc-read' ? 'is-selected' : ''}" data-review-mode="mc-read">
              <span class="quiz-mode-option__icon" aria-hidden="true">👀</span>
              <strong>看英文選中文</strong>
              <span>4 選 1 快速複習</span>
            </button>

            <button type="button" class="quiz-mode-option ${localState.mode === 'mc-listen' ? 'is-selected' : ''}" data-review-mode="mc-listen">
              <span class="quiz-mode-option__icon" aria-hidden="true">🎧</span>
              <strong>聽發音選中文</strong>
              <span>聽力強化複習</span>
            </button>

            <button type="button" class="quiz-mode-option ${localState.mode === 'fill' ? 'is-selected' : ''}" data-review-mode="fill">
              <span class="quiz-mode-option__icon" aria-hidden="true">⌨️</span>
              <strong>例句填空拼字</strong>
              <span>確實拼出正確單字</span>
            </button>
          </div>
        </div>

        <div class="quiz-setup-footer">
          <p class="section-hint">✅ 複習時答對會立刻從錯題本移除，答錯則保留繼續加強。</p>
          <button type="button" id="btn-start-review" class="btn btn--primary" style="min-width: 210px;">
            🚀 開始複習（${entries.length} 題）
          </button>
        </div>
      </section>

      <section aria-labelledby="mistake-list-heading">
        <div class="section-header">
          <h2 id="mistake-list-heading" class="section-title">錯題清單（${entries.length} 字）</h2>
          <span class="section-hint">依最近答錯時間排序</span>
        </div>

        <div class="word-preview-grid">
          ${listCardsHtml}
        </div>
      </section>
    `;

    container.querySelector('#btn-back-hub')?.addEventListener('click', onBackToHub);

    container.querySelectorAll('[data-review-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.mode = btn.getAttribute('data-review-mode');
        render();
      });
    });

    container.querySelector('#btn-start-review')?.addEventListener('click', startReview);

    container.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerSpeak(btn.getAttribute('data-speak'));
      });
    });

    container.querySelectorAll('[data-remove-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-remove-id');
        const word = btn.getAttribute('data-remove-word');
        removeMistake(levelMeta.id, id);
        onShowToast(`已將「${word}」移出錯題本！`);
        render();
      });
    });
  }

  function renderReviewing() {
    const q = localState.questions[localState.currentIndex];
    if (!q) return;

    const word = q.word;
    const total = localState.questions.length;
    const num = localState.currentIndex + 1;
    const progressPercent = Math.round((num / total) * 100);
    const rateLabel = getRate() === 0.7 ? '慢速 0.7x' : '正常 1.0x';
    const modeTitleMap = {
      'mc-read': '🔁 錯題複習｜看英文選中文',
      'mc-listen': '🔁 錯題複習｜聽發音選中文',
      fill: '🔁 錯題複習｜例句填空',
    };

    let promptHtml = '';
    let interactionHtml = '';

    if (localState.mode === 'mc-read') {
      promptHtml = `
        <div class="quiz-prompt">
          <span class="word-card__unit">${escapeHtml(word.unit)}</span>
          <div class="quiz-prompt__word">${escapeHtml(word.word)}</div>
          <div class="quiz-prompt__phonetic">${escapeHtml(word.phonetic)}</div>
          <button type="button" class="flashcard-speak-btn" data-speak="${escapeHtml(word.word)}">
            🔊 朗讀單字（<span data-rate-text>${rateLabel}</span>）
          </button>
        </div>
      `;
    } else if (localState.mode === 'mc-listen') {
      promptHtml = `
        <div class="quiz-prompt">
          <span class="word-card__unit">${escapeHtml(word.unit)}</span>
          ${
            localState.answered
              ? `
                <div class="quiz-prompt__word">${escapeHtml(word.word)}</div>
                <div class="quiz-prompt__phonetic">${escapeHtml(word.phonetic)}</div>
              `
              : `<div class="quiz-listen-title">請聆聽錯題發音，選出正確中文意思</div>`
          }
          <button type="button" class="btn btn--primary quiz-listen-btn" data-speak="${escapeHtml(word.word)}">
            🔊 ${localState.answered ? '再聽一次單字' : '播放題目發音'}（<span data-rate-text>${rateLabel}</span>）
          </button>
        </div>
      `;
    } else {
      const blankedHtml = buildBlankedSentenceHtml(word.example, word.word);
      const hintText = buildWordHint(word.word);

      promptHtml = `
        <div class="quiz-prompt quiz-prompt--fill">
          <span class="word-card__unit">${escapeHtml(word.unit)}</span>
          <div class="quiz-fill-meaning">
            <span class="pos-tag">${escapeHtml(word.pos)}</span>
            <strong>${escapeHtml(word.meaning)}</strong>
          </div>
          <div class="quiz-fill-sentence">
            <p class="quiz-fill-sentence__en">${blankedHtml}</p>
            <p class="quiz-fill-sentence__zh">${escapeHtml(word.exampleZh)}</p>
          </div>
          ${
            localState.hintShown
              ? `<div class="quiz-hint-box" role="status">💡 提示（首字母與字數）：<code>${escapeHtml(hintText)}</code>（共 ${word.word.replace(/[\s-]/g, '').length} 個字母）</div>`
              : ''
          }
        </div>
      `;
    }

    if (localState.mode === 'fill') {
      interactionHtml = `
        <form id="mistake-fill-form" class="fill-form" novalidate>
          <label for="mistake-fill-input" class="sr-only">輸入英文單字答案</label>
          <input
            id="mistake-fill-input"
            type="text"
            class="fill-input ${localState.answered ? (localState.isCorrect ? 'is-correct' : 'is-wrong') : ''}"
            placeholder="請輸入英文單字（不分大小寫）"
            value="${escapeHtml(localState.userInput === '（略過）' ? '' : localState.userInput)}"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
            inputmode="latin"
            ${localState.answered ? 'disabled' : ''}
          />

          ${
            localState.answered
              ? ''
              : `
                <div class="fill-actions">
                  <button type="button" id="btn-show-hint" class="btn btn--soft" ${localState.hintShown ? 'disabled' : ''}>
                    💡 ${localState.hintShown ? '已顯示提示' : '提示（首字母＋字數）'}
                  </button>
                  <button type="button" id="btn-give-up" class="pill-btn pill-btn--ghost">
                    不會，看答案
                  </button>
                  <button type="submit" class="btn btn--primary fill-submit-btn">
                    送出答案
                  </button>
                </div>
              `
          }
        </form>
      `;
    } else {
      const letters = ['A', 'B', 'C', 'D'];
      interactionHtml = `
        <div class="choice-grid" role="group" aria-label="四選一選項">
          ${q.choices
            .map((opt, idx) => {
              let stateClass = '';
              if (localState.answered) {
                if (opt.isCorrect) stateClass = 'is-correct';
                else if (opt.wordId === localState.selectedOptionId) stateClass = 'is-wrong';
              }
              return `
                <button
                  type="button"
                  class="choice-btn ${stateClass}"
                  data-choice-id="${escapeHtml(opt.wordId)}"
                  ${localState.answered ? 'disabled' : ''}
                >
                  <span class="choice-btn__letter">${letters[idx]}</span>
                  <span class="choice-btn__content">
                    <span class="pos-tag">${escapeHtml(opt.pos)}</span>
                    <span class="choice-btn__text">${escapeHtml(opt.meaning)}</span>
                  </span>
                </button>
              `;
            })
            .join('')}
        </div>
      `;
    }

    const feedbackHtml = localState.answered
      ? `
        <div class="quiz-feedback ${localState.isCorrect ? 'quiz-feedback--correct' : 'quiz-feedback--wrong'}" role="status" aria-live="polite">
          <div class="quiz-feedback__head">
            <strong>${localState.isCorrect ? `🎉 答對了！「${escapeHtml(word.word)}」已移出錯題本！` : '💡 還差一點，先保留在錯題本繼續加油！'}</strong>
            ${
              localState.isCorrect
                ? '<span class="status-badge status-badge--open">✅ 已移出錯題本</span>'
                : '<span class="status-badge status-badge--review">📌 保留於錯題本</span>'
            }
          </div>

          <div class="quiz-feedback__answer">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
              <div>
                <span class="quiz-feedback__word">${escapeHtml(word.word)}</span>
                <span class="word-card__phonetic">${escapeHtml(word.phonetic)}</span>
                <span class="pos-tag">${escapeHtml(word.pos)}</span>
                <strong>${escapeHtml(word.meaning)}</strong>
              </div>
              <button type="button" class="speak-icon-btn" data-speak="${escapeHtml(word.word)}" aria-label="朗讀單字">🔊</button>
            </div>

            <div class="quiz-feedback__example">
              <div>
                <p class="word-card__example-en">${escapeHtml(word.example)}</p>
                <p class="word-card__example-zh">${escapeHtml(word.exampleZh)}</p>
              </div>
              <button
                type="button"
                class="speak-icon-btn"
                style="min-width:40px; min-height:40px; padding:0.35rem 0.55rem;"
                data-speak="${escapeHtml(word.example)}"
                aria-label="朗讀例句"
              >
                🔈
              </button>
            </div>
          </div>

          <button type="button" id="btn-next-question" class="btn btn--primary" style="width: 100%; margin-top: 0.75rem;">
            ${num >= total ? '查看複習結果 →' : '下一題 →'}
          </button>
        </div>
      `
      : '';

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-exit-review" class="pill-btn pill-btn--ghost">← 回錯題清單</button>
          <h1 class="subpage-title">${modeTitleMap[localState.mode]}</h1>
        </div>
        <span class="status-badge status-badge--open">本次已移出：${localState.clearedCount}</span>
      </div>

      <div class="deck-progress">
        <div class="deck-progress__meta">
          <span>複習進度：第 ${num} / ${total} 題</span>
          <span>${progressPercent}%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${progressPercent}%;"></div>
        </div>
      </div>

      <section class="quiz-card">
        ${promptHtml}
        ${interactionHtml}
        ${feedbackHtml}
      </section>
    `;

    container.querySelector('#btn-exit-review')?.addEventListener('click', () => {
      localState.phase = 'list';
      render();
    });

    container.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerSpeak(btn.getAttribute('data-speak'));
      });
    });

    container.querySelectorAll('[data-choice-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleSelectChoice(btn.getAttribute('data-choice-id'));
      });
    });

    const fillForm = container.querySelector('#mistake-fill-form');
    if (fillForm) {
      fillForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const inputEl = container.querySelector('#mistake-fill-input');
        handleSubmitFill(inputEl ? inputEl.value : '');
      });
    }

    container.querySelector('#btn-show-hint')?.addEventListener('click', () => {
      localState.hintShown = true;
      const inputEl = container.querySelector('#mistake-fill-input');
      if (inputEl) localState.userInput = inputEl.value;
      render();
      container.querySelector('#mistake-fill-input')?.focus();
    });

    container.querySelector('#btn-give-up')?.addEventListener('click', handleGiveUpFill);
    container.querySelector('#btn-next-question')?.addEventListener('click', goNextQuestion);

    if (window.matchMedia('(pointer: fine)').matches) {
      if (localState.mode === 'fill' && !localState.answered) {
        container.querySelector('#mistake-fill-input')?.focus();
      } else if (localState.answered) {
        container.querySelector('#btn-next-question')?.focus({ preventScroll: true });
      }
    }
  }

  function renderSummary() {
    const remainingTotal = getMistakeEntries().length;
    const allCleared = remainingTotal === 0;

    container.innerHTML = `
      <section class="summary-card">
        <div class="summary-card__emoji" aria-hidden="true">${allCleared ? '🏆' : '👏'}</div>
        <h1 class="summary-card__title">${allCleared ? '恭喜清空錯題本！' : '錯題複習完成！'}</h1>
        <p class="summary-card__desc">
          ${
            allCleared
              ? '太厲害了！你已經成功克服所有錯題，繼續保持每天學習的好習慣！'
              : `本次成功移出 ${localState.clearedCount} 個錯題，剩餘 ${remainingTotal} 題可以馬上再複習一次。`
          }
        </p>

        <div class="summary-stats">
          <div class="stat-box">
            <div class="stat-box__label">本次已移出</div>
            <div class="stat-box__value stat-box__value--success">${localState.clearedCount}</div>
          </div>
          <div class="stat-box">
            <div class="stat-box__label">本次仍答錯</div>
            <div class="stat-box__value">${localState.stillWrongItems.length}</div>
          </div>
          <div class="stat-box">
            <div class="stat-box__label">錯題本剩餘</div>
            <div class="stat-box__value stat-box__value--danger">${remainingTotal}</div>
          </div>
        </div>

        <div class="summary-actions">
          ${
            remainingTotal > 0
              ? `<button type="button" id="btn-review-remaining" class="btn btn--primary">🔁 繼續複習剩餘錯題（${remainingTotal}）</button>`
              : `<button type="button" id="btn-more-quiz" class="btn btn--primary">✏️ 挑戰更多練習</button>`
          }
          <button type="button" id="btn-back-list" class="btn btn--soft">📋 返回錯題清單</button>
          <button type="button" id="btn-summary-hub" class="pill-btn pill-btn--ghost">← 回${escapeHtml(levelMeta.name)}總覽</button>
        </div>
      </section>
    `;

    container.querySelector('#btn-review-remaining')?.addEventListener('click', startReview);
    container.querySelector('#btn-more-quiz')?.addEventListener('click', onGoQuiz);
    container.querySelector('#btn-back-list')?.addEventListener('click', () => {
      localState.phase = 'list';
      render();
    });
    container.querySelector('#btn-summary-hub')?.addEventListener('click', onBackToHub);
  }

  function render() {
    if (localState.phase === 'list') renderList();
    else if (localState.phase === 'reviewing') renderReviewing();
    else renderSummary();
  }

  function handleMistakeKeydown(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (localState.phase !== 'reviewing') return;

    const activeTag = document.activeElement?.tagName;
    if (localState.answered) {
      if (e.key === 'Enter' && activeTag !== 'BUTTON') {
        e.preventDefault();
        goNextQuestion();
      }
      return;
    }

    if (localState.mode !== 'fill' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) {
      const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
      const idx = keyMap[String(e.key).toLowerCase()];
      const currentQ = localState.questions[localState.currentIndex];
      if (typeof idx === 'number' && currentQ?.choices?.[idx]) {
        e.preventDefault();
        handleSelectChoice(currentQ.choices[idx].wordId);
      }
    }
  }

  window.addEventListener('keydown', handleMistakeKeydown);

  render();

  return {
    refreshRateUI() {
      if (localState.phase === 'reviewing') {
        const rateLabel = getRate() === 0.7 ? '慢速 0.7x' : '正常 1.0x';
        container.querySelectorAll('[data-rate-text]').forEach((el) => {
          el.textContent = rateLabel;
        });
      }
    },
    destroy() {
      window.removeEventListener('keydown', handleMistakeKeydown);
    },
  };
}

import { SRS_QUALITY } from '../srs.js';
import {
  addMistake,
  getLevelMistakes,
  recordSrsOutcome,
  recordStudyActivity,
} from '../storage.js';
import { getRate, speakText } from '../speech.js';
import {
  buildBlankedSentenceHtml,
  buildChoices,
  buildWordHint,
  escapeHtml,
  shuffleArray,
} from '../utils.js';

export function mountQuizView(
  container,
  { levelMeta, levelData, initialUnit = 'ALL', onBackToHub, onGoMistakes, onShowToast }
) {
  const allWords = levelData.words;
  const units = levelData.units;
  const validWordIds = new Set(allWords.map((w) => w.id));

  const localState = {
    phase: 'setup', // 'setup' | 'playing' | 'summary'
    unit: initialUnit && units.includes(initialUnit) ? initialUnit : 'ALL',
    mode: 'mc-read', // 'mc-read' | 'mc-listen' | 'fill'
    questionCount: '10', // '5' | '10' | 'ALL'

    questions: [],
    currentIndex: 0,
    answered: false,
    isCorrect: false,
    selectedOptionId: null,
    userInput: '',
    hintShown: false,
    correctCount: 0,
    wrongItems: [],
  };

  function getScopeWords() {
    return localState.unit === 'ALL'
      ? allWords
      : allWords.filter((w) => w.unit === localState.unit);
  }

  function triggerSpeak(text) {
    const result = speakText(text);
    if (!result.ok && result.reason === 'unsupported') {
      onShowToast('此瀏覽器不支援語音朗讀功能。');
    }
  }

  function startQuiz() {
    const scopeWords = getScopeWords();
    if (scopeWords.length === 0) {
      onShowToast('目前選擇的範圍沒有題目。');
      return;
    }

    const pool = shuffleArray(scopeWords);
    const limit =
      localState.questionCount === 'ALL'
        ? pool.length
        : Math.min(Number(localState.questionCount) || 10, pool.length);

    localState.questions = pool.slice(0, limit).map((word) => ({
      word,
      choices: localState.mode === 'fill' ? [] : buildChoices(word, allWords),
    }));

    localState.currentIndex = 0;
    localState.answered = false;
    localState.isCorrect = false;
    localState.selectedOptionId = null;
    localState.userInput = '';
    localState.hintShown = false;
    localState.correctCount = 0;
    localState.wrongItems = [];
    localState.phase = 'playing';

    // 聽發音模式：在「開始測驗」的同步點擊事件內立即播放第 1 題發音（相容 iOS Safari）
    if (localState.mode === 'mc-listen' && localState.questions[0]) {
      triggerSpeak(localState.questions[0].word.word);
    }

    render();
  }

  function recordOutcome(word, correct) {
    localState.answered = true;
    localState.isCorrect = correct;

    recordSrsOutcome(levelMeta.id, word.id, correct ? SRS_QUALITY.GOOD : SRS_QUALITY.AGAIN);
    recordStudyActivity(1);

    if (correct) {
      localState.correctCount += 1;
    } else {
      addMistake(levelMeta.id, word.id);
      localState.wrongItems.push(word);
    }
  }

  function handleSelectChoice(wordId) {
    if (localState.answered) return;
    const currentQ = localState.questions[localState.currentIndex];
    if (!currentQ) return;

    localState.selectedOptionId = wordId;
    const isCorrect = wordId === currentQ.word.id;
    recordOutcome(currentQ.word, isCorrect);
    render();
  }

  function handleSubmitFill(rawValue) {
    if (localState.answered) return;
    const currentQ = localState.questions[localState.currentIndex];
    if (!currentQ) return;

    const cleaned = String(rawValue || '').trim();
    if (!cleaned) {
      onShowToast('請先輸入英文單字，或點擊「不會，看答案」。');
      const inputEl = container.querySelector('#fill-answer-input');
      if (inputEl) inputEl.focus();
      return;
    }

    localState.userInput = cleaned;
    const expected = currentQ.word.word.trim().toLowerCase();
    const isCorrect = cleaned.toLowerCase() === expected;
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

    // 聽發音模式：在點擊「下一題」的同步事件內播放下一題單字發音
    const nextQ = localState.questions[localState.currentIndex];
    if (localState.mode === 'mc-listen' && nextQ) {
      triggerSpeak(nextQ.word.word);
    }

    render();
  }

  function renderSetup() {
    const scopeWords = getScopeWords();
    const unitOptionsHtml = [
      `<option value="ALL" ${localState.unit === 'ALL' ? 'selected' : ''}>全部單元（${allWords.length} 字）</option>`,
      ...units.map((u) => {
        const count = allWords.filter((w) => w.unit === u).length;
        return `<option value="${escapeHtml(u)}" ${localState.unit === u ? 'selected' : ''}>${escapeHtml(u)}（${count} 字）</option>`;
      }),
    ].join('');

    const countOptions = [
      { value: '5', label: '5 題（快速練習）' },
      { value: '10', label: '10 題（標準練習）' },
      { value: 'ALL', label: `全部（${scopeWords.length} 題）` },
    ];

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-back-hub" class="pill-btn pill-btn--ghost">← 回${escapeHtml(levelMeta.name)}總覽</button>
          <h1 class="subpage-title">✏️ ${escapeHtml(levelMeta.name)}・選擇與填空練習</h1>
        </div>
      </div>

      <div class="quiz-setup-card">
        <div class="quiz-setup-section">
          <h2 class="quiz-setup-label">1. 選擇題型模式</h2>
          <div class="quiz-mode-grid">
            <button type="button" class="quiz-mode-option ${localState.mode === 'mc-read' ? 'is-selected' : ''}" data-quiz-mode="mc-read">
              <span class="quiz-mode-option__icon" aria-hidden="true">👀</span>
              <strong>看英文選中文</strong>
              <span>4 選 1 選擇題，附音標與朗讀</span>
            </button>

            <button type="button" class="quiz-mode-option ${localState.mode === 'mc-listen' ? 'is-selected' : ''}" data-quiz-mode="mc-listen">
              <span class="quiz-mode-option__icon" aria-hidden="true">🎧</span>
              <strong>聽發音選中文</strong>
              <span>純聽力 4 選 1，訓練聽辨能力</span>
            </button>

            <button type="button" class="quiz-mode-option ${localState.mode === 'fill' ? 'is-selected' : ''}" data-quiz-mode="fill">
              <span class="quiz-mode-option__icon" aria-hidden="true">⌨️</span>
              <strong>例句填空拼字</strong>
              <span>看中文與挖空例句拼出單字，附首字母提示</span>
            </button>
          </div>
        </div>

        <div class="quiz-setup-section">
          <label for="quiz-unit-select" class="quiz-setup-label">2. 選擇練習範圍</label>
          <select id="quiz-unit-select" class="select-field" style="width: 100%;">
            ${unitOptionsHtml}
          </select>
        </div>

        <div class="quiz-setup-section">
          <h2 class="quiz-setup-label">3. 選擇題數</h2>
          <div class="filter-pills">
            ${countOptions
              .map(
                (opt) => `
                <button
                  type="button"
                  class="filter-pill ${localState.questionCount === opt.value ? 'is-active' : ''}"
                  data-count="${opt.value}"
                >
                  ${escapeHtml(opt.label)}
                </button>
              `
              )
              .join('')}
          </div>
        </div>

        <div class="quiz-setup-footer">
          <p class="section-hint">📌 答錯的題目會自動收進「錯題本」，方便集中複習。</p>
          <button type="button" id="btn-start-quiz" class="btn btn--primary" style="min-width: 180px;">
            開始練習 →
          </button>
        </div>
      </div>
    `;

    container.querySelector('#btn-back-hub')?.addEventListener('click', onBackToHub);

    container.querySelectorAll('[data-quiz-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.mode = btn.getAttribute('data-quiz-mode');
        render();
      });
    });

    container.querySelector('#quiz-unit-select')?.addEventListener('change', (e) => {
      localState.unit = e.target.value;
      render();
    });

    container.querySelectorAll('[data-count]').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.questionCount = btn.getAttribute('data-count');
        render();
      });
    });

    container.querySelector('#btn-start-quiz')?.addEventListener('click', startQuiz);
  }

  function renderPlaying() {
    const q = localState.questions[localState.currentIndex];
    if (!q) return;

    const word = q.word;
    const total = localState.questions.length;
    const num = localState.currentIndex + 1;
    const progressPercent = Math.round((num / total) * 100);
    const rateLabel = getRate() === 0.7 ? '慢速 0.7x' : '正常 1.0x';
    const modeTitleMap = {
      'mc-read': '👀 看英文選中文',
      'mc-listen': '🎧 聽發音選中文',
      fill: '⌨️ 例句填空拼字',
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
              : `
                <div class="quiz-listen-title">請仔細聆聽發音，選出正確的中文意思</div>
              `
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
        <form id="fill-quiz-form" class="fill-form" novalidate>
          <label for="fill-answer-input" class="sr-only">輸入英文單字答案</label>
          <input
            id="fill-answer-input"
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
            <strong>${localState.isCorrect ? '🎉 答對了！太棒了！' : '💡 答錯囉，再記一次！'}</strong>
            ${localState.isCorrect ? '' : '<span class="status-badge status-badge--review">📌 已加入錯題本</span>'}
          </div>

          <div class="quiz-feedback__answer">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
              <div>
                <span class="quiz-feedback__word">${escapeHtml(word.word)}</span>
                <span class="word-card__phonetic">${escapeHtml(word.phonetic)}</span>
                <span class="pos-tag">${escapeHtml(word.pos)}</span>
                <strong>${escapeHtml(word.meaning)}</strong>
              </div>
              <button type="button" class="speak-icon-btn" data-speak="${escapeHtml(word.word)}" aria-label="朗讀正確單字">🔊</button>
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
            ${num >= total ? '查看練習成績 →' : '下一題 →'}
          </button>
        </div>
      `
      : '';

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-exit-quiz" class="pill-btn pill-btn--ghost">← 結束練習</button>
          <h1 class="subpage-title">${modeTitleMap[localState.mode]}</h1>
        </div>
        <span class="status-badge status-badge--open">已答對：${localState.correctCount}</span>
      </div>

      <div class="deck-progress">
        <div class="deck-progress__meta">
          <span>第 ${num} / ${total} 題</span>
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

    container.querySelector('#btn-exit-quiz')?.addEventListener('click', () => {
      localState.phase = 'setup';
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

    const fillForm = container.querySelector('#fill-quiz-form');
    if (fillForm) {
      fillForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const inputEl = container.querySelector('#fill-answer-input');
        handleSubmitFill(inputEl ? inputEl.value : '');
      });
    }

    container.querySelector('#btn-show-hint')?.addEventListener('click', () => {
      localState.hintShown = true;
      const inputEl = container.querySelector('#fill-answer-input');
      if (inputEl) localState.userInput = inputEl.value;
      render();
      container.querySelector('#fill-answer-input')?.focus();
    });

    container.querySelector('#btn-give-up')?.addEventListener('click', handleGiveUpFill);
    container.querySelector('#btn-next-question')?.addEventListener('click', goNextQuestion);

    // 填空題未作答時自動聚焦輸入框；作答後聚焦「下一題」（僅桌機，避免手機跳鍵盤）
    if (window.matchMedia('(pointer: fine)').matches) {
      if (localState.mode === 'fill' && !localState.answered) {
        container.querySelector('#fill-answer-input')?.focus();
      } else if (localState.answered) {
        container.querySelector('#btn-next-question')?.focus({ preventScroll: true });
      }
    }
  }

  function renderSummary() {
    const total = localState.questions.length;
    const accuracy = total > 0 ? Math.round((localState.correctCount / total) * 100) : 0;
    const totalMistakesCount = Object.keys(getLevelMistakes(levelMeta.id)).filter((id) =>
      validWordIds.has(id)
    ).length;

    let headline = '繼續加油，多練習幾次就會熟記！';
    let emoji = '💪';
    if (accuracy === 100) {
      headline = '滿分全對！你已經完全掌握這些單字了！';
      emoji = '🏆';
    } else if (accuracy >= 80) {
      headline = '表現很棒！離滿分只差一點點！';
      emoji = '🌟';
    }

    const wrongListHtml =
      localState.wrongItems.length > 0
        ? `
          <div class="summary-wrong-section">
            <h2 class="section-title" style="margin-bottom: 0.75rem;">本次答錯單字（已自動收錄至錯題本）</h2>
            <div class="summary-wrong-list">
              ${localState.wrongItems
                .map(
                  (w) => `
                  <div class="summary-wrong-item">
                    <div>
                      <div class="word-card__word-row">
                        <strong>${escapeHtml(w.word)}</strong>
                        <span class="word-card__phonetic">${escapeHtml(w.phonetic)}</span>
                      </div>
                      <div class="word-card__meaning-row" style="font-size:0.92rem;">
                        <span class="pos-tag">${escapeHtml(w.pos)}</span>
                        <span>${escapeHtml(w.meaning)}</span>
                      </div>
                    </div>
                    <button type="button" class="speak-icon-btn" data-speak="${escapeHtml(w.word)}" aria-label="朗讀 ${escapeHtml(w.word)}">🔊</button>
                  </div>
                `
                )
                .join('')}
            </div>
          </div>
        `
        : '';

    container.innerHTML = `
      <section class="summary-card">
        <div class="summary-card__emoji" aria-hidden="true">${emoji}</div>
        <h1 class="summary-card__title">練習完成！</h1>
        <p class="summary-card__desc">${headline}</p>

        <div class="summary-stats">
          <div class="stat-box">
            <div class="stat-box__label">答對題數</div>
            <div class="stat-box__value stat-box__value--success">${localState.correctCount} / ${total}</div>
          </div>
          <div class="stat-box">
            <div class="stat-box__label">正確率</div>
            <div class="stat-box__value stat-box__value--primary">${accuracy}%</div>
          </div>
          <div class="stat-box">
            <div class="stat-box__label">目前錯題本總數</div>
            <div class="stat-box__value stat-box__value--danger">${totalMistakesCount}</div>
          </div>
        </div>

        ${wrongListHtml}

        <div class="summary-actions">
          <button type="button" id="btn-retry-same" class="btn btn--primary">再練一次</button>
          <button type="button" id="btn-change-mode" class="btn btn--soft">切換題型／單元</button>
          ${
            totalMistakesCount > 0
              ? `<button type="button" id="btn-go-mistakes" class="pill-btn pill-btn--ghost">🔁 前往錯題複習（${totalMistakesCount}）</button>`
              : ''
          }
          <button type="button" id="btn-summary-hub" class="pill-btn pill-btn--ghost">← 回${escapeHtml(levelMeta.name)}總覽</button>
        </div>
      </section>
    `;

    container.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', () => triggerSpeak(btn.getAttribute('data-speak')));
    });

    container.querySelector('#btn-retry-same')?.addEventListener('click', startQuiz);
    container.querySelector('#btn-change-mode')?.addEventListener('click', () => {
      localState.phase = 'setup';
      render();
    });
    container.querySelector('#btn-go-mistakes')?.addEventListener('click', onGoMistakes);
    container.querySelector('#btn-summary-hub')?.addEventListener('click', onBackToHub);
  }

  function render() {
    if (localState.phase === 'setup') renderSetup();
    else if (localState.phase === 'playing') renderPlaying();
    else renderSummary();
  }

  function handleQuizKeydown(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (localState.phase !== 'playing') return;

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

  window.addEventListener('keydown', handleQuizKeydown);

  render();

  return {
    refreshRateUI() {
      if (localState.phase === 'playing') {
        const rateLabel = getRate() === 0.7 ? '慢速 0.7x' : '正常 1.0x';
        container.querySelectorAll('[data-rate-text]').forEach((el) => {
          el.textContent = rateLabel;
        });
      }
    },
    destroy() {
      window.removeEventListener('keydown', handleQuizKeydown);
    },
  };
}

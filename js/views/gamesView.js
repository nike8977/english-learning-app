import { SRS_QUALITY } from '../srs.js';
import {
  addMistake,
  getGameHighScores,
  recordSrsOutcome,
  recordStudyActivity,
  saveGameHighScore,
} from '../storage.js';
import { getRate, speakText } from '../speech.js';
import {
  buildWordHint,
  escapeHtml,
  getCefrBadgeHtml,
  shuffleArray,
} from '../utils.js';

function estimateCefrFromAccuracy(correct, total, levelScope) {
  if (levelScope !== 'ALL') return null;
  const ratio = total > 0 ? correct / total : 0;
  if (ratio >= 0.95) return 'C2（精通級）';
  if (ratio >= 0.85) return 'C1（高階進階）';
  if (ratio >= 0.7) return 'B2（中高級）';
  if (ratio >= 0.55) return 'B1（中級）';
  if (ratio >= 0.35) return 'A2（基礎級）';
  return 'A1（入門級）';
}

export function mountGamesView(
  container,
  { allEntries, levels, autoStartGame = null, onBackHome, onShowToast }
) {
  const localState = {
    phase: 'hub', // 'hub' | 'playing' | 'summary'
    gameType: 'vocab-test', // 'vocab-test' | 'spell-it' | 'scramble'
    levelScope: 'ALL',
    questions: [],
    currentIndex: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    correctCount: 0,
    answered: false,
    isCorrect: false,
    selectedChoiceId: null,
    spellInput: '',
    hintLevel: 0,
    // 字母重組專用
    scrambleTiles: [],
    pickedTileIndices: [],
    wrongEntries: [],
    isNewRecord: false,
    bestScore: 0,
  };

  function getScopeEntries() {
    if (localState.levelScope === 'ALL') return allEntries;
    return allEntries.filter((e) => e.levelMeta.id === localState.levelScope);
  }

  function triggerSpeak(text, accent = 'US') {
    const res = speakText(text, { accent });
    if (!res.ok && res.reason === 'unsupported') {
      onShowToast('此瀏覽器不支援語音朗讀功能。');
    }
  }

  function setupScrambleForCurrent() {
    const q = localState.questions[localState.currentIndex];
    if (!q) return;
    const letters = Array.from(q.entry.word.word.toLowerCase());
    let shuffled = shuffleArray(letters.map((ch, idx) => ({ ch, origIdx: idx })));
    if (letters.length > 2 && shuffled.map((t) => t.ch).join('') === letters.join('')) {
      shuffled = [...shuffled.slice(1), shuffled[0]];
    }
    localState.scrambleTiles = shuffled;
    localState.pickedTileIndices = [];
  }

  function startGame(gameType) {
    localState.gameType = gameType;
    const scope = getScopeEntries();
    if (scope.length < 4) {
      onShowToast('此範圍單字數不足，請切換其他級別。');
      return;
    }

    let pickedEntries = [];
    if (gameType === 'vocab-test' && localState.levelScope === 'ALL') {
      // 韋氏風格漸進難度：依 A1/A2 -> B1/B2 -> C1/C2 循序挑出 10 題
      const tiers = [['A1'], ['A2'], ['B1'], ['B2'], ['C1', 'C2']];
      for (const codes of tiers) {
        const pool = shuffleArray(scope.filter((e) => codes.includes(e.word.cefr)));
        pickedEntries.push(...pool.slice(0, 2));
      }
      if (pickedEntries.length < 10) {
        const used = new Set(pickedEntries.map((e) => e.word.id));
        pickedEntries.push(
          ...shuffleArray(scope.filter((e) => !used.has(e.word.id))).slice(
            0,
            10 - pickedEntries.length
          )
        );
      }
    } else if (gameType === 'scramble') {
      // 字母重組優先挑 3~10 個純英文字母的單字，手機觸控最順手
      const cleanPool = scope.filter((e) => /^[a-zA-Z]{3,10}$/.test(e.word.word));
      pickedEntries = shuffleArray(cleanPool.length >= 8 ? cleanPool : scope).slice(0, 8);
    } else {
      pickedEntries = shuffleArray(scope).slice(0, 10);
    }

    localState.questions = pickedEntries.map((entry) => {
      const isEligibleDistractor = (item) =>
        item.word.id !== entry.word.id &&
        item.word.word.toLowerCase() !== entry.word.word.toLowerCase() &&
        item.word.meaning !== entry.word.meaning;

      const sameCefrInScope = shuffleArray(
        scope.filter(
          (item) => item.word.cefr === entry.word.cefr && isEligibleDistractor(item)
        )
      );
      const distractors = [...sameCefrInScope.slice(0, 3)];

      if (distractors.length < 3) {
        const usedIds = new Set(distractors.map((d) => d.word.id));
        const fallbackPool = shuffleArray(
          scope.filter((item) => !usedIds.has(item.word.id) && isEligibleDistractor(item))
        );
        distractors.push(...fallbackPool.slice(0, 3 - distractors.length));
      }

      if (distractors.length < 3) {
        const usedIds = new Set(distractors.map((d) => d.word.id));
        const globalPool = shuffleArray(
          allEntries.filter((item) => !usedIds.has(item.word.id) && isEligibleDistractor(item))
        );
        distractors.push(...globalPool.slice(0, 3 - distractors.length));
      }

      const choices = shuffleArray([entry, ...distractors]).map((item) => ({
        wordId: item.word.id,
        word: item.word.word,
        meaning: item.word.meaning,
        pos: item.word.pos,
        isCorrect: item.word.id === entry.word.id,
      }));

      return { entry, choices };
    });

    localState.currentIndex = 0;
    localState.score = 0;
    localState.combo = 0;
    localState.maxCombo = 0;
    localState.correctCount = 0;
    localState.answered = false;
    localState.isCorrect = false;
    localState.selectedChoiceId = null;
    localState.spellInput = '';
    localState.hintLevel = 0;
    localState.wrongEntries = [];
    localState.phase = 'playing';

    if (gameType === 'scramble') {
      setupScrambleForCurrent();
    }

    // Spell It：於同步點擊事件內立即播放第一題發音（相容手機與 iOS Safari）
    if (gameType === 'spell-it' && localState.questions[0]) {
      triggerSpeak(localState.questions[0].entry.word.word, 'US');
    }

    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function applyOutcome(entry, isCorrect, penalty = 0) {
    localState.answered = true;
    localState.isCorrect = isCorrect;

    recordSrsOutcome(
      entry.levelMeta.id,
      entry.word.id,
      isCorrect ? SRS_QUALITY.GOOD : SRS_QUALITY.AGAIN
    );
    recordStudyActivity(1);

    if (isCorrect) {
      localState.correctCount += 1;
      localState.combo += 1;
      localState.maxCombo = Math.max(localState.maxCombo, localState.combo);
      const comboBonus = Math.min((localState.combo - 1) * 20, 100);
      const gained = Math.max(50, 100 + comboBonus - penalty);
      localState.score += gained;
    } else {
      localState.combo = 0;
      addMistake(entry.levelMeta.id, entry.word.id);
      localState.wrongEntries.push(entry);
    }
  }

  function goNext() {
    if (localState.currentIndex + 1 >= localState.questions.length) {
      const scoreRes = saveGameHighScore(localState.gameType, localState.score);
      localState.bestScore = scoreRes.best;
      localState.isNewRecord = scoreRes.isNewRecord;
      localState.phase = 'summary';
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    localState.currentIndex += 1;
    localState.answered = false;
    localState.isCorrect = false;
    localState.selectedChoiceId = null;
    localState.spellInput = '';
    localState.hintLevel = 0;

    if (localState.gameType === 'scramble') {
      setupScrambleForCurrent();
    }

    if (localState.gameType === 'spell-it' && localState.questions[localState.currentIndex]) {
      triggerSpeak(localState.questions[localState.currentIndex].entry.word.word, 'US');
    }

    render();
  }

  function renderHub() {
    const scores = getGameHighScores();
    const enabledLevels = levels.filter((l) => l.enabled);
    const scopeOptionsHtml = [
      `<option value="ALL" ${localState.levelScope === 'ALL' ? 'selected' : ''}>全站 ${enabledLevels.length} 級混合（A1–C2・${allEntries.length} 字）</option>`,
      ...enabledLevels.map((l) => {
          const count = allEntries.filter((e) => e.levelMeta.id === l.id).length;
          return `<option value="${escapeHtml(l.id)}" ${localState.levelScope === l.id ? 'selected' : ''}>${escapeHtml(l.icon || '')} ${escapeHtml(l.name)}（${count} 字）</option>`;
        }),
    ].join('');

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-games-home" class="pill-btn pill-btn--ghost">← 回首頁</button>
          <h1 class="subpage-title">🎮 文字挑戰館</h1>
        </div>
      </div>

      <section class="hero-banner" style="margin-bottom: 1.25rem;">
        <span class="hero-banner__eyebrow">互動詞彙測驗・聽音拼字・觸控組字</span>
        <h2 class="hero-banner__title">用連擊與互動遊戲把單字刻進長期記憶</h2>
        <p class="hero-banner__desc">
          挑戰三款經典文字遊戲，記錄個人最高分；答錯的單字會自動收進錯題本與今日間隔複習排程。
        </p>
      </section>

      <section class="toolbar-card">
        <div class="toolbar-row">
          <label for="games-scope-select" style="font-weight:800;">🎯 選擇挑戰題庫範圍：</label>
          <select id="games-scope-select" class="select-field">
            ${scopeOptionsHtml}
          </select>
        </div>
      </section>

      <div class="mode-grid">
        <button type="button" class="mode-card mode-card--active" data-start-game="vocab-test">
          <div>
            <div class="mode-card__head">
              <span class="mode-card__icon" aria-hidden="true">⚡</span>
              <span class="status-badge status-badge--info">最高分：${scores['vocab-test'] || 0}</span>
            </div>
            <h3 class="mode-card__title">詞彙力測驗（Test Your Vocab）</h3>
            <p class="mode-card__desc">10 題由淺入深（A1→C2）連擊挑戰，完賽即估測你的 CEFR 詞彙實力。</p>
          </div>
          <div class="mode-card__cta">
            <span>立即挑戰</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>

        <button type="button" class="mode-card mode-card--active" data-start-game="spell-it">
          <div>
            <div class="mode-card__head">
              <span class="mode-card__icon" aria-hidden="true">🎧</span>
              <span class="status-badge status-badge--info">最高分：${scores['spell-it'] || 0}</span>
            </div>
            <h3 class="mode-card__title">聽音拼字王（Spell It!）</h3>
            <p class="mode-card__desc">純聽 UK／US 發音拼出正確單字，支援音節與繁中提示，訓練聽音拼字力。</p>
          </div>
          <div class="mode-card__cta">
            <span>開始聽音拼字</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>

        <button type="button" class="mode-card mode-card--active" data-start-game="scramble">
          <div>
            <div class="mode-card__head">
              <span class="mode-card__icon" aria-hidden="true">🧩</span>
              <span class="status-badge status-badge--info">最高分：${scores.scramble || 0}</span>
            </div>
            <h3 class="mode-card__title">字母重組（Word Scramble）</h3>
            <p class="mode-card__desc">免打字超適合手機！點選打散的字母方塊依序組出正確英文單字。</p>
          </div>
          <div class="mode-card__cta">
            <span>開始字母拼詞</span>
            <span aria-hidden="true">→</span>
          </div>
        </button>
      </div>
    `;

    container.querySelector('#btn-games-home')?.addEventListener('click', onBackHome);
    container.querySelector('#games-scope-select')?.addEventListener('change', (e) => {
      localState.levelScope = e.target.value;
    });
    container.querySelectorAll('[data-start-game]').forEach((btn) => {
      btn.addEventListener('click', () => startGame(btn.getAttribute('data-start-game')));
    });
  }

  function renderPlaying() {
    const q = localState.questions[localState.currentIndex];
    if (!q) return;

    const { entry, choices } = q;
    const word = entry.word;
    const total = localState.questions.length;
    const num = localState.currentIndex + 1;
    const percent = Math.round((num / total) * 100);
    const rateLabel = getRate() === 0.7 ? '0.7x' : '1.0x';

    const titleMap = {
      'vocab-test': '⚡ 詞彙力測驗',
      'spell-it': '🎧 聽音拼字王',
      scramble: '🧩 字母重組',
    };

    let bodyHtml = '';

    if (localState.gameType === 'vocab-test') {
      const letters = ['A', 'B', 'C', 'D'];
      bodyHtml = `
        <div class="quiz-prompt">
          <div style="display:flex; gap:0.45rem; align-items:center; flex-wrap:wrap; justify-content:center;">
            ${getCefrBadgeHtml(word.cefr)}
            <span class="status-badge status-badge--info">${escapeHtml(entry.levelMeta.name)}</span>
          </div>
          <div class="quiz-prompt__word">${escapeHtml(word.word)}</div>
          <div class="quiz-prompt__phonetic">${escapeHtml(word.phonetic)}</div>
          <div class="accent-btn-group">
            <button type="button" class="accent-btn accent-btn--uk" data-speak="${escapeHtml(word.word)}" data-accent="UK">UK 🔊</button>
            <button type="button" class="accent-btn accent-btn--us" data-speak="${escapeHtml(word.word)}" data-accent="US">US 🔊</button>
          </div>
        </div>

        <div class="choice-grid">
          ${choices
            .map((opt, idx) => {
              let cls = '';
              if (localState.answered) {
                if (opt.isCorrect) cls = 'is-correct';
                else if (opt.wordId === localState.selectedChoiceId) cls = 'is-wrong';
              }
              return `
                <button type="button" class="choice-btn ${cls}" data-choice-id="${escapeHtml(opt.wordId)}" ${localState.answered ? 'disabled' : ''}>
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
    } else if (localState.gameType === 'spell-it') {
      const firstLetterHint = buildWordHint(word.word);
      bodyHtml = `
        <div class="quiz-prompt">
          <div style="display:flex; gap:0.45rem; align-items:center; flex-wrap:wrap; justify-content:center;">
            ${getCefrBadgeHtml(word.cefr)}
            <span class="pos-tag">${escapeHtml(word.pos)}</span>
            <span class="section-hint">共 ${word.word.replace(/[\s-]/g, '').length} 個字母</span>
          </div>
          <div class="quiz-listen-title">聽發音拼出正確英文單字（語速 <span data-rate-text>${rateLabel}</span>）</div>
          <div class="accent-btn-group">
            <button type="button" class="btn btn--primary" style="border-radius:999px;" data-speak="${escapeHtml(word.word)}" data-accent="US">US 🔊 美式發音</button>
            <button type="button" class="accent-btn accent-btn--uk" style="min-height:46px; padding:0.5rem 1.1rem;" data-speak="${escapeHtml(word.word)}" data-accent="UK">UK 🔊 英式發音</button>
          </div>
          ${
            localState.hintLevel >= 1
              ? `<div class="quiz-hint-box">💡 中文意思：<strong>${escapeHtml(word.meaning)}</strong>${word.definitionEn ? `（${escapeHtml(word.definitionEn)}）` : ''}</div>`
              : ''
          }
          ${
            localState.hintLevel >= 2
              ? `<div class="quiz-hint-box">🔤 首字母提示：<code>${escapeHtml(firstLetterHint)}</code></div>`
              : ''
          }
        </div>

        <form id="game-spell-form" class="fill-form" novalidate>
          <input
            id="game-spell-input"
            type="text"
            class="fill-input ${localState.answered ? (localState.isCorrect ? 'is-correct' : 'is-wrong') : ''}"
            placeholder="請輸入聽到的英文單字"
            value="${escapeHtml(localState.spellInput)}"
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
                  <button type="button" id="btn-spell-hint" class="btn btn--soft" ${localState.hintLevel >= 2 ? 'disabled' : ''}>
                    💡 ${localState.hintLevel === 0 ? '看中文提示（-15分）' : localState.hintLevel === 1 ? '看首字母（-15分）' : '已全開提示'}
                  </button>
                  <button type="button" id="btn-spell-skip" class="pill-btn pill-btn--ghost">看答案</button>
                  <button type="submit" class="btn btn--primary fill-submit-btn">送出拼字</button>
                </div>
              `
          }
        </form>
      `;
    } else {
      // Word Scramble（觸控字母方塊重組）
      const targetLen = word.word.length;
      const slotsHtml = Array.from({ length: targetLen })
        .map((_, idx) => {
          const tileIdx = localState.pickedTileIndices[idx];
          if (typeof tileIdx === 'number') {
            const ch = localState.scrambleTiles[tileIdx].ch;
            return `<button type="button" class="scramble-slot is-filled" data-unpick-pos="${idx}" ${localState.answered ? 'disabled' : ''}>${escapeHtml(ch)}</button>`;
          }
          return `<span class="scramble-slot"></span>`;
        })
        .join('');

      const tilesHtml = localState.scrambleTiles
        .map((tile, tIdx) => {
          const used = localState.pickedTileIndices.includes(tIdx);
          return `<button type="button" class="scramble-tile ${used ? 'is-used' : ''}" data-pick-tile="${tIdx}" ${used || localState.answered ? 'disabled' : ''}>${escapeHtml(tile.ch)}</button>`;
        })
        .join('');

      bodyHtml = `
        <div class="quiz-prompt">
          <div style="display:flex; gap:0.45rem; align-items:center; flex-wrap:wrap; justify-content:center;">
            ${getCefrBadgeHtml(word.cefr)}
            <span class="pos-tag">${escapeHtml(word.pos)}</span>
            <span class="status-badge status-badge--info">${escapeHtml(entry.levelMeta.name)}</span>
          </div>
          <div class="quiz-fill-meaning"><strong>${escapeHtml(word.meaning)}</strong></div>
          ${word.definitionEn ? `<p class="wotd-card__def-en">${escapeHtml(word.definitionEn)}</p>` : ''}
          <button type="button" class="accent-btn accent-btn--us" data-speak="${escapeHtml(word.word)}" data-accent="US">🔊 聽發音提示</button>
        </div>

        <div class="scramble-slots" aria-label="已選取字母順序">${slotsHtml}</div>
        <div class="scramble-tiles" aria-label="可點選的打散字母">${tilesHtml}</div>

        ${
          localState.answered
            ? ''
            : `
              <div class="fill-actions" style="margin-top: 1rem;">
                <button type="button" id="btn-scramble-clear" class="pill-btn pill-btn--ghost">↩️ 清除重排</button>
                <button type="button" id="btn-scramble-hint" class="btn btn--soft">💡 幫填下一字</button>
                <button type="button" id="btn-scramble-skip" class="pill-btn pill-btn--ghost">看答案</button>
              </div>
            `
        }
      `;
    }

    const feedbackHtml = localState.answered
      ? `
        <div class="quiz-feedback ${localState.isCorrect ? 'quiz-feedback--correct' : 'quiz-feedback--wrong'}" role="status">
          <div class="quiz-feedback__head">
            <strong>${localState.isCorrect ? `🎉 答對了！連擊 ×${localState.combo}` : '💡 答錯囉，已收錄至錯題本'}</strong>
            ${word.syllables ? `<span class="dict-syllables">${escapeHtml(word.syllables)}</span>` : ''}
          </div>
          <div class="quiz-feedback__answer">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
              <div>
                <span class="quiz-feedback__word">${escapeHtml(word.word)}</span>
                <span class="word-card__phonetic">${escapeHtml(word.phonetic)}</span>
                <span class="pos-tag">${escapeHtml(word.pos)}</span>
                <strong>${escapeHtml(word.meaning)}</strong>
              </div>
              <button type="button" class="accent-mini-btn accent-btn--us" data-speak="${escapeHtml(word.word)}" data-accent="US">US 🔊</button>
            </div>
            <p class="word-card__example-en" style="margin-top:0.25rem;">${escapeHtml(word.example)}</p>
            <p class="word-card__example-zh">${escapeHtml(word.exampleZh)}</p>
          </div>
          <button type="button" id="btn-game-next" class="btn btn--primary" style="width:100%; margin-top:0.75rem;">
            ${num >= total ? '查看挑戰成績 →' : '下一題 →'}
          </button>
        </div>
      `
      : '';

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-exit-game" class="pill-btn pill-btn--ghost">← 結束挑戰</button>
          <h1 class="subpage-title">${titleMap[localState.gameType]}</h1>
        </div>
        <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
          <span class="status-badge status-badge--info">分數：${localState.score}</span>
          <span class="status-badge status-badge--review">🔥 連擊 ×${localState.combo}</span>
        </div>
      </div>

      <div class="deck-progress">
        <div class="deck-progress__meta">
          <span>第 ${num} / ${total} 題</span>
          <span>${percent}%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${percent}%;"></div>
        </div>
      </div>

      <section class="quiz-card">
        ${bodyHtml}
        ${feedbackHtml}
      </section>
    `;

    container.querySelector('#btn-exit-game')?.addEventListener('click', () => {
      localState.phase = 'hub';
      render();
    });

    container.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerSpeak(btn.getAttribute('data-speak'), btn.getAttribute('data-accent') || 'US');
      });
    });

    container.querySelectorAll('[data-choice-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (localState.answered) return;
        const picked = btn.getAttribute('data-choice-id');
        localState.selectedChoiceId = picked;
        applyOutcome(entry, picked === word.id);
        render();
      });
    });

    const spellForm = container.querySelector('#game-spell-form');
    if (spellForm) {
      spellForm.addEventListener('submit', (e) => {
        e.preventDefault();
        if (localState.answered) return;
        const val = (container.querySelector('#game-spell-input')?.value || '').trim();
        if (!val) {
          onShowToast('請輸入英文單字！');
          return;
        }
        localState.spellInput = val;
        const ok = val.toLowerCase() === word.word.trim().toLowerCase();
        applyOutcome(entry, ok, localState.hintLevel * 15);
        render();
      });
    }

    container.querySelector('#btn-spell-hint')?.addEventListener('click', () => {
      const inputEl = container.querySelector('#game-spell-input');
      if (inputEl) localState.spellInput = inputEl.value;
      localState.hintLevel = Math.min(2, localState.hintLevel + 1);
      render();
    });

    container.querySelector('#btn-spell-skip')?.addEventListener('click', () => {
      if (localState.answered) return;
      applyOutcome(entry, false);
      render();
    });

    // Scramble events
    container.querySelectorAll('[data-pick-tile]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (localState.answered) return;
        const tIdx = Number(btn.getAttribute('data-pick-tile'));
        if (localState.pickedTileIndices.includes(tIdx)) return;
        localState.pickedTileIndices.push(tIdx);

        if (localState.pickedTileIndices.length === word.word.length) {
          const assembled = localState.pickedTileIndices
            .map((idx) => localState.scrambleTiles[idx].ch)
            .join('');
          applyOutcome(
            entry,
            assembled.toLowerCase() === word.word.toLowerCase(),
            localState.hintLevel * 15
          );
        }
        render();
      });
    });

    container.querySelectorAll('[data-unpick-pos]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (localState.answered) return;
        const pos = Number(btn.getAttribute('data-unpick-pos'));
        localState.pickedTileIndices.splice(pos, 1);
        render();
      });
    });

    container.querySelector('#btn-scramble-clear')?.addEventListener('click', () => {
      localState.pickedTileIndices = [];
      render();
    });

    container.querySelector('#btn-scramble-hint')?.addEventListener('click', () => {
      if (localState.answered) return;
      const targetChars = Array.from(word.word.toLowerCase());
      // 找到第一個尚未正確的位置
      let prefixLen = 0;
      while (
        prefixLen < localState.pickedTileIndices.length &&
        localState.scrambleTiles[localState.pickedTileIndices[prefixLen]].ch === targetChars[prefixLen]
      ) {
        prefixLen += 1;
      }
      localState.pickedTileIndices = localState.pickedTileIndices.slice(0, prefixLen);
      const neededChar = targetChars[prefixLen];
      const nextTileIdx = localState.scrambleTiles.findIndex(
        (t, idx) => t.ch === neededChar && !localState.pickedTileIndices.includes(idx)
      );
      if (nextTileIdx >= 0) {
        localState.pickedTileIndices.push(nextTileIdx);
        localState.hintLevel += 1;
        if (localState.pickedTileIndices.length === targetChars.length) {
          applyOutcome(entry, true, localState.hintLevel * 15);
        }
        render();
      }
    });

    container.querySelector('#btn-scramble-skip')?.addEventListener('click', () => {
      if (localState.answered) return;
      applyOutcome(entry, false);
      render();
    });

    container.querySelector('#btn-game-next')?.addEventListener('click', goNext);

    if (window.matchMedia('(pointer: fine)').matches) {
      if (localState.gameType === 'spell-it' && !localState.answered) {
        container.querySelector('#game-spell-input')?.focus();
      } else if (localState.answered) {
        container.querySelector('#btn-game-next')?.focus({ preventScroll: true });
      }
    }
  }

  function renderSummary() {
    const total = localState.questions.length;
    const accuracy = total > 0 ? Math.round((localState.correctCount / total) * 100) : 0;
    const cefrEstimate =
      localState.gameType === 'vocab-test'
        ? estimateCefrFromAccuracy(localState.correctCount, total, localState.levelScope)
        : null;

    const seenWrongKeys = new Set();
    const uniqueWrongEntries = localState.wrongEntries.filter((e) => {
      const key = `${e.levelMeta.id}::${e.word.id}`;
      if (seenWrongKeys.has(key)) return false;
      seenWrongKeys.add(key);
      return true;
    });

    const wrongListHtml =
      uniqueWrongEntries.length > 0
        ? `
          <div class="summary-wrong-section">
            <h2 class="section-title" style="margin-bottom: 0.75rem;">本次答錯單字（已自動收錄至各級錯題本）</h2>
            <div class="summary-wrong-list">
              ${uniqueWrongEntries
                .map(
                  ({ levelMeta, word }) => `
                  <div class="summary-wrong-item">
                    <div>
                      <div class="word-card__word-row">
                        ${getCefrBadgeHtml(word.cefr)}
                        <strong>${escapeHtml(word.word)}</strong>
                        <span class="word-card__phonetic">${escapeHtml(word.phonetic)}</span>
                      </div>
                      <div class="word-card__meaning-row" style="font-size:0.92rem;">
                        <span class="status-badge status-badge--info">${escapeHtml(levelMeta.name)}</span>
                        <span class="pos-tag">${escapeHtml(word.pos)}</span>
                        <span>${escapeHtml(word.meaning)}</span>
                      </div>
                    </div>
                    <button type="button" class="speak-icon-btn" data-speak="${escapeHtml(word.word)}" aria-label="朗讀 ${escapeHtml(word.word)}">🔊</button>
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
        <div class="summary-card__emoji" aria-hidden="true">${localState.isNewRecord ? '🏆' : accuracy >= 80 ? '🌟' : '💪'}</div>
        <h1 class="summary-card__title">${localState.isNewRecord ? '刷新最高分紀錄！' : '挑戰完成！'}</h1>
        <p class="summary-card__desc">
          ${cefrEstimate ? `估測詞彙程度：<strong>${escapeHtml(cefrEstimate)}</strong>` : `最高連擊 ×${localState.maxCombo}，表現非常棒！`}
        </p>

        <div class="summary-stats">
          <div class="stat-box">
            <div class="stat-box__label">本次總分</div>
            <div class="stat-box__value stat-box__value--primary">${localState.score}</div>
          </div>
          <div class="stat-box">
            <div class="stat-box__label">個人最高分</div>
            <div class="stat-box__value stat-box__value--success">${localState.bestScore}</div>
          </div>
          <div class="stat-box">
            <div class="stat-box__label">正確率</div>
            <div class="stat-box__value">${accuracy}%（${localState.correctCount}/${total}）</div>
          </div>
        </div>

        ${wrongListHtml}

        <div class="summary-actions">
          <button type="button" id="btn-replay-game" class="btn btn--primary">再挑戰一次</button>
          <button type="button" id="btn-back-game-hub" class="btn btn--soft">切換其他遊戲</button>
          <button type="button" id="btn-games-summary-home" class="pill-btn pill-btn--ghost">← 回首頁</button>
        </div>
      </section>
    `;

    container.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', () => triggerSpeak(btn.getAttribute('data-speak'), 'US'));
    });

    container.querySelector('#btn-replay-game')?.addEventListener('click', () => startGame(localState.gameType));
    container.querySelector('#btn-back-game-hub')?.addEventListener('click', () => {
      localState.phase = 'hub';
      render();
    });
    container.querySelector('#btn-games-summary-home')?.addEventListener('click', onBackHome);
  }

  function render() {
    if (localState.phase === 'hub') renderHub();
    else if (localState.phase === 'playing') renderPlaying();
    else renderSummary();
  }

  function handleGameKeydown(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (localState.phase !== 'playing') return;

    const activeTag = document.activeElement?.tagName;
    const q = localState.questions[localState.currentIndex];
    if (!q) return;

    if (localState.answered) {
      if (e.key === 'Enter' && activeTag !== 'BUTTON') {
        e.preventDefault();
        goNext();
      }
      return;
    }

    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) return;

    if (localState.gameType === 'vocab-test') {
      const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
      const idx = keyMap[String(e.key).toLowerCase()];
      if (typeof idx === 'number' && q.choices?.[idx]) {
        e.preventDefault();
        const picked = q.choices[idx].wordId;
        localState.selectedChoiceId = picked;
        applyOutcome(q.entry, picked === q.entry.word.id);
        render();
      }
    } else if (localState.gameType === 'scramble') {
      if (e.key === 'Backspace' && localState.pickedTileIndices.length > 0) {
        e.preventDefault();
        localState.pickedTileIndices.pop();
        render();
      } else if (/^[a-zA-Z]$/.test(e.key)) {
        const ch = e.key.toLowerCase();
        const tileIdx = localState.scrambleTiles.findIndex(
          (tile, idx) => tile.ch === ch && !localState.pickedTileIndices.includes(idx)
        );
        if (tileIdx >= 0) {
          e.preventDefault();
          localState.pickedTileIndices.push(tileIdx);
          if (localState.pickedTileIndices.length === q.entry.word.word.length) {
            const assembled = localState.pickedTileIndices
              .map((idx) => localState.scrambleTiles[idx].ch)
              .join('');
            applyOutcome(
              q.entry,
              assembled.toLowerCase() === q.entry.word.word.toLowerCase(),
              localState.hintLevel * 15
            );
          }
          render();
        }
      }
    }
  }

  window.addEventListener('keydown', handleGameKeydown);

  if (autoStartGame && ['vocab-test', 'spell-it', 'scramble'].includes(autoStartGame)) {
    startGame(autoStartGame);
  } else {
    render();
  }

  return {
    refreshRateUI() {
      if (localState.phase === 'playing') {
        const rateLabel = getRate() === 0.7 ? '0.7x' : '1.0x';
        container.querySelectorAll('[data-rate-text]').forEach((el) => {
          el.textContent = rateLabel;
        });
      }
    },
    destroy() {
      window.removeEventListener('keydown', handleGameKeydown);
    },
  };
}

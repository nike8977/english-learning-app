import {
  isSpeechRecognitionSupported,
  startShadowingSession,
  stopShadowingSession,
} from '../recognition.js';
import { getRate, speakText } from '../speech.js';
import { SRS_QUALITY, previewSrsIntervals } from '../srs.js';
import {
  getDueSrsEntries,
  recordSrsOutcome,
  recordStudyActivity,
  removeMistake,
} from '../storage.js';
import {
  escapeHtml,
  getCefrBadgeHtml,
  renderShadowingResultHtml,
  renderUnsupportedShadowingHintHtml,
} from '../utils.js';

export function mountSrsView(
  container,
  { allEntries, onBackHome, onOpenLevels, onQueueChanged, onShowToast }
) {
  const localState = {
    queue: getDueSrsEntries(allEntries),
    revealed: false,
    blindListening: false,
    reviewedCount: 0,
    requeuedCount: 0,
    isListening: false,
    shadowResult: null,
  };

  function currentItem() {
    return localState.queue[0] || null;
  }

  function triggerSpeak(text, accent = 'US') {
    const res = speakText(text, { accent });
    if (!res.ok && res.reason === 'unsupported') {
      onShowToast('此瀏覽器不支援語音朗讀功能。');
    }
  }

  function gradeCurrent(quality) {
    const item = currentItem();
    if (!item || !localState.revealed) return;

    stopShadowingSession();
    localState.isListening = false;
    localState.shadowResult = null;

    const nextCard = recordSrsOutcome(item.levelMeta.id, item.word.id, quality);
    recordStudyActivity(1);

    if (quality >= SRS_QUALITY.GOOD) {
      removeMistake(item.levelMeta.id, item.word.id);
    }

    localState.queue.shift();
    if (quality <= SRS_QUALITY.AGAIN) {
      // 對標 Anki 學習步驟：同一輪隔 3~4 張即再次跳出重測，避免未複習完就離開而忘光
      const insertAt = Math.min(localState.queue.length, 4);
      localState.queue.splice(insertAt, 0, { ...item, srsCard: nextCard });
      localState.requeuedCount += 1;
      onShowToast(`「${item.word.word}」將在幾題後再次出現，趁熱強化記憶！`);
    } else {
      localState.reviewedCount += 1;
    }

    localState.revealed = false;
    onQueueChanged?.();
    render();
  }

  function startShadowing(targetText) {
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
    if (!res.ok) {
      localState.isListening = false;
    }
  }

  function render() {
    const item = currentItem();
    const rateLabel = getRate() === 0.7 ? '慢速 0.7x' : '正常 1.0x';
    const remaining = localState.queue.length;
    const micSupported = isSpeechRecognitionSupported();

    if (!item) {
      const hasDoneAny = localState.reviewedCount > 0;
      container.innerHTML = `
        <div class="subpage-header">
          <div class="subpage-header__title-group">
            <button type="button" id="btn-srs-home" class="pill-btn pill-btn--ghost">← 回首頁</button>
            <h1 class="subpage-title">📅 今日智慧複習</h1>
          </div>
        </div>

        <section class="summary-card">
          <div class="summary-card__emoji" aria-hidden="true">${hasDoneAny ? '🏆' : '✨'}</div>
          <h2 class="summary-card__title">${hasDoneAny ? '今日複習任務全部達成！' : '目前沒有到期的待複習單字'}</h2>
          <p class="summary-card__desc">
            ${
              hasDoneAny
                ? `本次共完成 ${localState.reviewedCount} 個單字的遺忘曲線複習，系統已為每個字排定下一次最佳複習時間！`
                : '當你在單字卡標記熟練度、做測驗或挑戰館答題後，系統會依照遺忘曲線自動安排每日待複習單字。'
            }
          </p>
          <div class="summary-actions">
            <button type="button" id="btn-srs-go-home" class="btn btn--primary">📚 前往分級課程學新字</button>
          </div>
        </section>
      `;

      container.querySelector('#btn-srs-home')?.addEventListener('click', onBackHome);
      container.querySelector('#btn-srs-go-home')?.addEventListener('click', onOpenLevels);
      return;
    }

    const { levelMeta, word, srsCard } = item;
    const intervals = previewSrsIntervals(srsCard);
    const totalSession = localState.reviewedCount + remaining;
    const pct = totalSession > 0 ? Math.round((localState.reviewedCount / totalSession) * 100) : 0;
    const revealLabel = localState.blindListening
      ? '👀 揭曉單字與釋義'
      : '👀 顯示中文釋義與例句';

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-srs-home" class="pill-btn pill-btn--ghost">← 回首頁</button>
          <h1 class="subpage-title">📅 今日智慧複習</h1>
        </div>
        <div style="display:flex; gap:0.45rem; flex-wrap:wrap; align-items:center;">
          <button
            type="button"
            id="btn-srs-blind"
            class="pill-btn ${localState.blindListening ? 'pill-btn--rate' : 'pill-btn--ghost'}"
          >
            ${localState.blindListening ? '🎧 盲聽模式：開' : '👁️ 盲聽模式：關'}
          </button>
          <span class="status-badge status-badge--info">剩餘 ${remaining} 字</span>
        </div>
      </div>

      <div class="deck-progress">
        <div class="deck-progress__meta">
          <span>已完成 ${localState.reviewedCount} / ${totalSession} 字</span>
          <span>${pct}%</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${pct}%;"></div>
        </div>
      </div>

      <section class="quiz-card">
        <div class="quiz-prompt">
          <div style="display:flex; gap:0.45rem; align-items:center; flex-wrap:wrap; justify-content:center;">
            ${getCefrBadgeHtml(word.cefr)}
            <span class="status-badge status-badge--info">${escapeHtml(levelMeta.icon || '📘')} ${escapeHtml(levelMeta.name)}</span>
            <span class="word-card__unit" style="margin-bottom:0;">${escapeHtml(word.unit)}</span>
          </div>

          ${
            localState.blindListening && !localState.revealed
              ? `<div class="quiz-listen-title">🎧 純聽力回憶模式：先聽發音，在腦中回想拼字與中文意思</div>`
              : `
                <div class="quiz-prompt__word">${escapeHtml(word.word)}</div>
                <div class="quiz-prompt__phonetic">${escapeHtml(word.phonetic)}</div>
              `
          }

          <div class="accent-btn-group">
            <button type="button" class="accent-btn accent-btn--uk" data-speak="${escapeHtml(word.word)}" data-accent="UK">
              <span class="accent-btn__tag">UK</span> 🔊
            </button>
            <button type="button" class="accent-btn accent-btn--us" data-speak="${escapeHtml(word.word)}" data-accent="US">
              <span class="accent-btn__tag">US</span> 🔊 <span data-rate-text>${rateLabel}</span>
            </button>
          </div>
        </div>

        ${
          !localState.revealed
            ? `
              <button type="button" id="btn-srs-reveal" class="btn btn--primary" style="width:100%;">
                <span>${revealLabel}</span><span class="kbd-hint">（空白鍵）</span>
              </button>
            `
            : `
              <div class="srs-answer-panel">
                <div class="word-card__meaning-row" style="justify-content:center; font-size:1.25rem;">
                  <span class="pos-tag">${escapeHtml(word.pos)}</span>
                  <strong>${escapeHtml(word.meaning)}</strong>
                </div>

                ${word.definitionEn ? `<p class="wotd-card__def-en" style="text-align:center;">${escapeHtml(word.definitionEn)}</p>` : ''}

                <div class="word-card__example-box">
                  <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:0.5rem;">
                    <div>
                      <p class="word-card__example-en">${escapeHtml(word.example)}</p>
                      <p class="word-card__example-zh">${escapeHtml(word.exampleZh)}</p>
                    </div>
                    <div class="accent-btn-group">
                      <button type="button" class="accent-mini-btn accent-btn--uk" data-speak="${escapeHtml(word.example)}" data-accent="UK" aria-label="英式朗讀例句">UK 🔈</button>
                      <button type="button" class="accent-mini-btn accent-btn--us" data-speak="${escapeHtml(word.example)}" data-accent="US" aria-label="美式朗讀例句">US 🔈</button>
                    </div>
                  </div>
                </div>

                ${
                  micSupported
                    ? `
                      <div class="shadowing-bar">
                        <button type="button" id="btn-srs-shadow-word" class="pill-btn ${localState.isListening ? 'pill-btn--rate' : 'pill-btn--ghost'}">
                          ${localState.isListening ? '🎙️ 聆聽中…點擊停止' : '🎤 跟讀單字'}
                        </button>
                        <button type="button" id="btn-srs-shadow-ex" class="pill-btn pill-btn--ghost" ${localState.isListening ? 'disabled' : ''}>
                          🗣️ 跟讀整句例句
                        </button>
                      </div>
                      ${renderShadowingResultHtml(localState.shadowResult)}
                    `
                    : renderUnsupportedShadowingHintHtml()
                }

                <div class="srs-grade-label">剛才回想得順暢嗎？（系統將依此安排下次複習時間）</div>
                <div class="srs-grade-grid" role="group" aria-label="記憶程度評分">
                  <button type="button" class="srs-grade-btn srs-grade-btn--again" data-srs-grade="${SRS_QUALITY.AGAIN}">
                    <strong><span class="kbd-hint">1. </span>忘了</strong>
                    <span>本輪重練・${escapeHtml(intervals.again)}</span>
                  </button>
                  <button type="button" class="srs-grade-btn srs-grade-btn--hard" data-srs-grade="${SRS_QUALITY.HARD}">
                    <strong><span class="kbd-hint">2. </span>有點卡</strong>
                    <span>${escapeHtml(intervals.hard)}</span>
                  </button>
                  <button type="button" class="srs-grade-btn srs-grade-btn--good" data-srs-grade="${SRS_QUALITY.GOOD}">
                    <strong><span class="kbd-hint">3. </span>記得</strong>
                    <span>${escapeHtml(intervals.good)}</span>
                  </button>
                  <button type="button" class="srs-grade-btn srs-grade-btn--easy" data-srs-grade="${SRS_QUALITY.EASY}">
                    <strong><span class="kbd-hint">4. </span>超熟</strong>
                    <span>${escapeHtml(intervals.easy)}</span>
                  </button>
                </div>
              </div>
            `
        }
      </section>
    `;

    container.querySelector('#btn-srs-home')?.addEventListener('click', onBackHome);
    container.querySelector('#btn-srs-blind')?.addEventListener('click', () => {
      localState.blindListening = !localState.blindListening;
      render();
      if (localState.blindListening && !localState.revealed) {
        triggerSpeak(word.word, 'US');
      }
    });

    container.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerSpeak(btn.getAttribute('data-speak'), btn.getAttribute('data-accent') || 'US');
      });
    });

    container.querySelector('#btn-srs-reveal')?.addEventListener('click', () => {
      localState.revealed = true;
      render();
    });

    container.querySelector('#btn-srs-shadow-word')?.addEventListener('click', () => {
      startShadowing(word.word);
    });
    container.querySelector('#btn-srs-shadow-ex')?.addEventListener('click', () => {
      startShadowing(word.example);
    });

    container.querySelectorAll('[data-srs-grade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        gradeCurrent(Number(btn.getAttribute('data-srs-grade')));
      });
    });
  }

  function handleSrsKeydown(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!currentItem()) return;
    const tag = document.activeElement?.tagName;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

    if (!localState.revealed) {
      if ((e.key === ' ' || e.key === 'Enter') && tag !== 'BUTTON') {
        e.preventDefault();
        localState.revealed = true;
        render();
      }
      return;
    }

    const gradeMap = {
      '1': SRS_QUALITY.AGAIN,
      '2': SRS_QUALITY.HARD,
      '3': SRS_QUALITY.GOOD,
      '4': SRS_QUALITY.EASY,
    };
    if (gradeMap[e.key]) {
      e.preventDefault();
      gradeCurrent(gradeMap[e.key]);
    }
  }

  window.addEventListener('keydown', handleSrsKeydown);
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
      window.removeEventListener('keydown', handleSrsKeydown);
    },
  };
}

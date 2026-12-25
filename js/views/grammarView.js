import { getGrammarProgress, setGrammarCompleted } from '../storage.js';
import { speakText } from '../speech.js';
import { escapeHtml } from '../utils.js';

function getTierBadgeClass(tier) {
  if (tier === '入門') return 'status-badge--open';
  if (tier === '基礎') return 'status-badge--info';
  if (tier === '中級') return 'status-badge--review';
  return 'status-badge--danger';
}

export function mountGrammarView(
  container,
  { grammarData, onBackHome, onShowToast }
) {
  const lessons = grammarData.lessons || [];
  const tiers = grammarData.tiers || ['入門', '基礎', '中級', '進階'];

  const localState = {
    selectedTier: 'ALL',
    activeLessonId: null,
    quizAnswers: {}, // { [lessonId]: { [qIndex]: selectedOptionIndex } }
  };

  function renderList() {
    const progress = getGrammarProgress();
    const completedCount = lessons.filter((l) => progress[l.id]?.completed).length;

    const visibleLessons =
      localState.selectedTier === 'ALL'
        ? lessons
        : lessons.filter((l) => l.tier === localState.selectedTier);

    const tierChipsHtml = [
      `<button type="button" class="chip-btn ${localState.selectedTier === 'ALL' ? 'is-active' : ''}" data-tier="ALL" aria-pressed="${localState.selectedTier === 'ALL' ? 'true' : 'false'}">全部課程（${lessons.length}）</button>`,
      ...tiers.map((tier) => {
        const count = lessons.filter((l) => l.tier === tier).length;
        const isActive = localState.selectedTier === tier;
        return `<button type="button" class="chip-btn ${isActive ? 'is-active' : ''}" data-tier="${escapeHtml(tier)}" aria-pressed="${isActive ? 'true' : 'false'}">${escapeHtml(tier)}（${count}）</button>`;
      }),
    ].join('');

    const cardsHtml = visibleLessons
      .map((lesson) => {
        const isDone = Boolean(progress[lesson.id]?.completed);
        return `
          <button
            type="button"
            class="grammar-card ${isDone ? 'is-completed' : ''}"
            data-lesson-id="${escapeHtml(lesson.id)}"
          >
            <div>
              <div class="grammar-card__top" style="margin-bottom:0.5rem;">
                <span class="status-badge ${getTierBadgeClass(lesson.tier)}">${escapeHtml(lesson.tier)}</span>
                ${
                  isDone
                    ? '<span class="status-badge status-badge--open">✅ 已完成</span>'
                    : `<span class="status-badge status-badge--neutral">第 ${lessons.indexOf(lesson) + 1} 課</span>`
                }
              </div>
              <h3 class="grammar-card__title">${escapeHtml(lesson.title)}</h3>
              <p class="grammar-card__summary">${escapeHtml(lesson.summary)}</p>
            </div>

            <div class="mode-card__cta">
              <span>進入課程（含 ${lesson.examples.length} 例句・${lesson.quiz.length} 隨堂題）</span>
              <span aria-hidden="true">→</span>
            </div>
          </button>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-grammar-home" class="pill-btn pill-btn--ghost">← 回首頁</button>
          <h1 class="subpage-title">📖 ${escapeHtml(grammarData.title || '文法教室')}</h1>
        </div>
        <span class="status-badge status-badge--open">已完成：${completedCount} / ${lessons.length} 課</span>
      </div>

      <section class="hero-banner" style="margin-bottom: 1.25rem;">
        <span class="hero-banner__eyebrow">由淺入深・四階段系統化文法</span>
        <h2 class="hero-banner__title">從 Be 動詞到分詞構句與倒裝句，一次打通英文語法脈絡</h2>
        <p class="hero-banner__desc">${escapeHtml(grammarData.description || '')}</p>
      </section>

      <div class="chip-bar" role="group" aria-label="文法難度篩選">
        ${tierChipsHtml}
      </div>

      <div class="grammar-grid">
        ${cardsHtml}
      </div>
    `;

    container.querySelector('#btn-grammar-home')?.addEventListener('click', onBackHome);

    container.querySelectorAll('[data-tier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.selectedTier = btn.getAttribute('data-tier');
        render();
      });
    });

    container.querySelectorAll('[data-lesson-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        localState.activeLessonId = btn.getAttribute('data-lesson-id');
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  function renderLessonDetail() {
    const lessonIndex = lessons.findIndex((l) => l.id === localState.activeLessonId);
    const lesson = lessons[lessonIndex];
    if (!lesson) {
      localState.activeLessonId = null;
      renderList();
      return;
    }

    const progress = getGrammarProgress();
    const isDone = Boolean(progress[lesson.id]?.completed);
    const prevLesson = lessonIndex > 0 ? lessons[lessonIndex - 1] : null;
    const nextLesson = lessonIndex < lessons.length - 1 ? lessons[lessonIndex + 1] : null;
    const lessonAnswers = localState.quizAnswers[lesson.id] || {};

    const bulletsHtml = lesson.explanation
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join('');

    const formulasHtml = lesson.formulas
      .map(
        (f) => `
        <div class="formula-item">
          <span class="formula-item__label">${escapeHtml(f.label)}</span>
          <span class="formula-item__pattern">${escapeHtml(f.pattern)}</span>
        </div>
      `
      )
      .join('');

    const examplesHtml = lesson.examples
      .map(
        (ex) => `
        <div class="grammar-example-item">
          <div>
            <p class="word-card__example-en">${escapeHtml(ex.en)}</p>
            <p class="word-card__example-zh">${escapeHtml(ex.zh)}</p>
          </div>
          <div class="accent-btn-group">
            <button
              type="button"
              class="accent-mini-btn accent-btn--uk"
              data-speak="${escapeHtml(ex.en)}"
              data-accent="UK"
              aria-label="英式朗讀例句"
            >
              UK 🔊
            </button>
            <button
              type="button"
              class="accent-mini-btn accent-btn--us"
              data-speak="${escapeHtml(ex.en)}"
              data-accent="US"
              aria-label="美式朗讀例句"
            >
              US 🔊
            </button>
          </div>
        </div>
      `
      )
      .join('');

    const mistakesHtml = lesson.commonMistakes
      .map(
        (m) => `
        <div class="grammar-mistake-box">
          <div class="grammar-mistake-wrong">❌ ${escapeHtml(m.wrong)}</div>
          <div class="grammar-mistake-right">✅ ${escapeHtml(m.right)}</div>
          <div class="grammar-mistake-tip">💡 ${escapeHtml(m.tip)}</div>
        </div>
      `
      )
      .join('');

    const quizHtml = lesson.quiz
      .map((q, qIdx) => {
        const picked = lessonAnswers[qIdx];
        const hasAnswered = typeof picked === 'number';
        const isCorrect = hasAnswered && picked === q.answerIndex;

        return `
          <div class="grammar-quiz-item">
            <p class="grammar-quiz-q">${qIdx + 1}. ${escapeHtml(q.question)}</p>
            <div class="grammar-quiz-options">
              ${q.options
                .map((opt, oIdx) => {
                  let cls = '';
                  if (hasAnswered) {
                    if (oIdx === q.answerIndex) cls = 'is-correct';
                    else if (oIdx === picked) cls = 'is-wrong';
                  }
                  return `
                    <button
                      type="button"
                      class="grammar-quiz-opt ${cls}"
                      data-q-index="${qIdx}"
                      data-opt-index="${oIdx}"
                      ${hasAnswered ? 'disabled' : ''}
                    >
                      ${String.fromCharCode(65 + oIdx)}. ${escapeHtml(opt)}
                    </button>
                  `;
                })
                .join('')}
            </div>
            ${
              hasAnswered
                ? `
                  <div class="grammar-quiz-explain">
                    <strong>${isCorrect ? '🎉 答對了！' : '💡 解析：'}</strong>${escapeHtml(q.explanation)}
                  </div>
                `
                : ''
            }
          </div>
        `;
      })
      .join('');

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-back-grammar-list" class="pill-btn pill-btn--ghost">← 回文法目錄</button>
          <span class="status-badge ${getTierBadgeClass(lesson.tier)}">${escapeHtml(lesson.tier)}・第 ${lessonIndex + 1} 課</span>
        </div>
        <button
          type="button"
          id="btn-toggle-lesson-done"
          class="pill-btn ${isDone ? 'pill-btn--rate' : 'pill-btn--ghost'}"
        >
          ${isDone ? '✅ 已完成本課' : '⬜ 標記為已完成'}
        </button>
      </div>

      <div class="grammar-detail-wrap">
        <section class="grammar-section-card">
          <h1 class="subpage-title" style="margin-bottom: 0.45rem;">${escapeHtml(lesson.title)}</h1>
          <p class="section-hint">${escapeHtml(lesson.summary)}</p>
        </section>

        <section class="grammar-section-card">
          <h2 class="grammar-section-card__title">📌 核心觀念</h2>
          <ul class="grammar-bullet-list">${bulletsHtml}</ul>
        </section>

        <section class="grammar-section-card">
          <h2 class="grammar-section-card__title">📐 句型公式</h2>
          <div class="formula-list">${formulasHtml}</div>
        </section>

        <section class="grammar-section-card">
          <h2 class="grammar-section-card__title">🗣️ 精選例句（UK／US 雙口音語音朗讀）</h2>
          <div class="grammar-example-list">${examplesHtml}</div>
        </section>

        <section class="grammar-section-card">
          <h2 class="grammar-section-card__title">⚠️ 常見錯誤避雷</h2>
          <div class="grammar-mistake-list">${mistakesHtml}</div>
        </section>

        <section class="grammar-section-card">
          <div class="subpage-header" style="margin-bottom: 0.75rem;">
            <h2 class="grammar-section-card__title" style="margin-bottom: 0;">✏️ 隨堂小測驗</h2>
            <button type="button" id="btn-reset-lesson-quiz" class="pill-btn pill-btn--ghost mistake-remove-btn">
              🔄 重新作答
            </button>
          </div>
          ${quizHtml}
        </section>

        <div class="flashcard-nav-row" style="grid-template-columns: 1fr 1fr;">
          <button type="button" id="btn-prev-lesson" class="flashcard-nav-btn" ${prevLesson ? '' : 'disabled'}>
            ${prevLesson ? `← 上一課：${escapeHtml(prevLesson.tier)}` : '← 已是第一課'}
          </button>
          <button type="button" id="btn-next-lesson" class="flashcard-nav-btn" ${nextLesson ? '' : 'disabled'}>
            ${nextLesson ? `下一課：${escapeHtml(nextLesson.tier)} →` : '已是最後一課 →'}
          </button>
        </div>
      </div>
    `;

    container.querySelector('#btn-back-grammar-list')?.addEventListener('click', () => {
      localState.activeLessonId = null;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    container.querySelector('#btn-toggle-lesson-done')?.addEventListener('click', () => {
      const nextDone = !isDone;
      setGrammarCompleted(lesson.id, nextDone);
      onShowToast(nextDone ? `已將「${lesson.title}」標記為完成！` : '已取消本課完成標記');
      render();
    });

    container.querySelectorAll('[data-speak]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = speakText(btn.getAttribute('data-speak'), {
          accent: btn.getAttribute('data-accent') || 'US',
        });
        if (!res.ok && res.reason === 'unsupported') {
          onShowToast('此瀏覽器不支援語音朗讀功能。');
        }
      });
    });

    container.querySelectorAll('[data-q-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qIdx = Number(btn.getAttribute('data-q-index'));
        const optIdx = Number(btn.getAttribute('data-opt-index'));
        if (!localState.quizAnswers[lesson.id]) {
          localState.quizAnswers[lesson.id] = {};
        }
        localState.quizAnswers[lesson.id][qIdx] = optIdx;
        render();
      });
    });

    container.querySelector('#btn-reset-lesson-quiz')?.addEventListener('click', () => {
      delete localState.quizAnswers[lesson.id];
      render();
    });

    container.querySelector('#btn-prev-lesson')?.addEventListener('click', () => {
      if (!prevLesson) return;
      localState.activeLessonId = prevLesson.id;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    container.querySelector('#btn-next-lesson')?.addEventListener('click', () => {
      if (!nextLesson) return;
      localState.activeLessonId = nextLesson.id;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  function render() {
    if (localState.activeLessonId) renderLessonDetail();
    else renderList();
  }

  render();

  return {
    destroy() {},
  };
}

import { getGrammarProgress, getLevelSummary, getSavedWords } from '../storage.js';
import { speakText } from '../speech.js';
import { escapeHtml, getCefrBadgeHtml } from '../utils.js';

function getDailySeedIndex(length, offset = 0) {
  if (!length) return 0;
  const now = new Date();
  const dayKey = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
  return (((dayKey + offset) % length) + length) % length;
}

export function renderHomeView(
  container,
  {
    levels,
    wordCounts,
    allEntries = [],
    wotdOffset = 0,
    grammarLessons = [],
    onSelectLevel,
    onLockedClick,
    onOpenSearch,
    onOpenGames,
    onOpenGrammar,
    onOpenSaved,
    onNextWotd,
    onOpenWordDetail,
    onShowToast,
  }
) {
  const enabledCount = levels.filter((lvl) => lvl.enabled).length;
  const totalWordsAll = Object.values(wordCounts).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const grammarTotal = grammarLessons.length;
  const grammarProgress = getGrammarProgress();
  const grammarDone = grammarLessons.filter((l) => grammarProgress[l.id]?.completed).length;

  const validEntryKeys = new Set();
  const validIdsByLevel = new Map();
  for (const entry of allEntries) {
    const lid = entry.levelMeta.id;
    const wid = entry.word.id;
    validEntryKeys.add(`${lid}::${wid}`);
    if (!validIdsByLevel.has(lid)) {
      validIdsByLevel.set(lid, new Set());
    }
    validIdsByLevel.get(lid).add(wid);
  }

  const savedCount =
    validEntryKeys.size > 0
      ? getSavedWords().filter((item) => validEntryKeys.has(`${item.levelId}::${item.wordId}`))
          .length
      : getSavedWords().length;

  // 優先從具有完整劍橋釋義（英英定義＋搭配詞）的詞條中挑選每日一詞
  const richPool = allEntries.filter((e) => e.word.definitionEn);
  const wotdPool = richPool.length > 0 ? richPool : allEntries;
  const wotdEntry =
    wotdPool.length > 0 ? wotdPool[getDailySeedIndex(wotdPool.length, wotdOffset)] : null;

  const eyebrowText =
    enabledCount === levels.length
      ? `韋氏 × 劍橋雙典學習・${enabledCount} 大層級・共 ${totalWordsAll} 字 ＋ ${grammarTotal} 堂文法課`
      : `已開放 ${enabledCount} / ${levels.length} 個學習級別`;

  const wotdHtml = wotdEntry
    ? `
      <section class="wotd-card" aria-label="每日一詞 Word of the Day">
        <div class="wotd-card__head">
          <div class="wotd-card__eyebrow">
            <span>🌟 每日一詞・Word of the Day</span>
            ${getCefrBadgeHtml(wotdEntry.word.cefr)}
            <span class="status-badge status-badge--info">${escapeHtml(wotdEntry.levelMeta.icon || '📘')} ${escapeHtml(wotdEntry.levelMeta.name)}</span>
          </div>
          <button type="button" id="btn-next-wotd" class="pill-btn pill-btn--ghost mistake-remove-btn">
            🎲 換一個精選字
          </button>
        </div>

        <div class="wotd-card__word-row">
          <button type="button" id="btn-wotd-word" class="word-link-btn wotd-card__word">${escapeHtml(wotdEntry.word.word)}</button>
          ${wotdEntry.word.syllables ? `<span class="dict-syllables">${escapeHtml(wotdEntry.word.syllables)}</span>` : ''}
          <span class="pos-tag">${escapeHtml(wotdEntry.word.pos)}</span>
          <div class="accent-btn-group">
            <button type="button" class="accent-btn accent-btn--uk" data-speak="${escapeHtml(wotdEntry.word.word)}" data-accent="UK">
              <span class="accent-btn__tag">UK</span> 🔊
              <span class="accent-btn__ipa">${escapeHtml(wotdEntry.word.phoneticUk || wotdEntry.word.phonetic)}</span>
            </button>
            <button type="button" class="accent-btn accent-btn--us" data-speak="${escapeHtml(wotdEntry.word.word)}" data-accent="US">
              <span class="accent-btn__tag">US</span> 🔊
              <span class="accent-btn__ipa">${escapeHtml(wotdEntry.word.phonetic)}</span>
            </button>
          </div>
        </div>

        ${
          wotdEntry.word.definitionEn
            ? `<p class="wotd-card__def-en">${escapeHtml(wotdEntry.word.definitionEn)}</p>`
            : ''
        }
        <p class="wotd-card__def-zh">${escapeHtml(wotdEntry.word.meaning)}</p>

        <div class="word-card__example-box">
          <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:0.5rem;">
            <div>
              <p class="word-card__example-en">${escapeHtml(wotdEntry.word.example)}</p>
              <p class="word-card__example-zh">${escapeHtml(wotdEntry.word.exampleZh)}</p>
            </div>
            <button type="button" class="accent-mini-btn accent-btn--us" data-speak="${escapeHtml(wotdEntry.word.example)}" data-accent="US" aria-label="朗讀每日一詞例句">
              US 🔈
            </button>
          </div>
        </div>

        <div class="wotd-card__footer">
          <span class="section-hint">點擊單字可查看完整搭配詞、同義詞與劍橋詞典連結</span>
          <button type="button" id="btn-wotd-detail" class="btn btn--soft" style="min-height:40px; padding:0.4rem 0.95rem;">
            📖 看完整詞典詳情 →
          </button>
        </div>
      </section>
    `
    : '';

  function buildLevelCardsHtml(list) {
    return list
      .map((level) => {
        const isEnabled = Boolean(level.enabled);
        const totalWords = wordCounts[level.id] || 0;
        const summary = getLevelSummary(
          level.id,
          totalWords,
          validIdsByLevel.get(level.id) || null
        );

        if (isEnabled) {
          return `
            <button
              type="button"
              class="level-card level-card--active"
              data-level-id="${escapeHtml(level.id)}"
            >
              <div>
                <div class="level-card__top">
                  <span class="level-card__icon" aria-hidden="true">${escapeHtml(level.icon || '📘')}</span>
                  <span class="status-badge status-badge--open">已開放學習</span>
                </div>
                <div class="level-card__title-row">
                  <h3 class="level-card__name">${escapeHtml(level.name)}</h3>
                  <span class="level-card__tag">${escapeHtml(level.badge || '')}</span>
                </div>
                <p class="level-card__subtitle">${escapeHtml(level.subtitle)}</p>
              </div>

              <div>
                <div class="level-card__meta">
                  <span>單字庫：${summary.total} 字</span>
                  <span>•</span>
                  <span>已熟記：${summary.mastered}</span>
                  <span>•</span>
                  <span>錯題：${summary.mistakes}</span>
                </div>
                <div class="level-card__cta" style="margin-top: 0.7rem;">
                  <span>進入${escapeHtml(level.name)}課程</span>
                  <span aria-hidden="true">→</span>
                </div>
              </div>
            </button>
          `;
        }

        return `
          <button
            type="button"
            class="level-card level-card--locked"
            data-locked-name="${escapeHtml(level.name)}"
            aria-disabled="true"
          >
            <div>
              <div class="level-card__top">
                <span class="level-card__icon" aria-hidden="true">${escapeHtml(level.icon || '🔒')}</span>
                <span class="status-badge status-badge--locked">🔒 敬請期待</span>
              </div>
              <div class="level-card__title-row">
                <h3 class="level-card__name">${escapeHtml(level.name)}</h3>
                <span class="level-card__tag">${escapeHtml(level.badge || '')}</span>
              </div>
              <p class="level-card__subtitle">${escapeHtml(level.subtitle)}</p>
            </div>

            <div class="level-card__meta">
              <span>題庫建置中，未來版本開放</span>
            </div>
          </button>
        `;
      })
      .join('');
  }

  const academicLevels = levels.filter((lvl) => lvl.group !== 'practical');
  const practicalLevels = levels.filter((lvl) => lvl.group === 'practical');
  const academicCardsHtml = buildLevelCardsHtml(academicLevels);
  const practicalCardsHtml = buildLevelCardsHtml(practicalLevels);

  container.innerHTML = `
    <section class="hero-banner">
      <span class="hero-banner__eyebrow">${escapeHtml(eyebrowText)}</span>
      <h1 class="hero-banner__title">查詞典、玩拼字、背字卡、學文法，一站升級英文力</h1>
      <p class="hero-banner__desc">
        融合韋氏字典（音節拆解、字源故事、同反義詞、文字挑戰館）與劍橋詞典（CEFR A1–C2、UK／US 雙口音與繁中釋義），打造全方位學習工具。
      </p>

      <form id="hero-search-form" class="hero-search-form" role="search">
        <label for="hero-search-input" class="sr-only">快速查詢單字</label>
        <input
          id="hero-search-input"
          type="search"
          class="hero-search-input"
          placeholder="輸入英文或中文立即查詞（例如：commute、scrutiny、透明）"
          autocomplete="off"
        />
        <button type="submit" class="hero-search-submit">🔍 查詢</button>
      </form>
    </section>

    ${wotdHtml}

    <section class="quick-tools-grid" aria-label="快捷學習工具">
      <button type="button" id="btn-home-search" class="quick-tool-card">
        <div class="quick-tool-card__left">
          <span class="quick-tool-card__icon" aria-hidden="true">🔍</span>
          <div>
            <div class="quick-tool-card__title">雙語詞典與同反義詞（${totalWordsAll} 字・A1–C2）</div>
            <div class="quick-tool-card__desc">CEFR 篩選、UK／US 雙口音、音節與字源故事</div>
          </div>
        </div>
        <span class="quick-tool-card__arrow" aria-hidden="true">→</span>
      </button>

      <button type="button" id="btn-home-games" class="quick-tool-card">
        <div class="quick-tool-card__left">
          <span class="quick-tool-card__icon" aria-hidden="true">🎮</span>
          <div>
            <div class="quick-tool-card__title">韋氏風格文字挑戰館（Games & Quizzes）</div>
            <div class="quick-tool-card__desc">詞彙力測驗、聽音拼字王與觸控字母重組挑戰</div>
          </div>
        </div>
        <span class="quick-tool-card__arrow" aria-hidden="true">→</span>
      </button>

      <button type="button" id="btn-home-grammar" class="quick-tool-card">
        <div class="quick-tool-card__left">
          <span class="quick-tool-card__icon" aria-hidden="true">📖</span>
          <div>
            <div class="quick-tool-card__title">文法教室：入門 → 進階（${grammarDone}/${grammarTotal} 課）</div>
            <div class="quick-tool-card__desc">句型公式、真人例句朗讀、常見錯題與互動測驗</div>
          </div>
        </div>
        <span class="quick-tool-card__arrow" aria-hidden="true">→</span>
      </button>

      <button type="button" id="btn-home-saved" class="quick-tool-card">
        <div class="quick-tool-card__left">
          <span class="quick-tool-card__icon" aria-hidden="true">🔖</span>
          <div>
            <div class="quick-tool-card__title">我的收藏單字本（已收藏 ${savedCount} 字）</div>
            <div class="quick-tool-card__desc">集中複習個人標記的重點詞彙與搭配用法</div>
          </div>
        </div>
        <span class="quick-tool-card__arrow" aria-hidden="true">→</span>
      </button>
    </section>

    <section aria-labelledby="levels-heading" style="margin-bottom: 1.85rem;">
      <div class="section-header">
        <h2 id="levels-heading" class="section-title">📚 分級升學線（初入門 → 大學）</h2>
        <span class="section-hint">由淺入深累積核心字彙，各級進度與錯題本各自獨立</span>
      </div>
      <div class="level-grid">
        ${academicCardsHtml}
      </div>
    </section>

    ${
      practicalLevels.length > 0
        ? `
          <section aria-labelledby="practical-levels-heading">
            <div class="section-header">
              <h2 id="practical-levels-heading" class="section-title">🚀 進階實戰線（旅遊・職場・檢定・精通）</h2>
              <span class="section-hint">貼近出國旅遊、跨國商務、托福雅思與母語外媒閱讀</span>
            </div>
            <div class="level-grid level-grid--practical">
              ${practicalCardsHtml}
            </div>
          </section>
        `
        : ''
    }
  `;

  container.querySelector('#hero-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = container.querySelector('#hero-search-input')?.value || '';
    onOpenSearch(q.trim());
  });

  container.querySelector('#btn-home-search')?.addEventListener('click', () => onOpenSearch(''));
  container.querySelector('#btn-home-games')?.addEventListener('click', onOpenGames);
  container.querySelector('#btn-home-grammar')?.addEventListener('click', onOpenGrammar);
  container.querySelector('#btn-home-saved')?.addEventListener('click', onOpenSaved);
  container.querySelector('#btn-next-wotd')?.addEventListener('click', onNextWotd);

  if (wotdEntry) {
    const openDetail = () => onOpenWordDetail?.(wotdEntry.levelMeta, wotdEntry.word);
    container.querySelector('#btn-wotd-word')?.addEventListener('click', openDetail);
    container.querySelector('#btn-wotd-detail')?.addEventListener('click', openDetail);
  }

  container.querySelectorAll('[data-speak]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const res = speakText(btn.getAttribute('data-speak'), {
        accent: btn.getAttribute('data-accent') || 'US',
      });
      if (!res.ok && res.reason === 'unsupported') {
        onShowToast?.('此瀏覽器不支援語音朗讀功能。');
      }
    });
  });

  container.querySelectorAll('[data-level-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onSelectLevel(btn.getAttribute('data-level-id'));
    });
  });

  container.querySelectorAll('[data-locked-name]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onLockedClick(btn.getAttribute('data-locked-name'));
    });
  });
}

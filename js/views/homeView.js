import {
  getActivityStats,
  getDueSrsEntries,
  getLastSession,
  getLevelSummary,
} from '../storage.js';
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
    onContinueSession,
    onLockedClick,
    onOpenSearch,
    onOpenSrs,
    onOpenManage,
    onQuickPlacement,
    onNextWotd,
    onOpenWordDetail,
    onShowToast,
  }
) {
  const totalWordsAll = Object.values(wordCounts).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const grammarTotal = grammarLessons.length;
  const activity = getActivityStats();
  const lastSession = getLastSession();
  const dueEntries = getDueSrsEntries(allEntries);
  const dueCount = dueEntries.length;

  const dueCountByLevel = new Map();
  for (const item of dueEntries) {
    const lid = item.levelMeta.id;
    dueCountByLevel.set(lid, (dueCountByLevel.get(lid) || 0) + 1);
  }

  const validIdsByLevel = new Map();
  for (const entry of allEntries) {
    const lid = entry.levelMeta.id;
    const wid = entry.word.id;
    if (!validIdsByLevel.has(lid)) {
      validIdsByLevel.set(lid, new Set());
    }
    validIdsByLevel.get(lid).add(wid);
  }

  let hasAnyProgress = Boolean(lastSession) || activity.activeDays > 0;
  if (!hasAnyProgress) {
    for (const lvl of levels) {
      const s = getLevelSummary(lvl.id, wordCounts[lvl.id] || 0, validIdsByLevel.get(lvl.id) || null);
      if (s.mastered > 0 || s.review > 0 || s.mistakes > 0) {
        hasAnyProgress = true;
        break;
      }
    }
  }

  const goalPct = Math.min(100, Math.round((activity.todayCount / activity.dailyGoal) * 100));

  // 優先從具有完整釋義（英英定義＋搭配詞）的詞條中挑選每日一詞
  const richPool = allEntries.filter((e) => e.word.definitionEn);
  const wotdPool = richPool.length > 0 ? richPool : allEntries;
  const wotdEntry =
    wotdPool.length > 0 ? wotdPool[getDailySeedIndex(wotdPool.length, wotdOffset)] : null;

  const modeNameMap = {
    level: '課程總覽',
    flashcards: '單字卡',
    quiz: '選擇填空',
    mistakes: '錯題複習',
  };

  const miniDotsHtml = activity.last7Days
    .map((day) => {
      const cls = day.goalMet
        ? 'is-goal'
        : day.active
          ? 'is-active'
          : day.frozen
            ? 'is-frozen'
            : '';
      const sym = day.goalMet ? '✓' : day.active ? '•' : day.frozen ? '🧊' : '·';
      return `<span class="mini-day-dot ${cls} ${day.isToday ? 'is-today' : ''}" title="${escapeHtml(day.dateKey)}：${day.count} 字">${escapeHtml(day.dayLabel)}<em>${sym}</em></span>`;
    })
    .join('');

  const primaryGuideHtml = hasAnyProgress
    ? `
      <section class="start-guide-card" aria-label="今日學習儀表板與下一步引導">
        <div class="start-guide-card__top">
          <div class="streak-strip">
            <span class="streak-pill ${activity.streak > 0 ? 'is-lit' : ''}">🔥 連續學習 ${activity.streak} 天</span>
            <span class="streak-goal-text">
              今日目標：<strong>${activity.todayCount} / ${activity.dailyGoal} 字</strong>${activity.todayGoalMet ? ' ✅ 已達標' : ''}
            </span>
            ${
              activity.freezeUsedInLast7Days
                ? '<span class="status-badge status-badge--info">🧊 保底凍結保護中</span>'
                : ''
            }
          </div>
          <button type="button" id="btn-home-manage" class="pill-btn pill-btn--ghost mistake-remove-btn">
            ⚙️ 學習設定與詞庫
          </button>
        </div>

        <div class="progress-track" style="height:8px;">
          <div class="progress-fill" style="width:${goalPct}%;"></div>
        </div>

        <div class="mini-week-row" aria-label="近 7 天打卡概覽">
          ${miniDotsHtml}
        </div>

        <div class="start-guide-actions">
          ${
            dueCount > 0
              ? `
                <button type="button" id="btn-home-srs" class="btn btn--primary">
                  📅 開始今日智慧複習（${dueCount} 字）→
                </button>
              `
              : `
                <button type="button" id="btn-home-srs" class="btn btn--soft">
                  📅 今日智慧複習（目前 0 字到期）
                </button>
              `
          }
          ${
            lastSession && levels.some((l) => l.id === lastSession.levelId)
              ? `
                <button type="button" id="btn-continue-last" class="btn ${dueCount > 0 ? 'btn--soft' : 'btn--primary'}">
                  ▶️ 繼續上次：${escapeHtml(lastSession.levelName)}・${escapeHtml(modeNameMap[lastSession.mode] || '學習')}
                </button>
              `
              : `
                <button type="button" id="btn-quick-placement" class="btn btn--soft">
                  🎯 1 分鐘測驗定級
                </button>
              `
          }
        </div>
      </section>
    `
    : `
      <section class="start-guide-card" aria-label="新手第一步建議引導">
        <div class="start-guide-card__top">
          <div>
            <h2 class="start-guide-card__title">👋 第一次來？選一個最輕鬆的第一步</h2>
            <p class="section-hint">設定每日 10 字微目標，搭配遺忘曲線智慧排程，每天 3 分鐘穩穩記住單字。</p>
          </div>
          <button type="button" id="btn-home-manage" class="pill-btn pill-btn--ghost mistake-remove-btn">
            ⚙️ 學習設定與詞庫
          </button>
        </div>

        <div class="start-guide-actions">
          <button type="button" id="btn-starter-first" class="btn btn--primary">
            🚀 新手起點：從「初入門」開始 →
          </button>
          <button type="button" id="btn-quick-placement" class="btn btn--soft">
            🎯 不確定程度？1 分鐘快速定級
          </button>
        </div>
      </section>
    `;

  const wotdHtml = wotdEntry
    ? `
      <section class="wotd-card" aria-label="每日一詞">
        <div class="wotd-card__head">
          <div class="wotd-card__eyebrow">
            <span>🌟 每日精選單字</span>
            ${getCefrBadgeHtml(wotdEntry.word.cefr)}
            <span class="status-badge status-badge--info">${escapeHtml(wotdEntry.levelMeta.icon || '📘')} ${escapeHtml(wotdEntry.levelMeta.name)}</span>
          </div>
          <button type="button" id="btn-next-wotd" class="pill-btn pill-btn--ghost mistake-remove-btn">
            🎲 換一字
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
            <button type="button" class="accent-mini-btn accent-btn--us" data-speak="${escapeHtml(wotdEntry.word.example)}" data-accent="US" aria-label="朗讀每日精選例句">
              US 🔈
            </button>
          </div>
        </div>

        <div class="wotd-card__footer">
          <span class="section-hint">點擊單字可練口說跟讀、看字源與搭配詞</span>
          <button type="button" id="btn-wotd-detail" class="btn btn--soft" style="min-height:40px; padding:0.4rem 0.95rem;">
            📖 完整詞條與口說跟讀 →
          </button>
        </div>
      </section>
    `
    : '';

  function buildDynamicLevelBadge(level, summary, levelDue) {
    const pct = summary.total > 0 ? Math.round((summary.mastered / summary.total) * 100) : 0;
    if (levelDue > 0) {
      return `<span class="status-badge status-badge--review">📅 待複習 ${levelDue} 字</span>`;
    }
    if (summary.mistakes > 0) {
      return `<span class="status-badge status-badge--danger">🔁 錯題 ${summary.mistakes} 題</span>`;
    }
    if (summary.total > 0 && summary.mastered >= summary.total) {
      return '<span class="status-badge status-badge--open">🏆 已熟記 100%</span>';
    }
    if (summary.mastered > 0) {
      return `<span class="status-badge status-badge--info">📈 進行中 ${pct}%</span>`;
    }
    if (level.id === 'starter' && !hasAnyProgress) {
      return '<span class="status-badge status-badge--open">🌱 推薦新手</span>';
    }
    if (level.id === 'custom') {
      return '<span class="status-badge status-badge--info">📥 個人詞庫</span>';
    }
    return '<span class="status-badge status-badge--neutral">尚未開始</span>';
  }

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
        const levelDue = dueCountByLevel.get(level.id) || 0;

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
                  ${buildDynamicLevelBadge(level, summary, levelDue)}
                </div>
                <div class="level-card__title-row">
                  <h3 class="level-card__name">${escapeHtml(level.name)}</h3>
                  <span class="level-card__tag">${escapeHtml(level.badge || '')}</span>
                </div>
                <p class="level-card__subtitle">${escapeHtml(level.subtitle)}</p>
              </div>

              <div>
                <div class="level-card__meta">
                  <span>共 ${summary.total} 字</span>
                  <span>•</span>
                  <span>已熟記 ${summary.mastered}</span>
                  <span>•</span>
                  <span>錯題 ${summary.mistakes}</span>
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
      <span class="hero-banner__eyebrow">CEFR A1–C2・共 ${totalWordsAll} 字 ＋ ${grammarTotal} 堂文法課</span>
      <h1 class="hero-banner__title">查單字、練聽說、靠間隔重複真正記住</h1>
      <p class="hero-banner__desc">
        結合 UK／US 雙口音朗讀、口說跟讀、字源記憶與遺忘曲線複習，手機加入主畫面即可隨時離線學習。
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

    ${primaryGuideHtml}

    ${wotdHtml}

    <section aria-labelledby="levels-heading" style="margin-bottom: 1.85rem;">
      <div class="section-header">
        <h2 id="levels-heading" class="section-title">📚 分級升學線（初入門 → 大學）</h2>
        <span class="section-hint">由淺入深累積核心字彙，各級進度與錯題各自獨立</span>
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
              <span class="section-hint">貼近出國旅遊、跨國商務、托福雅思與自訂詞庫學習</span>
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

  container.querySelector('#btn-home-srs')?.addEventListener('click', onOpenSrs);
  container.querySelector('#btn-home-manage')?.addEventListener('click', () => onOpenManage('goal'));
  container.querySelector('#btn-quick-placement')?.addEventListener('click', onQuickPlacement);
  container.querySelector('#btn-starter-first')?.addEventListener('click', () => {
    onSelectLevel('starter');
  });
  container.querySelector('#btn-continue-last')?.addEventListener('click', () => {
    if (lastSession) onContinueSession?.(lastSession);
  });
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

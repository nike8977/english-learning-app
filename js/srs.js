/**
 * 輕量級 SM-2 遺忘曲線演算法模組
 * 評分等級：
 *   1 = 忘了（Again）-> 10 分鐘後（並於同輪隔 3~4 張即時重測）
 *   3 = 困難（Hard） -> 新卡 6 小時後當日重練；熟卡縮短成長倍率
 *   4 = 良好（Good） -> 標準記憶曲線（1 天 -> 4 天 -> 依難易度拉長）
 *   5 = 超簡單（Easy）-> 加速拉長間隔（4 天 -> 7 天 -> 加速拉長）
 */

export const SRS_QUALITY = {
  AGAIN: 1,
  HARD: 3,
  GOOD: 4,
  EASY: 5,
};

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function createDefaultSrsCard() {
  return {
    reps: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    lapses: 0,
    dueAt: 0,
    lastReviewedAt: null,
  };
}

export function computeNextSrsState(prevCard, quality, nowMs = Date.now()) {
  const base = prevCard ? { ...createDefaultSrsCard(), ...prevCard } : createDefaultSrsCard();
  const q = Number(quality);

  let reps = Number(base.reps) || 0;
  let intervalDays = Number(base.intervalDays) || 0;
  let easeFactor = Number(base.easeFactor) || 2.5;
  let lapses = Number(base.lapses) || 0;
  let dueAt = nowMs;

  if (q <= SRS_QUALITY.AGAIN) {
    reps = 0;
    intervalDays = 0;
    lapses += 1;
    easeFactor = Math.max(1.3, Number((easeFactor - 0.2).toFixed(2)));
    dueAt = nowMs + 10 * MINUTE_MS;
  } else {
    const delta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
    easeFactor = Math.max(1.3, Number((easeFactor + delta).toFixed(2)));

    if (reps === 0) {
      if (q === SRS_QUALITY.HARD) {
        // 新卡選「困難」：安排 6 小時後當日再複習，與「忘了（10 分鐘）」及「良好（1 天）」拉開明顯差距
        intervalDays = 0;
        dueAt = nowMs + 6 * HOUR_MS;
      } else if (q === SRS_QUALITY.GOOD) {
        intervalDays = 1;
        dueAt = nowMs + 1 * DAY_MS;
      } else {
        intervalDays = 4;
        dueAt = nowMs + 4 * DAY_MS;
      }
    } else if (reps === 1) {
      if (q === SRS_QUALITY.HARD) intervalDays = 2;
      else if (q === SRS_QUALITY.GOOD) intervalDays = 4;
      else intervalDays = 7;
      dueAt = nowMs + intervalDays * DAY_MS;
    } else {
      const baseDays = Math.max(1, intervalDays);
      const multiplier =
        q === SRS_QUALITY.HARD ? 1.2 : q === SRS_QUALITY.EASY ? easeFactor * 1.3 : easeFactor;
      intervalDays = Math.min(365, Math.max(baseDays + 1, Math.round(baseDays * multiplier)));
      dueAt = nowMs + intervalDays * DAY_MS;
    }

    reps += 1;
  }

  return {
    reps,
    intervalDays,
    easeFactor,
    lapses,
    dueAt,
    lastReviewedAt: new Date(nowMs).toISOString(),
  };
}

export function isSrsCardDue(card, nowMs = Date.now()) {
  if (!card || typeof card.dueAt !== 'number') return false;
  return card.dueAt <= nowMs;
}

function formatIntervalLabel(nextState, nowMs = Date.now()) {
  if (!nextState) return '今天';
  if ((nextState.intervalDays || 0) <= 0) {
    const diffMs = Math.max(MINUTE_MS, nextState.dueAt - nowMs);
    if (diffMs >= HOUR_MS) {
      return `${Math.round(diffMs / HOUR_MS)} 小時後`;
    }
    return `${Math.max(1, Math.round(diffMs / MINUTE_MS))} 分鐘後`;
  }
  if (nextState.intervalDays < 30) {
    return `${nextState.intervalDays} 天後`;
  }
  const months = (nextState.intervalDays / 30).toFixed(1).replace(/\.0$/, '');
  return `${months} 個月後`;
}

export function previewSrsIntervals(prevCard, nowMs = Date.now()) {
  return {
    again: formatIntervalLabel(computeNextSrsState(prevCard, SRS_QUALITY.AGAIN, nowMs), nowMs),
    hard: formatIntervalLabel(computeNextSrsState(prevCard, SRS_QUALITY.HARD, nowMs), nowMs),
    good: formatIntervalLabel(computeNextSrsState(prevCard, SRS_QUALITY.GOOD, nowMs), nowMs),
    easy: formatIntervalLabel(computeNextSrsState(prevCard, SRS_QUALITY.EASY, nowMs), nowMs),
  };
}

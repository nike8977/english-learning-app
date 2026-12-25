/**
 * 輕量級 SM-2 間隔重複（Spaced Repetition System）演算法模組
 * 評分等級：
 *   1 = 忘了（Again）-> 10 分鐘後重測，重置連續次數
 *   3 = 困難（Hard） -> 較短間隔複習
 *   4 = 良好（Good） -> 標準記憶曲線拉長間隔
 *   5 = 超簡單（Easy）-> 加速拉長間隔
 */

export const SRS_QUALITY = {
  AGAIN: 1,
  HARD: 3,
  GOOD: 4,
  EASY: 5,
};

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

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
    // SM-2 ease factor update
    const delta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
    easeFactor = Math.max(1.3, Number((easeFactor + delta).toFixed(2)));

    if (reps === 0) {
      if (q === SRS_QUALITY.HARD) intervalDays = 1;
      else if (q === SRS_QUALITY.GOOD) intervalDays = 1;
      else intervalDays = 4;
    } else if (reps === 1) {
      if (q === SRS_QUALITY.HARD) intervalDays = 2;
      else if (q === SRS_QUALITY.GOOD) intervalDays = 4;
      else intervalDays = 7;
    } else {
      const multiplier =
        q === SRS_QUALITY.HARD ? 1.2 : q === SRS_QUALITY.EASY ? easeFactor * 1.3 : easeFactor;
      intervalDays = Math.max(intervalDays + 1, Math.round(intervalDays * multiplier));
    }

    reps += 1;
    intervalDays = Math.min(365, intervalDays);
    dueAt = nowMs + intervalDays * DAY_MS;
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
    const mins = Math.max(1, Math.round((nextState.dueAt - nowMs) / MINUTE_MS));
    return `${mins} 分鐘後`;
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

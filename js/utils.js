export function escapeHtml(text) {
  return String(text ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * 從同級題庫隨機抽出 3 個不同單字的中文干擾選項，與正確答案混合成 4 選 1
 */
export function buildChoices(targetWord, allLevelWords) {
  const distractors = shuffleArray(
    allLevelWords.filter(
      (item) => item.id !== targetWord.id && item.meaning !== targetWord.meaning
    )
  ).slice(0, 3);

  return shuffleArray([targetWord, ...distractors]).map((item) => ({
    wordId: item.id,
    meaning: item.meaning,
    pos: item.pos,
    isCorrect: item.id === targetWord.id,
  }));
}

/**
 * 將例句中的目標單字替換為視覺挖空（不分大小寫、整字比對，避免 HTML 跳脫字元破壞單字邊界）
 */
export function buildBlankedSentenceHtml(example, targetWord) {
  const rawExample = String(example ?? '');
  const cleanTarget = String(targetWord ?? '').trim();
  const blankHtml = '<span class="blank-slot" aria-label="挖空單字">________</span>';

  if (!cleanTarget) {
    return `${escapeHtml(rawExample)} ${blankHtml}`;
  }

  const regex = new RegExp(`\\b${escapeRegex(cleanTarget)}\\b`, 'gi');
  let lastIndex = 0;
  let matched = false;
  let result = '';

  for (const match of rawExample.matchAll(regex)) {
    matched = true;
    const idx = match.index ?? 0;
    result += escapeHtml(rawExample.slice(lastIndex, idx));
    result += blankHtml;
    lastIndex = idx + match[0].length;
  }

  if (!matched) {
    return `${escapeHtml(rawExample)} ${blankHtml}`;
  }

  result += escapeHtml(rawExample.slice(lastIndex));
  return result;
}

/**
 * 產生填空提示：首字母 + 剩餘字數底線（例如 apple -> a _ _ _ _）
 */
export function buildWordHint(word) {
  const clean = String(word || '').trim();
  if (!clean) return '';
  let revealedFirst = false;
  return Array.from(clean)
    .map((ch) => {
      if (ch === ' ' || ch === '-') return ch;
      if (!revealedFirst) {
        revealedFirst = true;
        return ch;
      }
      return '_';
    })
    .join(' ');
}

export function getCefrBadgeHtml(cefr) {
  if (!cefr) return '';
  const code = String(cefr).toUpperCase();
  return `<span class="cefr-badge cefr-badge--${escapeHtml(code.toLowerCase())}" title="CEFR 歐洲語言分級 ${escapeHtml(code)}">${escapeHtml(code)}</span>`;
}

export function getStatusBadgeHtml(status, { showUnmarked = false } = {}) {
  if (status === 'mastered') {
    return '<span class="status-badge status-badge--open">✅ 已熟記</span>';
  }
  if (status === 'review') {
    return '<span class="status-badge status-badge--review">⭐ 需加強</span>';
  }
  return showUnmarked ? '<span class="status-badge status-badge--neutral">未標記</span>' : '';
}

export function renderShadowingResultHtml(result) {
  if (!result) return '';
  if (result.error) {
    return `<div class="shadowing-result shadowing-result--error" role="status">${escapeHtml(result.error)}</div>`;
  }
  const badgeClass =
    result.score >= 85
      ? 'status-badge--open'
      : result.score >= 55
        ? 'status-badge--review'
        : 'status-badge--danger';
  const tokensHtml = (result.tokens || [])
    .map(
      (t) =>
        `<span class="shadow-token ${t.matched ? 'is-hit' : 'is-miss'}">${escapeHtml(t.word)}</span>`
    )
    .join(' ');
  return `
    <div class="shadowing-result" role="status" aria-live="polite">
      <div class="shadowing-result__head">
        <span class="status-badge ${badgeClass}">🎤 跟讀相符度 ${result.score}%</span>
        <span class="section-hint">辨識結果：「${escapeHtml(result.transcript || '')}」</span>
      </div>
      <div class="shadowing-tokens">${tokensHtml}</div>
    </div>
  `;
}

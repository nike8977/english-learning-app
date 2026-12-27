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

export function renderUnsupportedShadowingHintHtml() {
  return '<p class="shadowing-unsupported-hint">🎤 此瀏覽器不支援語音辨識，改用 Chrome、Edge 或 Safari 即可練習口說跟讀。</p>';
}

let activeConfirmEl = null;
let activeConfirmEsc = null;

export function closeConfirmDialog() {
  if (activeConfirmEl) {
    activeConfirmEl.remove();
    activeConfirmEl = null;
  }
  if (activeConfirmEsc) {
    window.removeEventListener('keydown', activeConfirmEsc);
    activeConfirmEsc = null;
  }
}

export function openConfirmDialog({
  title = '請確認操作',
  message = '',
  confirmLabel = '確定執行',
  cancelLabel = '取消',
  danger = false,
  onConfirm,
}) {
  closeConfirmDialog();
  const prevFocus = document.activeElement;

  const backdrop = document.createElement('div');
  backdrop.className = 'dict-modal-backdrop';
  backdrop.setAttribute('role', 'alertdialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', title);

  backdrop.innerHTML = `
    <div class="confirm-dialog-card">
      <h3 class="confirm-dialog-card__title">${escapeHtml(title)}</h3>
      <p class="confirm-dialog-card__msg">${escapeHtml(message)}</p>
      <div class="confirm-dialog-card__actions">
        <button type="button" id="btn-confirm-cancel" class="pill-btn pill-btn--ghost">
          ${escapeHtml(cancelLabel)}
        </button>
        <button type="button" id="btn-confirm-ok" class="btn ${danger ? 'btn--danger-outline' : 'btn--primary'}">
          ${escapeHtml(confirmLabel)}
        </button>
      </div>
    </div>
  `;

  const restoreAndClose = () => {
    closeConfirmDialog();
    if (prevFocus && typeof prevFocus.focus === 'function' && prevFocus.isConnected) {
      prevFocus.focus({ preventScroll: true });
    }
  };

  backdrop.querySelector('#btn-confirm-cancel')?.addEventListener('click', restoreAndClose);
  backdrop.querySelector('#btn-confirm-ok')?.addEventListener('click', () => {
    restoreAndClose();
    onConfirm?.();
  });
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) restoreAndClose();
  });

  activeConfirmEsc = (e) => {
    if (e.key === 'Escape') restoreAndClose();
  };
  window.addEventListener('keydown', activeConfirmEsc);

  document.body.appendChild(backdrop);
  activeConfirmEl = backdrop;
  backdrop.querySelector('#btn-confirm-cancel')?.focus({ preventScroll: true });
}

const CHOICE_KEY_MAP = {
  '1': 0,
  '2': 1,
  '3': 2,
  '4': 3,
  a: 0,
  b: 1,
  c: 2,
  d: 3,
};

export function getChoiceIndexFromKey(key) {
  const normalized = String(key || '').toLowerCase();
  return Object.prototype.hasOwnProperty.call(CHOICE_KEY_MAP, normalized)
    ? CHOICE_KEY_MAP[normalized]
    : null;
}

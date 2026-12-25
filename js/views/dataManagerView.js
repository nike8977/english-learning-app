import {
  addCustomWords,
  clearCustomWords,
  deleteCustomWord,
  exportAllUserData,
  getActivityStats,
  getCustomWords,
  importAllUserData,
  setDailyGoal,
} from '../storage.js';
import { escapeHtml } from '../utils.js';

function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function parseCustomDeckText(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return [];

  // 支援 JSON 陣列或 { words: [...] }
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.words)) return parsed.words;
    throw new Error('JSON 格式需為單字陣列 [...] 或包含 words 欄位的物件。');
  }

  // 支援 CSV：word,meaning,pos,unit,cefr,example,exampleZh
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstCols = parseCsvLine(lines[0]).map((c) => c.toLowerCase());
  const hasHeader = firstCols.includes('word') && firstCols.includes('meaning');
  const startIdx = hasHeader ? 1 : 0;

  const items = [];
  for (let i = startIdx; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (hasHeader) {
      const obj = {};
      firstCols.forEach((key, idx) => {
        if (cols[idx]) obj[key] = cols[idx];
      });
      if (obj.word && obj.meaning) {
        items.push({
          word: obj.word,
          meaning: obj.meaning,
          pos: obj.pos || 'n.',
          unit: obj.unit || '我的自訂單字',
          cefr: obj.cefr || 'B1',
          phonetic: obj.phonetic || '',
          example: obj.example || '',
          exampleZh: obj.examplezh || obj.exampleZh || '',
        });
      }
    } else if (cols.length >= 2) {
      items.push({
        word: cols[0],
        meaning: cols[1],
        pos: cols[2] || 'n.',
        unit: cols[3] || '我的自訂單字',
        cefr: cols[4] || 'B1',
        example: cols[5] || '',
        exampleZh: cols[6] || '',
      });
    }
  }
  return items;
}

function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function mountDataManagerView(
  container,
  { onBackHome, onDataReloaded, onOpenCustomLevel, onShowToast }
) {
  function render() {
    const activity = getActivityStats();
    const customWords = getCustomWords();
    const goalOptions = [5, 10, 20, 30];

    const customListHtml =
      customWords.length > 0
        ? `
          <div class="custom-words-list">
            ${customWords
              .slice(0, 30)
              .map(
                (w) => `
                <div class="custom-word-row">
                  <div>
                    <strong>${escapeHtml(w.word)}</strong>
                    <span class="pos-tag">${escapeHtml(w.pos)}</span>
                    <span>${escapeHtml(w.meaning)}</span>
                    <span class="section-hint">（${escapeHtml(w.unit)}）</span>
                  </div>
                  <button type="button" class="pill-btn pill-btn--ghost mistake-remove-btn" data-del-custom="${escapeHtml(w.id)}">刪除</button>
                </div>
              `
              )
              .join('')}
            ${
              customWords.length > 30
                ? `<p class="section-hint" style="margin-top:0.4rem;">僅預覽前 30 筆，完整 ${customWords.length} 字可進入「自訂單字本」檢視。</p>`
                : ''
            }
          </div>
        `
        : `<p class="section-hint">尚未匯入自訂單字。支援匯入學測、多益 TOEIC 或個人筆記單字，匯入後可直接練單字卡、測驗與 SRS 複習。</p>`;

    container.innerHTML = `
      <div class="subpage-header">
        <div class="subpage-header__title-group">
          <button type="button" id="btn-manage-home" class="pill-btn pill-btn--ghost">← 回首頁</button>
          <h1 class="subpage-title">⚙️ 學習目標、備份與自訂單字本</h1>
        </div>
      </div>

      <div class="grammar-detail-wrap">
        <section class="grammar-section-card">
          <h2 class="grammar-section-card__title">🔥 每日學習目標與連續天數（Streak）</h2>
          <div class="stats-grid" style="margin-bottom:0.9rem;">
            <div class="stat-box">
              <div class="stat-box__label">連續學習天數</div>
              <div class="stat-box__value stat-box__value--primary">${activity.streak} 天</div>
            </div>
            <div class="stat-box">
              <div class="stat-box__label">今日已學習</div>
              <div class="stat-box__value stat-box__value--success">${activity.todayCount} / ${activity.dailyGoal}</div>
            </div>
            <div class="stat-box">
              <div class="stat-box__label">歷史最長連續</div>
              <div class="stat-box__value">${activity.bestStreak} 天</div>
            </div>
            <div class="stat-box">
              <div class="stat-box__label">累積學習日數</div>
              <div class="stat-box__value">${activity.activeDays} 天</div>
            </div>
          </div>

          <p class="section-hint" style="margin-bottom:0.6rem;">選擇每日目標題數（完成單字卡標記、測驗、挑戰或 SRS 複習皆會自動累積）：</p>
          <div class="filter-pills" role="group" aria-label="選擇每日學習目標">
            ${goalOptions
              .map(
                (g) => `
                <button
                  type="button"
                  class="filter-pill ${activity.dailyGoal === g ? 'is-active' : ''}"
                  data-daily-goal="${g}"
                  aria-pressed="${activity.dailyGoal === g ? 'true' : 'false'}"
                >
                  每日 ${g} 字
                </button>
              `
              )
              .join('')}
          </div>
        </section>

        <section class="grammar-section-card">
          <h2 class="grammar-section-card__title">💾 學習進度備份與換機還原（JSON）</h2>
          <p class="section-hint" style="margin-bottom:0.9rem;">
            本工具所有進度皆保存於目前瀏覽器本機（無須帳號登入）。若要<strong>換手機、換瀏覽器，或擔心清除瀏覽器快取造成進度歸零</strong>，請定期下載 JSON 備份檔保存。
          </p>
          <div class="summary-actions" style="justify-content:flex-start;">
            <button type="button" id="btn-export-backup" class="btn btn--primary">
              ⬇️ 匯出完整學習紀錄（JSON）
            </button>
            <label class="btn btn--soft" for="input-import-backup" style="cursor:pointer;">
              ⬆️ 匯入備份檔還原進度
            </label>
            <input id="input-import-backup" type="file" accept=".json,application/json" class="sr-only" />
          </div>
        </section>

        <section class="grammar-section-card">
          <div class="subpage-header" style="margin-bottom:0.75rem;">
            <h2 class="grammar-section-card__title" style="margin-bottom:0;">📥 自訂單字本匯入（CSV / JSON）</h2>
            <span class="status-badge status-badge--info">目前共 ${customWords.length} 字</span>
          </div>

          <p class="section-hint" style="margin-bottom:0.75rem;">
            每行一筆，欄位依序為 <code>英文,中文,詞性,單元,CEFR,英文例句,中文翻譯</code>（前兩欄必填，其餘可略過），也支援直接貼上 JSON 陣列或上傳 CSV 檔。
          </p>

          <div class="summary-actions" style="justify-content:flex-start; margin-bottom:0.75rem;">
            <button type="button" id="btn-download-csv-sample" class="pill-btn pill-btn--ghost">
              📄 下載 CSV 範例範本
            </button>
            <label class="pill-btn pill-btn--rate" for="input-custom-file" style="cursor:pointer;">
              📂 上傳 CSV / JSON 檔案
            </label>
            <input id="input-custom-file" type="file" accept=".csv,.json,.txt,text/csv,application/json" class="sr-only" />
            ${
              customWords.length > 0
                ? `<button type="button" id="btn-open-custom-level" class="pill-btn pill-btn--rate">🚀 開始練習自訂單字本 →</button>`
                : ''
            }
          </div>

          <label for="textarea-custom-import" class="sr-only">貼上 CSV 或 JSON 自訂單字</label>
          <textarea
            id="textarea-custom-import"
            class="custom-import-textarea"
            rows="4"
            placeholder="範例：&#10;deadline,截止日期,n.,多益必背,B1,Please submit the report before the deadline.,請在截止日期前繳交報告。&#10;itinerary,行程表,n.,旅遊筆記,B2"
          ></textarea>

          <div class="summary-actions" style="justify-content:space-between; margin-top:0.75rem; margin-bottom:1rem;">
            <button type="button" id="btn-import-custom-text" class="btn btn--primary">
              ➕ 匯入上述單字
            </button>
            ${
              customWords.length > 0
                ? `<button type="button" id="btn-clear-custom-words" class="btn btn--danger-outline">🗑️ 清空全部自訂單字</button>`
                : ''
            }
          </div>

          ${customListHtml}
        </section>
      </div>
    `;

    container.querySelector('#btn-manage-home')?.addEventListener('click', onBackHome);

    container.querySelectorAll('[data-daily-goal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const goal = Number(btn.getAttribute('data-daily-goal'));
        setDailyGoal(goal);
        onShowToast(`已將每日學習目標調整為 ${goal} 字！`);
        render();
      });
    });

    container.querySelector('#btn-export-backup')?.addEventListener('click', () => {
      const payload = exportAllUserData();
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerDownload(
        `le-xue-english-backup-${dateStr}.json`,
        JSON.stringify(payload, null, 2),
        'application/json;charset=utf-8'
      );
      onShowToast('已下載完整學習紀錄備份檔！');
    });

    container.querySelector('#input-import-backup')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const confirmed = window.confirm(
          '匯入備份檔將會還原你的進度、SRS 複習排程、收藏、錯題與自訂單字，確定要覆蓋目前裝置的紀錄嗎？'
        );
        if (!confirmed) {
          e.target.value = '';
          return;
        }
        const res = importAllUserData(parsed);
        if (!res.ok) {
          onShowToast(res.error);
        } else {
          onShowToast('✅ 學習進度與設定已成功還原！');
          onDataReloaded?.();
          render();
        }
      } catch {
        onShowToast('備份檔解析失敗，請確認選擇的是有效的 JSON 檔。');
      }
      e.target.value = '';
    });

    container.querySelector('#btn-download-csv-sample')?.addEventListener('click', () => {
      const sample = [
        'word,meaning,pos,unit,cefr,example,exampleZh',
        'reimburse,報銷；補償費用,v.,多益商務,B2,The company will reimburse your travel expenses.,公司將會報銷你的差旅費用。',
        'itinerary,旅遊行程表,n.,出國必備,B2,Please double-check the flight times on your itinerary.,請再次確認你行程表上的班機時間。',
      ].join('\n');
      triggerDownload('custom-words-sample.csv', `\uFEFF${sample}`, 'text/csv;charset=utf-8');
      onShowToast('已下載 CSV 範本檔，可用 Excel 或記事本編輯後匯入！');
    });

    function runCustomImport(rawText) {
      try {
        const items = parseCustomDeckText(rawText);
        if (items.length === 0) {
          onShowToast('找不到可匯入的單字，請確認每行至少有「英文,中文」。');
          return;
        }
        const res = addCustomWords(items);
        onDataReloaded?.();
        onShowToast(
          `匯入完成：新增 ${res.added} 字${res.skipped > 0 ? `（略過重複或格式不完整 ${res.skipped} 筆）` : ''}！`
        );
        render();
      } catch (err) {
        onShowToast(`匯入失敗：${err.message}`);
      }
    }

    container.querySelector('#btn-import-custom-text')?.addEventListener('click', () => {
      const val = container.querySelector('#textarea-custom-import')?.value || '';
      runCustomImport(val);
    });

    container.querySelector('#input-custom-file')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      runCustomImport(text);
      e.target.value = '';
    });

    container.querySelector('#btn-open-custom-level')?.addEventListener('click', () => {
      onOpenCustomLevel?.();
    });

    container.querySelectorAll('[data-del-custom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        deleteCustomWord(btn.getAttribute('data-del-custom'));
        onDataReloaded?.();
        onShowToast('已刪除該筆自訂單字');
        render();
      });
    });

    container.querySelector('#btn-clear-custom-words')?.addEventListener('click', () => {
      const ok = window.confirm('確定要清空所有自訂單字與其學習進度嗎？此動作無法復原。');
      if (!ok) return;
      clearCustomWords();
      onDataReloaded?.();
      onShowToast('已清空自訂單字本');
      render();
    });
  }

  render();

  return {
    destroy() {},
  };
}

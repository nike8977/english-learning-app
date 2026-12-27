import {
  SRS_QUALITY,
  computeNextSrsState,
  isSrsCardDue,
} from './srs.js';

const KEYS = {
  PROGRESS: 'engApp_v1_progress',
  MISTAKES: 'engApp_v1_mistakes',
  SETTINGS: 'engApp_v1_settings',
  GRAMMAR: 'engApp_v1_grammar',
  SAVED: 'engApp_v1_saved',
  RECENT: 'engApp_v1_recent',
  SCORES: 'engApp_v1_scores',
  SRS: 'engApp_v1_srs',
  ACTIVITY: 'engApp_v1_activity',
  CUSTOM_WORDS: 'engApp_v1_custom_words',
};

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readJSON(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback)) {
      return Array.isArray(parsed) ? parsed : fallback;
    }
    return isPlainObject(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function getTheme() {
  const settings = readJSON(KEYS.SETTINGS, { theme: 'dark' });
  return settings.theme === 'light' ? 'light' : 'dark';
}

export function setTheme(theme) {
  const normalized = theme === 'light' ? 'light' : 'dark';
  const settings = readJSON(KEYS.SETTINGS, {});
  settings.theme = normalized;
  writeJSON(KEYS.SETTINGS, settings);
  return normalized;
}

export function getSpeechRate() {
  const settings = readJSON(KEYS.SETTINGS, { speechRate: 1.0 });
  return settings.speechRate === 0.7 ? 0.7 : 1.0;
}

export function setSpeechRate(rate) {
  const normalized = rate === 0.7 ? 0.7 : 1.0;
  const settings = readJSON(KEYS.SETTINGS, {});
  settings.speechRate = normalized;
  writeJSON(KEYS.SETTINGS, settings);
  return normalized;
}

export function getSpeechEngine() {
  const settings = readJSON(KEYS.SETTINGS, { speechEngine: 'auto' });
  if (settings.speechEngine === 'online' || settings.speechEngine === 'system') {
    return settings.speechEngine;
  }
  return 'auto';
}

export function setSpeechEngine(engine) {
  const normalized =
    engine === 'online' || engine === 'system' ? engine : 'auto';
  const settings = readJSON(KEYS.SETTINGS, {});
  settings.speechEngine = normalized;
  writeJSON(KEYS.SETTINGS, settings);
  return normalized;
}

export function getAllProgressMap() {
  return readJSON(KEYS.PROGRESS, {});
}

export function getLevelProgress(levelId) {
  const all = readJSON(KEYS.PROGRESS, {});
  return isPlainObject(all[levelId]) ? { ...all[levelId] } : {};
}

export function setWordStatus(levelId, wordId, status) {
  const all = readJSON(KEYS.PROGRESS, {});
  if (!isPlainObject(all[levelId])) {
    all[levelId] = {};
  }

  if (status === 'mastered' || status === 'review') {
    all[levelId][wordId] = status;
  } else {
    delete all[levelId][wordId];
  }

  writeJSON(KEYS.PROGRESS, all);
  return all[levelId];
}

export function getLevelMistakes(levelId) {
  const all = readJSON(KEYS.MISTAKES, {});
  return isPlainObject(all[levelId]) ? { ...all[levelId] } : {};
}

export function addMistake(levelId, wordId) {
  const all = readJSON(KEYS.MISTAKES, {});
  if (!isPlainObject(all[levelId])) {
    all[levelId] = {};
  }

  const prev = all[levelId][wordId];
  all[levelId][wordId] = {
    wrongCount: (prev?.wrongCount || 0) + 1,
    lastWrongAt: new Date().toISOString(),
  };

  writeJSON(KEYS.MISTAKES, all);
  return all[levelId];
}

export function removeMistake(levelId, wordId) {
  const all = readJSON(KEYS.MISTAKES, {});
  if (isPlainObject(all[levelId]) && all[levelId][wordId]) {
    delete all[levelId][wordId];
    writeJSON(KEYS.MISTAKES, all);
  }
  return isPlainObject(all[levelId]) ? all[levelId] : {};
}

export function getLevelSummary(levelId, totalWords = 0, validWordIds = null) {
  const progress = getLevelProgress(levelId);
  const mistakes = getLevelMistakes(levelId);
  const validSet = validWordIds
    ? validWordIds instanceof Set
      ? validWordIds
      : new Set(validWordIds)
    : null;

  let mastered = 0;
  let review = 0;

  for (const [wordId, status] of Object.entries(progress)) {
    if (validSet && !validSet.has(wordId)) continue;
    if (status === 'mastered') mastered += 1;
    if (status === 'review') review += 1;
  }

  const mistakeCount = validSet
    ? Object.keys(mistakes).filter((wordId) => validSet.has(wordId)).length
    : Object.keys(mistakes).length;

  return {
    total: totalWords,
    mastered,
    review,
    mistakes: mistakeCount,
  };
}

export function resetLevelData(levelId) {
  const progressAll = readJSON(KEYS.PROGRESS, {});
  const mistakesAll = readJSON(KEYS.MISTAKES, {});
  const srsAll = readJSON(KEYS.SRS, {});
  delete progressAll[levelId];
  delete mistakesAll[levelId];
  for (const key of Object.keys(srsAll)) {
    if (key.startsWith(`${levelId}::`)) {
      delete srsAll[key];
    }
  }
  writeJSON(KEYS.PROGRESS, progressAll);
  writeJSON(KEYS.MISTAKES, mistakesAll);
  writeJSON(KEYS.SRS, srsAll);
}

export function getGrammarProgress() {
  return readJSON(KEYS.GRAMMAR, {});
}

export function setGrammarCompleted(lessonId, completed) {
  const all = readJSON(KEYS.GRAMMAR, {});
  if (completed) {
    all[lessonId] = { completed: true, updatedAt: new Date().toISOString() };
  } else {
    delete all[lessonId];
  }
  writeJSON(KEYS.GRAMMAR, all);
  return all;
}

/* 我的收藏單字本（Saved Words） */
export function getSavedWords() {
  return readJSON(KEYS.SAVED, []).filter(
    (item) =>
      isPlainObject(item) &&
      typeof item.levelId === 'string' &&
      typeof item.wordId === 'string'
  );
}

export function isWordSaved(levelId, wordId) {
  return getSavedWords().some(
    (item) => item.levelId === levelId && item.wordId === wordId
  );
}

export function toggleSavedWord(levelId, wordId) {
  const list = getSavedWords();
  const existsIdx = list.findIndex(
    (item) => item.levelId === levelId && item.wordId === wordId
  );
  let saved = false;
  if (existsIdx >= 0) {
    list.splice(existsIdx, 1);
    saved = false;
  } else {
    list.unshift({
      levelId,
      wordId,
      savedAt: new Date().toISOString(),
    });
    saved = true;
  }
  writeJSON(KEYS.SAVED, list);
  return { saved, count: list.length };
}

/* 最近查詢單字（Recent Lookups） */
export function getRecentLookups() {
  return readJSON(KEYS.RECENT, []).filter(
    (item) =>
      isPlainObject(item) &&
      typeof item.levelId === 'string' &&
      typeof item.wordId === 'string' &&
      typeof item.word === 'string'
  );
}

export function addRecentLookup(levelId, wordId, wordText) {
  const list = getRecentLookups().filter(
    (item) => !(item.levelId === levelId && item.wordId === wordId)
  );
  list.unshift({
    levelId,
    wordId,
    word: wordText,
    viewedAt: new Date().toISOString(),
  });
  writeJSON(KEYS.RECENT, list.slice(0, 12));
}

export function clearRecentLookups() {
  writeJSON(KEYS.RECENT, []);
}

/* 文字挑戰館最高分（Game High Scores） */
export function getGameHighScores() {
  return readJSON(KEYS.SCORES, {});
}

export function saveGameHighScore(gameKey, score) {
  const all = getGameHighScores();
  const safeScore = Math.max(0, Number(score) || 0);
  const prev = Math.max(0, Number(all[gameKey]) || 0);
  const best = Math.max(prev, safeScore);
  all[gameKey] = best;
  writeJSON(KEYS.SCORES, all);
  return { best, isNewRecord: safeScore > prev };
}

/* =========================================================
   上次學習紀錄（Continue Where You Left Off）
   ========================================================= */
export function getLastSession() {
  const settings = readJSON(KEYS.SETTINGS, {});
  if (!isPlainObject(settings.lastSession) || typeof settings.lastSession.levelId !== 'string') {
    return null;
  }
  return { ...settings.lastSession };
}

export function setLastSession({ levelId, levelName, unit = 'ALL', mode = 'level' }) {
  if (!levelId) return null;
  const settings = readJSON(KEYS.SETTINGS, {});
  settings.lastSession = {
    levelId,
    levelName: String(levelName || levelId),
    unit: String(unit || 'ALL'),
    mode: String(mode || 'level'),
    updatedAt: new Date().toISOString(),
  };
  writeJSON(KEYS.SETTINGS, settings);
  return settings.lastSession;
}

/* =========================================================
   SRS 間隔重複卡片儲存（Spaced Repetition）
   ========================================================= */
function getAllSrsCards() {
  const raw = readJSON(KEYS.SRS, {});
  const clean = {};
  for (const [key, val] of Object.entries(raw)) {
    if (isPlainObject(val) && typeof val.dueAt === 'number') {
      clean[key] = val;
    }
  }
  return clean;
}

export function recordSrsOutcome(levelId, wordId, quality, nowMs = Date.now()) {
  const key = `${levelId}::${wordId}`;
  const all = getAllSrsCards();
  const next = computeNextSrsState(all[key], quality, nowMs);
  all[key] = next;
  writeJSON(KEYS.SRS, all);

  // 同步更新字卡熟練度標記，維持 SRS 與級別統計一致
  if (quality <= SRS_QUALITY.AGAIN) {
    setWordStatus(levelId, wordId, 'review');
  } else if (next.reps >= 2 || quality === SRS_QUALITY.EASY) {
    setWordStatus(levelId, wordId, 'mastered');
  }

  return next;
}

export function getDueSrsEntries(allEntries, nowMs = Date.now()) {
  const srsMap = getAllSrsCards();
  const due = [];

  for (const entry of allEntries) {
    const key = `${entry.levelMeta.id}::${entry.word.id}`;
    const card = srsMap[key];
    if (card && isSrsCardDue(card, nowMs)) {
      due.push({ ...entry, srsCard: card, srsKey: key });
    }
  }

  // 若尚未建立過 SRS 卡片，但已有「錯題本」或「需加強」標記，也一併納入待複習清單
  const existingKeys = new Set(due.map((d) => d.srsKey));
  const progressAll = readJSON(KEYS.PROGRESS, {});
  const mistakesAll = readJSON(KEYS.MISTAKES, {});

  for (const entry of allEntries) {
    const lid = entry.levelMeta.id;
    const wid = entry.word.id;
    const key = `${lid}::${wid}`;
    if (existingKeys.has(key) || srsMap[key]) continue;
    const isMistake = isPlainObject(mistakesAll[lid]) && Boolean(mistakesAll[lid][wid]);
    const isReview = isPlainObject(progressAll[lid]) && progressAll[lid][wid] === 'review';
    if (isMistake || isReview) {
      due.push({ ...entry, srsCard: null, srsKey: key });
      existingKeys.add(key);
    }
  }

  // 優先排最逾期與錯題次數較高者
  due.sort((a, b) => (a.srsCard?.dueAt || 0) - (b.srsCard?.dueAt || 0));
  return due;
}

/* =========================================================
   每日目標、每週保底凍結與近 7 日打卡統計
   ========================================================= */
const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

function formatLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getActivityStats() {
  const raw = readJSON(KEYS.ACTIVITY, {});
  const dailyGoal = [5, 10, 20, 30].includes(Number(raw.dailyGoal))
    ? Number(raw.dailyGoal)
    : 10;
  const dailyLog = isPlainObject(raw.dailyLog) ? raw.dailyLog : {};

  const activeKeysSorted = Object.keys(dailyLog)
    .filter((k) => (Number(dailyLog[k]) || 0) > 0)
    .sort();
  const earliestActiveKey = activeKeysSorted[0] || null;

  const today = new Date();
  const todayKey = formatLocalDateKey(today);
  const todayCount = Math.max(0, Number(dailyLog[todayKey]) || 0);

  // 計算連續學習天數（支援每 7 天最多 1 次「保底凍結」：若漏練 1 天且之前已有打卡紀錄，自動保住連續天數）
  let streak = 0;
  const frozenKeys = new Set();
  let daysSinceLastFreeze = 999;

  const cursor = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (todayCount === 0) {
    cursor.setDate(cursor.getDate() - 1);
  }

  for (let step = 0; step < 3650; step += 1) {
    const key = formatLocalDateKey(cursor);
    if (!earliestActiveKey || key < earliestActiveKey) {
      break;
    }
    const cnt = Number(dailyLog[key]) || 0;
    if (cnt > 0) {
      streak += 1;
      daysSinceLastFreeze += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else if (daysSinceLastFreeze >= 7 && key > earliestActiveKey) {
      // 啟動每週 1 次保底凍結：不中斷連續紀錄，但凍結日本身不灌水天數
      frozenKeys.add(key);
      daysSinceLastFreeze = 0;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }

  // 近 7 天打卡點點圖（由 6 天前到今天）
  const last7Days = [];
  let freezeUsedInLast7Days = false;
  for (let offset = 6; offset >= 0; offset -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const key = formatLocalDateKey(d);
    const count = Math.max(0, Number(dailyLog[key]) || 0);
    const frozen = frozenKeys.has(key);
    if (frozen) freezeUsedInLast7Days = true;
    last7Days.push({
      dateKey: key,
      dayLabel: offset === 0 ? '今' : WEEKDAY_LABELS[d.getDay()],
      isToday: offset === 0,
      count,
      active: count > 0,
      goalMet: count >= dailyGoal,
      frozen,
    });
  }

  const bestStreak = Math.max(streak, Number(raw.bestStreak) || 0);
  const activeDays = activeKeysSorted.length;

  return {
    todayKey,
    todayCount,
    dailyGoal,
    todayGoalMet: todayCount >= dailyGoal,
    streak,
    bestStreak,
    activeDays,
    last7Days,
    freezeUsedInLast7Days,
    freezeAvailable: !freezeUsedInLast7Days,
  };
}

export function recordStudyActivity(amount = 1) {
  const delta = Math.max(1, Number(amount) || 1);
  const raw = readJSON(KEYS.ACTIVITY, {});
  const dailyLog = isPlainObject(raw.dailyLog) ? { ...raw.dailyLog } : {};
  const todayKey = formatLocalDateKey(new Date());
  dailyLog[todayKey] = (Number(dailyLog[todayKey]) || 0) + delta;

  const updated = {
    dailyGoal: [5, 10, 20, 30].includes(Number(raw.dailyGoal)) ? Number(raw.dailyGoal) : 10,
    dailyLog,
    bestStreak: Number(raw.bestStreak) || 0,
  };
  writeJSON(KEYS.ACTIVITY, updated);

  const stats = getActivityStats();
  if (stats.streak > updated.bestStreak) {
    updated.bestStreak = stats.streak;
    writeJSON(KEYS.ACTIVITY, updated);
  }
  return stats;
}

export function setDailyGoal(goal) {
  const normalized = [5, 10, 20, 30].includes(Number(goal)) ? Number(goal) : 10;
  const raw = readJSON(KEYS.ACTIVITY, {});
  const updated = {
    dailyGoal: normalized,
    dailyLog: isPlainObject(raw.dailyLog) ? raw.dailyLog : {},
    bestStreak: Number(raw.bestStreak) || 0,
  };
  writeJSON(KEYS.ACTIVITY, updated);
  return getActivityStats();
}

/* =========================================================
   自訂單字本（Custom Deck：支援 CSV / JSON 匯入）
   ========================================================= */
export function getCustomWords() {
  return readJSON(KEYS.CUSTOM_WORDS, []).filter(
    (w) =>
      isPlainObject(w) &&
      typeof w.id === 'string' &&
      typeof w.word === 'string' &&
      w.word.trim() &&
      typeof w.meaning === 'string' &&
      w.meaning.trim()
  );
}

export function addCustomWords(rawItems) {
  const existing = getCustomWords();
  const existingWords = new Set(existing.map((w) => w.word.toLowerCase()));
  const validCefr = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
  let added = 0;
  let skipped = 0;

  for (const item of rawItems) {
    if (!isPlainObject(item)) {
      skipped += 1;
      continue;
    }
    const word = String(item.word || '').trim();
    const meaning = String(item.meaning || '').trim();
    if (!word || !meaning || existingWords.has(word.toLowerCase())) {
      skipped += 1;
      continue;
    }

    const pos = String(item.pos || 'n.').trim() || 'n.';
    const unit = String(item.unit || '我的自訂單字').trim() || '我的自訂單字';
    const rawPhonetic = String(item.phonetic || '').trim();
    const phonetic = rawPhonetic
      ? rawPhonetic.startsWith('/') && rawPhonetic.endsWith('/')
        ? rawPhonetic
        : `/${rawPhonetic.replace(/^\/|\/$/g, '')}/`
      : `/${word.toLowerCase()}/`;
    const example =
      String(item.example || '').trim() || `I am practicing the word ${word} today.`;
    const exampleZh =
      String(item.exampleZh || '').trim() || `我今天正在練習單字「${meaning}」。`;
    const rawCefr = String(item.cefr || 'B1').trim().toUpperCase();
    const cefr = validCefr.has(rawCefr) ? rawCefr : 'B1';

    existing.push({
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      unit,
      word,
      phonetic,
      pos,
      meaning,
      example,
      exampleZh,
      cefr,
      ...(item.definitionEn ? { definitionEn: String(item.definitionEn).trim() } : {}),
    });
    existingWords.add(word.toLowerCase());
    added += 1;
  }

  writeJSON(KEYS.CUSTOM_WORDS, existing);
  return { added, skipped, total: existing.length };
}

export function deleteCustomWord(wordId) {
  const next = getCustomWords().filter((w) => w.id !== wordId);
  writeJSON(KEYS.CUSTOM_WORDS, next);

  // 同步清理該自訂單字在進度、錯題、智慧複習排程、收藏與最近查詢的關聯紀錄，避免殘留孤兒資料
  const progressAll = readJSON(KEYS.PROGRESS, {});
  if (isPlainObject(progressAll.custom) && progressAll.custom[wordId]) {
    delete progressAll.custom[wordId];
    writeJSON(KEYS.PROGRESS, progressAll);
  }

  const mistakesAll = readJSON(KEYS.MISTAKES, {});
  if (isPlainObject(mistakesAll.custom) && mistakesAll.custom[wordId]) {
    delete mistakesAll.custom[wordId];
    writeJSON(KEYS.MISTAKES, mistakesAll);
  }

  const srsAll = readJSON(KEYS.SRS, {});
  const srsKey = `custom::${wordId}`;
  if (srsAll[srsKey]) {
    delete srsAll[srsKey];
    writeJSON(KEYS.SRS, srsAll);
  }

  const savedFiltered = getSavedWords().filter(
    (item) => !(item.levelId === 'custom' && item.wordId === wordId)
  );
  writeJSON(KEYS.SAVED, savedFiltered);

  const recentFiltered = getRecentLookups().filter(
    (item) => !(item.levelId === 'custom' && item.wordId === wordId)
  );
  writeJSON(KEYS.RECENT, recentFiltered);

  return next;
}

export function clearCustomWords() {
  writeJSON(KEYS.CUSTOM_WORDS, []);
  resetLevelData('custom');
  writeJSON(
    KEYS.SAVED,
    getSavedWords().filter((item) => item.levelId !== 'custom')
  );
  writeJSON(
    KEYS.RECENT,
    getRecentLookups().filter((item) => item.levelId !== 'custom')
  );
}

/* =========================================================
   進度備份與還原（Export / Import JSON）
   ========================================================= */
export function exportAllUserData() {
  return {
    app: 'le-xue-english',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    data: {
      progress: readJSON(KEYS.PROGRESS, {}),
      mistakes: readJSON(KEYS.MISTAKES, {}),
      settings: readJSON(KEYS.SETTINGS, {}),
      grammar: readJSON(KEYS.GRAMMAR, {}),
      saved: getSavedWords(),
      recent: getRecentLookups(),
      scores: readJSON(KEYS.SCORES, {}),
      srs: getAllSrsCards(),
      activity: readJSON(KEYS.ACTIVITY, {}),
      customWords: getCustomWords(),
    },
  };
}

export function importAllUserData(parsedPayload) {
  if (!isPlainObject(parsedPayload) || parsedPayload.app !== 'le-xue-english' || !isPlainObject(parsedPayload.data)) {
    return { ok: false, error: '檔案格式不正確，請選擇由「樂學英文」匯出的 JSON 備份檔。' };
  }

  const d = parsedPayload.data;
  if (isPlainObject(d.progress)) writeJSON(KEYS.PROGRESS, d.progress);
  if (isPlainObject(d.mistakes)) writeJSON(KEYS.MISTAKES, d.mistakes);
  if (isPlainObject(d.settings)) writeJSON(KEYS.SETTINGS, d.settings);
  if (isPlainObject(d.grammar)) writeJSON(KEYS.GRAMMAR, d.grammar);
  if (Array.isArray(d.saved)) writeJSON(KEYS.SAVED, d.saved);
  if (Array.isArray(d.recent)) writeJSON(KEYS.RECENT, d.recent);
  if (isPlainObject(d.scores)) writeJSON(KEYS.SCORES, d.scores);
  if (isPlainObject(d.srs)) writeJSON(KEYS.SRS, d.srs);
  if (isPlainObject(d.activity)) writeJSON(KEYS.ACTIVITY, d.activity);
  if (Array.isArray(d.customWords)) writeJSON(KEYS.CUSTOM_WORDS, d.customWords);

  return { ok: true };
}

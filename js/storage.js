const KEYS = {
  PROGRESS: 'engApp_v1_progress',
  MISTAKES: 'engApp_v1_mistakes',
  SETTINGS: 'engApp_v1_settings',
  GRAMMAR: 'engApp_v1_grammar',
  SAVED: 'engApp_v1_saved',
  RECENT: 'engApp_v1_recent',
  SCORES: 'engApp_v1_scores',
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
  delete progressAll[levelId];
  delete mistakesAll[levelId];
  writeJSON(KEYS.PROGRESS, progressAll);
  writeJSON(KEYS.MISTAKES, mistakesAll);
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

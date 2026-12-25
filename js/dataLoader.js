let cachedLevels = null;
let cachedGrammar = null;
const cachedLevelData = new Map();

function buildCorsHint() {
  if (window.location.protocol === 'file:') {
    return '您目前是以檔案路徑（file://）直接開啟網頁，瀏覽器安全機制會阻擋讀取外部 JSON。請雙擊專案內的 start-server.bat，或在終端機執行「python -m http.server 8000」後開啟 http://localhost:8000。';
  }
  return '無法讀取外部 JSON 題庫檔，請確認本機伺服器正在執行，且 data/ 目錄內的 JSON 檔案完整。';
}

export async function loadLevels() {
  if (cachedLevels) return cachedLevels;

  try {
    const res = await fetch('./data/levels.json', { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    if (!Array.isArray(data)) {
      throw new Error('levels.json 格式錯誤');
    }
    cachedLevels = data;
    return cachedLevels;
  } catch (err) {
    throw new Error(`${buildCorsHint()}（詳細訊息：${err.message}）`);
  }
}

export async function loadLevelData(levelMeta) {
  if (!levelMeta || !levelMeta.dataFile) {
    throw new Error('找不到該級別的題庫設定。');
  }

  if (cachedLevelData.has(levelMeta.id)) {
    return cachedLevelData.get(levelMeta.id);
  }

  try {
    const res = await fetch(levelMeta.dataFile, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    if (!data || !Array.isArray(data.words)) {
      throw new Error(`${levelMeta.dataFile} 缺少 words 陣列`);
    }

    const units = [...new Set(data.words.map((item) => item.unit))];
    const normalized = {
      ...data,
      units,
    };

    cachedLevelData.set(levelMeta.id, normalized);
    return normalized;
  } catch (err) {
    throw new Error(`${buildCorsHint()}（讀取 ${levelMeta.dataFile} 失敗：${err.message}）`);
  }
}

export async function loadAllEnabledLevelData(levels) {
  const enabledLevels = levels.filter((lvl) => lvl.enabled);
  const results = await Promise.all(
    enabledLevels.map(async (levelMeta) => {
      const data = await loadLevelData(levelMeta);
      return { levelMeta, data };
    })
  );
  return results;
}

export async function loadGrammarData() {
  if (cachedGrammar) return cachedGrammar;

  try {
    const res = await fetch('./data/grammar.json', { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    if (!data || !Array.isArray(data.lessons)) {
      throw new Error('grammar.json 缺少 lessons 陣列');
    }
    cachedGrammar = data;
    return cachedGrammar;
  } catch (err) {
    throw new Error(`${buildCorsHint()}（讀取文法題庫失敗：${err.message}）`);
  }
}

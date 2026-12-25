/**
 * 瀏覽器原生語音辨識（Web Speech Recognition）口說跟讀模組
 * 具備常見英文縮寫與數字正規化，並採用最長共同子序列（LCS）依語序比對相符度。
 */

let activeRecognition = null;

const CONTRACTION_MAP = {
  "don't": ['do', 'not'],
  "doesn't": ['does', 'not'],
  "didn't": ['did', 'not'],
  "won't": ['will', 'not'],
  "can't": ['can', 'not'],
  cannot: ['can', 'not'],
  "shan't": ['shall', 'not'],
  "isn't": ['is', 'not'],
  "aren't": ['are', 'not'],
  "wasn't": ['was', 'not'],
  "weren't": ['were', 'not'],
  "haven't": ['have', 'not'],
  "hasn't": ['has', 'not'],
  "hadn't": ['had', 'not'],
  "wouldn't": ['would', 'not'],
  "couldn't": ['could', 'not'],
  "shouldn't": ['should', 'not'],
  "mustn't": ['must', 'not'],
  "i'm": ['i', 'am'],
  "you're": ['you', 'are'],
  "we're": ['we', 'are'],
  "they're": ['they', 'are'],
  "he's": ['he', 'is'],
  "she's": ['she', 'is'],
  "it's": ['it', 'is'],
  "that's": ['that', 'is'],
  "there's": ['there', 'is'],
  "here's": ['here', 'is'],
  "what's": ['what', 'is'],
  "who's": ['who', 'is'],
  "let's": ['let', 'us'],
  "i've": ['i', 'have'],
  "you've": ['you', 'have'],
  "we've": ['we', 'have'],
  "they've": ['they', 'have'],
  "i'll": ['i', 'will'],
  "you'll": ['you', 'will'],
  "he'll": ['he', 'will'],
  "she'll": ['she', 'will'],
  "we'll": ['we', 'will'],
  "they'll": ['they', 'will'],
  "i'd": ['i', 'would'],
  "you'd": ['you', 'would'],
  "he'd": ['he', 'would'],
  "she'd": ['she', 'would'],
  "we'd": ['we', 'would'],
  "they'd": ['they', 'would'],
  gonna: ['going', 'to'],
  wanna: ['want', 'to'],
};

const DIGIT_WORD_MAP = {
  '0': 'zero',
  '1': 'one',
  '2': 'two',
  '3': 'three',
  '4': 'four',
  '5': 'five',
  '6': 'six',
  '7': 'seven',
  '8': 'eight',
  '9': 'nine',
  '10': 'ten',
  '11': 'eleven',
  '12': 'twelve',
  '13': 'thirteen',
  '14': 'fourteen',
  '15': 'fifteen',
  '16': 'sixteen',
  '17': 'seventeen',
  '18': 'eighteen',
  '19': 'nineteen',
  '20': 'twenty',
  '30': 'thirty',
  '40': 'forty',
  '50': 'fifty',
  '60': 'sixty',
  '70': 'seventy',
  '80': 'eighty',
  '90': 'ninety',
  '100': 'hundred',
};

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported() {
  return Boolean(getSpeechRecognitionCtor());
}

function expandToken(rawToken) {
  const cleaned = rawToken
    .toLowerCase()
    .replace(/\u2019/g, "'")
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
  if (!cleaned) return [];
  if (CONTRACTION_MAP[cleaned]) return CONTRACTION_MAP[cleaned];
  if (DIGIT_WORD_MAP[cleaned]) return [DIGIT_WORD_MAP[cleaned]];
  // 連字號複合字拆成子詞以容許語音辨識分開輸出（如 well-known <-> well known）
  if (cleaned.includes('-')) {
    return cleaned
      .split('-')
      .map((part) => DIGIT_WORD_MAP[part] || part)
      .filter(Boolean);
  }
  return [cleaned];
}

function tokenizeWithDisplayMap(text) {
  const rawWords = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const displayUnits = [];
  const flatNorm = [];

  for (const raw of rawWords) {
    const strippedDisplay = raw.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '') || raw;
    const expanded = expandToken(raw);
    if (expanded.length === 0) continue;
    const indices = [];
    for (const norm of expanded) {
      indices.push(flatNorm.length);
      flatNorm.push(norm);
    }
    displayUnits.push({ word: strippedDisplay, normIndices: indices });
  }

  return { displayUnits, flatNorm };
}

/**
 * 以最長共同子序列（LCS）比對目標句子與口說辨識語序，並懲罰過多無關贅字
 */
function evaluateShadowingMatch(targetText, spokenText) {
  const target = tokenizeWithDisplayMap(targetText);
  const spoken = tokenizeWithDisplayMap(spokenText);

  const m = target.flatNorm.length;
  const n = spoken.flatNorm.length;

  if (m === 0) {
    return { score: 0, matchedCount: 0, totalCount: 0, tokens: [] };
  }

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      if (target.flatNorm[i] === spoken.flatNorm[j]) {
        dp[i][j] = 1 + dp[i + 1][j + 1];
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const matchedTargetIndices = new Set();
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (target.flatNorm[i] === spoken.flatNorm[j]) {
      matchedTargetIndices.add(i);
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }

  let matchedUnits = 0;
  const tokens = target.displayUnits.map((unit) => {
    const matched = unit.normIndices.every((idx) => matchedTargetIndices.has(idx));
    if (matched) matchedUnits += 1;
    return { word: unit.word, matched };
  });

  const recallRatio = dp[0][0] / m;
  const extraTokens = Math.max(0, n - (m + 1));
  const penaltyRatio = Math.min(0.35, (extraTokens / Math.max(1, m)) * 0.25);
  const score = Math.max(0, Math.min(100, Math.round((recallRatio - penaltyRatio) * 100)));

  return {
    score,
    matchedCount: matchedUnits,
    totalCount: target.displayUnits.length,
    tokens,
  };
}

export function stopShadowingSession() {
  if (activeRecognition) {
    try {
      activeRecognition.onresult = null;
      activeRecognition.onerror = null;
      activeRecognition.onend = null;
      activeRecognition.abort();
    } catch {
      // ignore
    }
    activeRecognition = null;
  }
}

export function startShadowingSession({
  targetText,
  lang = 'en-US',
  onStart,
  onResult,
  onError,
  onEnd,
}) {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    onError?.('此瀏覽器目前不支援語音辨識（建議使用 Chrome、Edge 或 Safari）。');
    return { ok: false, reason: 'unsupported' };
  }

  stopShadowingSession();

  const recognition = new Ctor();
  recognition.lang = lang;
  recognition.interimResults = false;
  recognition.maxAlternatives = 3;
  recognition.continuous = false;

  let finished = false;
  activeRecognition = recognition;

  recognition.onstart = () => {
    if (activeRecognition !== recognition) return;
    onStart?.();
  };

  recognition.onresult = (event) => {
    if (activeRecognition !== recognition) return;
    const altList = [];
    const results = event.results?.[0];
    if (results) {
      for (let k = 0; k < results.length; k += 1) {
        if (results[k]?.transcript) {
          altList.push(results[k].transcript.trim());
        }
      }
    }

    let bestTranscript = altList[0] || '';
    let bestEval = evaluateShadowingMatch(targetText, bestTranscript);
    for (const candidate of altList.slice(1)) {
      const candidateEval = evaluateShadowingMatch(targetText, candidate);
      if (candidateEval.score > bestEval.score) {
        bestTranscript = candidate;
        bestEval = candidateEval;
      }
    }

    finished = true;
    onResult?.({
      transcript: bestTranscript,
      ...bestEval,
    });
  };

  recognition.onerror = (event) => {
    if (activeRecognition !== recognition) return;
    finished = true;
    const code = event?.error || 'unknown';
    const msgMap = {
      'not-allowed': '尚未允許麥克風權限，請在瀏覽器網址列開啟麥克風權限後再試。',
      'service-not-allowed': '瀏覽器未允許語音辨識服務。',
      'no-speech': '沒有偵測到聲音，請靠近麥克風清楚唸出英文後再試一次。',
      'audio-capture': '找不到可用的麥克風裝置。',
      network: '語音辨識需要網路連線，目前似乎處於離線狀態。',
    };
    onError?.(msgMap[code] || '語音辨識未能完成，請再試一次。');
  };

  recognition.onend = () => {
    if (activeRecognition === recognition) {
      activeRecognition = null;
    }
    if (!finished) {
      onError?.('沒有收到語音結果，請按下按鈕後直接開口唸出英文。');
    }
    onEnd?.();
  };

  try {
    recognition.start();
    return { ok: true };
  } catch {
    activeRecognition = null;
    onError?.('無法啟動麥克風語音辨識，請確認沒有其他分頁正在錄音。');
    return { ok: false, reason: 'start-failed' };
  }
}

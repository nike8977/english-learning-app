/**
 * 瀏覽器原生語音辨識（Web Speech Recognition）口說跟讀模組
 * 支援單字與完整例句跟讀比對，不支援或無麥克風權限時回傳友善錯誤原因。
 */

let activeRecognition = null;

function getSpeechRecognitionCtor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported() {
  return Boolean(getSpeechRecognitionCtor());
}

function normalizeWords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter(Boolean);
}

/**
 * 計算跟讀辨識文字與目標英文的逐字比對結果與準確度（0~100）
 */
function evaluateShadowingMatch(targetText, spokenText) {
  const targetTokens = normalizeWords(targetText);
  const spokenTokens = normalizeWords(spokenText);

  if (targetTokens.length === 0) {
    return { score: 0, matchedCount: 0, totalCount: 0, tokens: [] };
  }

  const remaining = new Map();
  for (const w of spokenTokens) {
    remaining.set(w, (remaining.get(w) || 0) + 1);
  }

  let matchedCount = 0;
  const tokens = targetTokens.map((word) => {
    const count = remaining.get(word) || 0;
    if (count > 0) {
      remaining.set(word, count - 1);
      matchedCount += 1;
      return { word, matched: true };
    }
    return { word, matched: false };
  });

  const score = Math.round((matchedCount / targetTokens.length) * 100);
  return {
    score,
    matchedCount,
    totalCount: targetTokens.length,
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
    onError?.('此瀏覽器目前不支援語音辨識（建議使用 Chrome、Edge 或最新版 Safari）。');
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
      for (let i = 0; i < results.length; i += 1) {
        if (results[i]?.transcript) {
          altList.push(results[i].transcript.trim());
        }
      }
    }

    // 從多個辨識候選中取與目標最匹配的一筆，降低口音誤差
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

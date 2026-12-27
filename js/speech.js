import {
  getSpeechEngine,
  getSpeechRate,
  setSpeechEngine,
  setSpeechRate,
} from './storage.js';

let currentRate = getSpeechRate();
let currentEngine = getSpeechEngine(); // 'auto' | 'online' | 'system'
const preferredLocalVoices = { US: null, UK: null };
let activeUtterance = null; // 保留參考，避免 iOS Safari / Android WebView 提前回收造成無聲
let sharedAudio = null;
let fallbackTimer = null;
let voicesListenerBound = false;
let playbackToken = 0; // 單調遞增序號，徹底防止連點發音時舊請求非同步回呼覆蓋新播放

const rateListeners = new Set();
const fallbackListeners = new Set();
let lastFallbackNotifyAt = 0;

function notifyEngineFallback(message) {
  const now = Date.now();
  // 避免短時間連點重複彈出多個退回提示
  if (now - lastFallbackNotifyAt < 12000) return;
  lastFallbackNotifyAt = now;
  fallbackListeners.forEach((listener) => listener(message));
}

export function onEngineFallback(listener) {
  fallbackListeners.add(listener);
  return () => fallbackListeners.delete(listener);
}

/**
 * 過長例句自動依標點或單字邊界分段，防止線上 TTS 端點超過字元上限造成截斷
 */
function splitTextForOnlineTts(text, maxLen = 135) {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return [clean];

  const chunks = [];
  let remaining = clean;
  while (remaining.length > maxLen) {
    let splitAt = -1;
    for (const sep of ['. ', '; ', ', ', '? ', '! ', ' ']) {
      const idx = remaining.lastIndexOf(sep, maxLen);
      if (idx >= Math.floor(maxLen * 0.45)) {
        splitAt = idx + sep.length;
        break;
      }
    }
    if (splitAt <= 0) splitAt = maxLen;
    chunks.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks.filter(Boolean);
}

function isSpeechSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

function isIOSDevice() {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function isMobileOrInAppBrowser() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Android|iPhone|iPad|iPod|Mobile|Line\/|FBAN|FBAV|Instagram|MicroMessenger|wv\b/i.test(
    ua
  );
}

function normalizeAccent(accent) {
  return String(accent || 'US').toUpperCase() === 'UK' ? 'UK' : 'US';
}

function getSharedAudio() {
  if (!sharedAudio && typeof window !== 'undefined' && typeof window.Audio === 'function') {
    sharedAudio = new window.Audio();
    sharedAudio.preload = 'auto';
    sharedAudio.playsInline = true;
    try {
      sharedAudio.referrerPolicy = 'no-referrer';
    } catch {
      // 舊版瀏覽器若不支援 referrerPolicy 則略過
    }
  }
  return sharedAudio;
}

function pickLocalVoiceForAccent(accent) {
  if (!isSpeechSupported()) return null;

  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const normAccent = normalizeAccent(accent);
  const targetLang = normAccent === 'UK' ? 'en-gb' : 'en-us';
  const preferredNames =
    normAccent === 'UK'
      ? ['daniel', 'serena', 'martha', 'google uk english', 'libby', 'sonia']
      : ['samantha', 'alex', 'aria', 'jenny', 'google us english', 'english united states'];

  const localMatches = voices.filter(
    (v) =>
      v.localService &&
      v.lang &&
      v.lang.toLowerCase().replace('_', '-') === targetLang
  );

  if (localMatches.length > 0) {
    for (const target of preferredNames) {
      const found = localMatches.find((v) => v.name.toLowerCase().includes(target));
      if (found) return found;
    }
    return localMatches[0];
  }

  if (!isMobileOrInAppBrowser()) {
    const anyMatches = voices.filter(
      (v) => v.lang && v.lang.toLowerCase().replace('_', '-') === targetLang
    );
    if (anyMatches.length > 0) {
      for (const target of preferredNames) {
        const found = anyMatches.find((v) => v.name.toLowerCase().includes(target));
        if (found) return found;
      }
      return anyMatches[0];
    }
  }

  return null;
}

function refreshPreferredVoices() {
  preferredLocalVoices.US = pickLocalVoiceForAccent('US');
  preferredLocalVoices.UK = pickLocalVoiceForAccent('UK');
}

function buildOnlineAudioUrls(text, accent) {
  const encoded = encodeURIComponent(text);
  const normAccent = normalizeAccent(accent);
  const youdaoType = normAccent === 'UK' ? 1 : 2;
  const googleLang = normAccent === 'UK' ? 'en-GB' : 'en-US';
  return [
    `https://dict.youdao.com/dictvoice?audio=${encoded}&type=${youdaoType}`,
    `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${googleLang}&q=${encoded}`,
  ];
}

export function initSpeech() {
  getSharedAudio();
  if (!isSpeechSupported()) return;

  refreshPreferredVoices();

  if (voicesListenerBound) return;
  voicesListenerBound = true;

  const handleVoicesChanged = () => {
    refreshPreferredVoices();
  };

  if (typeof window.speechSynthesis.addEventListener === 'function') {
    window.speechSynthesis.addEventListener('voiceschanged', handleVoicesChanged);
  } else {
    window.speechSynthesis.onvoiceschanged = handleVoicesChanged;
  }
}

export function getRate() {
  return currentRate;
}

export function toggleRate() {
  currentRate = setSpeechRate(currentRate === 1.0 ? 0.7 : 1.0);
  rateListeners.forEach((listener) => listener(currentRate));
  return currentRate;
}

export function onRateChange(listener) {
  rateListeners.add(listener);
  return () => rateListeners.delete(listener);
}

export function getEffectiveEngine() {
  if (currentEngine === 'online') return 'online';
  if (currentEngine === 'system') return 'system';
  if (!isSpeechSupported() || isMobileOrInAppBrowser()) {
    return 'online';
  }
  return 'system';
}

export function toggleEngine() {
  const effective = getEffectiveEngine();
  currentEngine = setSpeechEngine(effective === 'online' ? 'system' : 'online');
  return currentEngine;
}

export function stopSpeech() {
  playbackToken += 1;

  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }

  if (sharedAudio) {
    sharedAudio.onerror = null;
    sharedAudio.onended = null;
    sharedAudio.onplaying = null;
    sharedAudio.onloadedmetadata = null;
    try {
      sharedAudio.pause();
      sharedAudio.currentTime = 0;
    } catch {
      // ignore
    }
  }

  if (isSpeechSupported()) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
  }

  activeUtterance = null;
}

function applyAudioPlaybackRate(audio, rate) {
  try {
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
  } catch {
    // ignore if unsupported on legacy WebView
  }
}

function speakViaOnlineAudio(cleanText, rate, accent, token, options = {}, allowSystemFallback = true) {
  const audio = getSharedAudio();
  if (!audio) {
    if (allowSystemFallback) {
      notifyEngineFallback('此裝置不支援線上音訊播放，已自動改用系統內建語音。');
      return speakViaSystemSpeech(cleanText, rate, accent, token, options, false);
    }
    return { ok: false, reason: 'unsupported' };
  }

  const chunks = splitTextForOnlineTts(cleanText, 135);
  let chunkIndex = 0;
  let urlIndex = 0;
  let started = false;
  let urls = buildOnlineAudioUrls(chunks[0], accent);

  audio.onerror = null;
  audio.onended = null;
  audio.onplaying = null;
  audio.onloadedmetadata = null;
  try {
    audio.pause();
  } catch {
    // ignore
  }

  const fallbackToSystem = () => {
    if (token !== playbackToken) return;
    if (allowSystemFallback && isSpeechSupported()) {
      notifyEngineFallback('線上發音目前受限或處於離線狀態，已自動切換為裝置系統語音。');
      speakViaSystemSpeech(cleanText, rate, accent, token, options, false);
    }
  };

  const playCurrentSource = () => {
    if (token !== playbackToken) return;
    audio.src = urls[urlIndex];
    applyAudioPlaybackRate(audio, rate);
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (token !== playbackToken) return;
        tryNextOrFallback();
      });
    }
  };

  const tryNextOrFallback = () => {
    if (token !== playbackToken) return;
    urlIndex += 1;
    if (urlIndex < urls.length) {
      playCurrentSource();
      return;
    }
    fallbackToSystem();
  };

  audio.onloadedmetadata = () => {
    if (token !== playbackToken) return;
    applyAudioPlaybackRate(audio, rate);
  };
  audio.onplaying = () => {
    if (token !== playbackToken || started) return;
    started = true;
    applyAudioPlaybackRate(audio, rate);
    if (typeof options.onStart === 'function') options.onStart();
  };
  audio.onerror = tryNextOrFallback;
  audio.onended = () => {
    if (token !== playbackToken) return;
    chunkIndex += 1;
    if (chunkIndex < chunks.length) {
      urls = buildOnlineAudioUrls(chunks[chunkIndex], accent);
      urlIndex = 0;
      playCurrentSource();
      return;
    }
    if (typeof options.onEnd === 'function') options.onEnd();
  };

  try {
    playCurrentSource();
    return { ok: true, engine: 'online', accent };
  } catch {
    if (token !== playbackToken) return { ok: false, reason: 'superseded' };
    if (allowSystemFallback && isSpeechSupported()) {
      notifyEngineFallback('線上發音目前受限，已自動切換為裝置系統語音。');
      return speakViaSystemSpeech(cleanText, rate, accent, token, options, false);
    }
    return { ok: false, reason: 'error' };
  }
}

function speakViaSystemSpeech(cleanText, rate, accent, token, options = {}, allowOnlineFallback = true) {
  if (!isSpeechSupported()) {
    return allowOnlineFallback
      ? speakViaOnlineAudio(cleanText, rate, accent, token, options, false)
      : { ok: false, reason: 'unsupported' };
  }

  const synth = window.speechSynthesis;
  const normAccent = normalizeAccent(accent);
  const fallbackLang = normAccent === 'UK' ? 'en-GB' : 'en-US';

  try {
    if (synth.paused) synth.resume();
  } catch {
    // ignore
  }

  if (synth.speaking || (!isIOSDevice() && synth.pending)) {
    try {
      synth.cancel();
    } catch {
      // ignore
    }
  }

  if (!preferredLocalVoices[normAccent]) {
    preferredLocalVoices[normAccent] = pickLocalVoiceForAccent(normAccent);
  }

  const voice = preferredLocalVoices[normAccent];
  const utterance = new window.SpeechSynthesisUtterance(cleanText);
  utterance.lang = voice?.lang || options.lang || fallbackLang;
  utterance.rate = rate;
  utterance.pitch = 1.0;
  utterance.volume = 1.0;

  if (voice) {
    utterance.voice = voice;
  }

  let started = false;
  activeUtterance = utterance;

  utterance.onstart = () => {
    if (token !== playbackToken) return;
    started = true;
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (typeof options.onStart === 'function') options.onStart();
  };

  utterance.onend = () => {
    if (activeUtterance === utterance) activeUtterance = null;
    if (token !== playbackToken) return;
    if (typeof options.onEnd === 'function') options.onEnd();
  };

  utterance.onerror = () => {
    if (activeUtterance === utterance) activeUtterance = null;
    if (token !== playbackToken) return;
    if (!started && allowOnlineFallback) {
      speakViaOnlineAudio(cleanText, rate, normAccent, token, options, false);
    }
  };

  try {
    synth.speak(utterance);

    if (allowOnlineFallback) {
      if (fallbackTimer) clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(() => {
        if (token !== playbackToken) return;
        if (!started && !synth.speaking) {
          speakViaOnlineAudio(cleanText, rate, normAccent, token, options, false);
        }
      }, 950);
    }

    return { ok: true, engine: 'system', accent: normAccent };
  } catch {
    activeUtterance = null;
    if (token !== playbackToken) return { ok: false, reason: 'superseded' };
    if (allowOnlineFallback) {
      return speakViaOnlineAudio(cleanText, rate, normAccent, token, options, false);
    }
    return { ok: false, reason: 'error' };
  }
}

/**
 * 同步觸發發音，支援 UK（英式）與 US（美式）雙口音，並兼顧手機 App / WebView 與離線系統語音。
 * 請務必在使用者點擊事件（click）中同步呼叫本函式。
 */
function speakText(text, options = {}) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return { ok: false, reason: 'empty' };

  playbackToken += 1;
  const token = playbackToken;

  const rate = typeof options.rate === 'number' ? options.rate : currentRate;
  const accent = normalizeAccent(options.accent || (options.lang === 'en-GB' ? 'UK' : 'US'));
  const effective = getEffectiveEngine();

  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }

  if (effective === 'online') {
    return speakViaOnlineAudio(cleanText, rate, accent, token, options, true);
  }
  return speakViaSystemSpeech(cleanText, rate, accent, token, options, true);
}

export function speakWithToast(text, onShowToast, options = {}) {
  const result = speakText(text, options);
  if (!result.ok && result.reason === 'unsupported') {
    onShowToast?.('此瀏覽器不支援語音朗讀功能。');
  }
  return result;
}

export function updateRateLabelsIn(container, { short = false } = {}) {
  const rateLabel =
    currentRate === 0.7 ? (short ? '0.7x' : '慢速 0.7x') : short ? '1.0x' : '正常 1.0x';
  container.querySelectorAll('[data-rate-text]').forEach((el) => {
    el.textContent = rateLabel;
  });
}

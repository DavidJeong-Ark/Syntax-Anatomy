(function () {
  'use strict';

  const jsGuardEl = document.getElementById('jsGuard');
  if (jsGuardEl) jsGuardEl.remove();

  // Detect Mode: Hub vs Dedicated Locked Chapter (/ch01/) vs Standalone Single-Chapter HTML
  const hubManifestEl = document.getElementById('hub-manifest');
  const lockedCfgEl = document.getElementById('locked-chapter-config');
  const singleDataEl = document.getElementById('chapter-data');
  const IS_HUB = !!hubManifestEl;
  const LOCKED_CFG = lockedCfgEl ? JSON.parse(lockedCfgEl.textContent) : null;
  const MANIFEST = IS_HUB ? JSON.parse(hubManifestEl.textContent) : null;
  const CHAPTER_CACHE = {};

  function resolveQueryOnlySlug() {
    if (!IS_HUB || !MANIFEST) return null;
    try {
      const q = new URLSearchParams(window.location.search).get('only') || new URLSearchParams(window.location.search).get('lock');
      if (!q) return null;
      const clean = q.trim().toLowerCase();
      const flat = MANIFEST.volumes.flatMap((v) => v.chapters);
      const bySlug = flat.find((c) => c.slug.toLowerCase() === clean);
      if (bySlug) return bySlug.slug;
      const m = clean.match(/^(?:ch)?(\d{1,2})$/);
      if (m) {
        const code = 'Ch.' + String(+m[1]).padStart(2, '0');
        const byNum = flat.find((c) => c.chapter_code === code);
        if (byNum) return byNum.slug;
      }
    } catch (e) {}
    return null;
  }

  const LOCKED_SLUG = LOCKED_CFG ? LOCKED_CFG.slug : resolveQueryOnlySlug();
  const IS_LOCKED = !!(LOCKED_CFG || LOCKED_SLUG || singleDataEl);

  let DATA = singleDataEl ? JSON.parse(singleDataEl.textContent) : null;
  let CURRENT_SLUG = LOCKED_CFG
    ? LOCKED_CFG.slug
    : (DATA ? `${DATA.volume_key}_ch${DATA.chapter_code.replace(/\D+/g, '').padStart(2, '0')}` : null);

  // =========================================================================
  // 1. PERSISTENT STATE (Hub Prefs + Per-Chapter Progress in localStorage)
  // =========================================================================
  const HUB_KEY = 'mjj_hub_meta_v2';
  const defaultHubMeta = () => ({
    ttsRate: 0.96,
    enSans: false,
    selectedVol: 'eng_vol1',
    lastSlug: null,
    lastView: 'syntax',
    chPct: {},   // { 'eng_vol1_ch01': 24 }
  });

  const hubMeta = (() => {
    try {
      const raw = localStorage.getItem(HUB_KEY);
      return raw ? Object.assign(defaultHubMeta(), JSON.parse(raw)) : defaultHubMeta();
    } catch (e) {
      return defaultHubMeta();
    }
  })();

  function persistHubMeta() {
    try { localStorage.setItem(HUB_KEY, JSON.stringify(hubMeta)); } catch (e) {}
  }

  const defaultChapterSaved = () => ({
    conceptDone: {},
    syntaxSolved: {},
    syntaxViewed: {},
    bookmarks: {},
    knownWords: {},
    contextQuizOk: {},
    practiceDone: {},
  });

  let saved = defaultChapterSaved();

  function chapterStorageKey(slug) {
    return 'mjj_scan_v2_' + String(slug || 'ch01').replace(/\W+/g, '').toLowerCase();
  }

  function loadChapterSaved(slug) {
    try {
      const raw = localStorage.getItem(chapterStorageKey(slug));
      saved = raw ? Object.assign(defaultChapterSaved(), JSON.parse(raw)) : defaultChapterSaved();
    } catch (e) {
      saved = defaultChapterSaved();
    }
  }

  function computeChapterPct() {
    if (!DATA) return 0;
    const totalUnits =
      DATA.themes.length +
      DATA.syntax_sentences.length +
      DATA.vocab.all_words.length +
      DATA.core_problems.length +
      (DATA.maintenance ? DATA.maintenance.length : 0) +
      DATA.unit_check.length;
    const doneUnits =
      Object.values(saved.conceptDone).filter(Boolean).length +
      Object.keys(saved.syntaxSolved).length +
      Object.values(saved.knownWords).filter(Boolean).length +
      Object.keys(saved.practiceDone).length;
    return totalUnits ? Math.round((doneUnits / totalUnits) * 100) : 0;
  }

  function computeHubOverallPct() {
    if (!MANIFEST) return computeChapterPct();
    const allChs = MANIFEST.volumes.flatMap((v) => v.chapters);
    if (!allChs.length) return 0;
    const sum = allChs.reduce((acc, c) => acc + (hubMeta.chPct[c.slug] || 0), 0);
    return Math.round(sum / allChs.length);
  }

  function updateGlobalProgress() {
    const el = document.getElementById('globalProgress');
    if (!el) return;
    if (IS_HUB && state.view === 'hub') {
      el.textContent = '전체 진도 ' + computeHubOverallPct() + '%';
    } else {
      const pct = computeChapterPct();
      if (CURRENT_SLUG) {
        hubMeta.chPct[CURRENT_SLUG] = pct;
        persistHubMeta();
      }
      el.textContent = '단원 진도 ' + pct + '%';
    }
  }

  function persist() {
    if (CURRENT_SLUG) {
      try { localStorage.setItem(chapterStorageKey(CURRENT_SLUG), JSON.stringify(saved)); } catch (e) {}
      hubMeta.chPct[CURRENT_SLUG] = computeChapterPct();
      persistHubMeta();
    }
    updateGlobalProgress();
  }

  // Dynamic Official Volume Brand Palette Switcher (Vol.1 / Vol.2 / Vol.3)
  const VOL_PALETTES = {
    eng_vol1: { brand: '#00769E', dark: '#005A79', soft: '#EEF6F9', line: '#A9D3E2' },
    eng_vol2: { brand: '#2E6F5E', dark: '#1F5144', soft: '#EFF7F4', line: '#A3CFC0' },
    eng_vol3: { brand: '#7A1F2B', dark: '#5A151E', soft: '#FAF0F1', line: '#D9A8B0' },
  };

  function applyVolumeTheme(volKey) {
    const pal = VOL_PALETTES[volKey] || VOL_PALETTES.eng_vol1;
    const r = document.documentElement.style;
    r.setProperty('--brand', pal.brand);
    r.setProperty('--brand-dark', pal.dark);
    r.setProperty('--brand-soft', pal.soft);
    r.setProperty('--brand-line', pal.line);
    const metaTheme = document.getElementById('metaThemeColor');
    if (metaTheme) metaTheme.setAttribute('content', pal.brand);
  }

  // =========================================================================
  // 2. INLINE SVG ICONS (Zero Emoji Policy)
  // =========================================================================
  const ICO = {
    play: '<svg class="ico" viewBox="0 0 24 24" fill="none"><polygon points="6 4 20 12 6 20 6 4" fill="currentColor"/></svg>',
    stop: '<svg class="ico" viewBox="0 0 24 24" fill="none"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/></svg>',
    seq: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 5 13 12 5 19 5 5"/><line x1="16" y1="6" x2="16" y2="18"/><line x1="20" y1="6" x2="20" y2="18"/></svg>',
    star: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    starFill: '<svg class="ico" viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
    check: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    arrowR: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>',
    arrowL: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>',
    eye: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    clock: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    reset: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>',
    link: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  };

  function getLockedShareUrl(chapterCode, viewHash = '') {
    const num = String(chapterCode || '01').replace(/\D+/g, '').padStart(2, '0');
    const cleanBase = window.location.href.split('#')[0].split('?')[0].replace(/\/index\.html$/i, '/');
    const baseDir = cleanBase.endsWith('/') ? cleanBase : (cleanBase + '/');
    const url = new URL(`ch${num}/`, baseDir).href;
    return viewHash ? `${url}#${viewHash}` : url;
  }

  function copyWithFeedback(text, btn, copiedLabel = '복사됨') {
    const done = () => {
      const prev = btn.dataset.origHtml || btn.innerHTML;
      btn.dataset.origHtml = prev;
      btn.classList.add('is-copied');
      btn.innerHTML = `${ICO.check} ${copiedLabel}`;
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(() => {
        btn.classList.remove('is-copied');
        btn.innerHTML = prev;
      }, 1800);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, onDone) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      if (onDone) onDone();
    } catch (e) {}
  }

  // =========================================================================
  // 3. OFFICIAL BOOK + PPTX 4-COLOR SCAN METADATA (100% IDENTICAL)
  // =========================================================================
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const fmtMark = (s) => esc(s).replace(/\[\[(.+?)\]\]/g, '<span class="hl-mark">$1</span>');

  const ROLE_META = {
    s:   { code: '[S]',   short: 'S',     ko: '핵심 주어',   color: 'var(--s-ink)',   hex: '#1D4ED8' },
    v:   { code: '[V]',   short: 'V',     ko: '진짜 본동사', color: 'var(--v-ink)',   hex: '#C81E1E' },
    o:   { code: '[O/C]', short: 'O·C',   ko: '목적어·보어', color: 'var(--o-ink)',   hex: '#047857' },
    mod: { code: '(MOD)', short: '( )',   ko: '수식어 괄호', color: 'var(--mod-ink)', hex: '#6D28D9' },
    adv: { code: '<ADV>', short: '< >',   ko: '부사절·전환', color: 'var(--adv-ink)', hex: '#B45309' },
  };

  const SCAN_LEGEND_HTML = `
    <div class="scan-legend-bar" aria-label="4색 컬러 스캔 표기 약속">
      <span class="scan-legend-title">컬러 스캔(SCAN)</span>
      <span class="sl-item sl-s"><span class="sl-swatch" style="background:var(--s-ink)"></span>[S] 주어</span>
      <span class="sl-item sl-v"><span class="sl-swatch" style="background:var(--v-ink)"></span>[V] 본동사(밑줄)</span>
      <span class="sl-item sl-o"><span class="sl-swatch" style="background:var(--o-ink)"></span>[O·C] 목적어·보어</span>
      <span class="sl-item sl-mod">( ) 수식어</span>
      <span class="sl-item sl-adv">&lt; &gt; 부사절·전환</span>
    </div>
  `;

  function formatChunkDisplayEn(ch) {
    const t = ch.en || '';
    if (ch.primary === 'mod' && !(t.startsWith('(') && t.endsWith(')'))) return `(${t})`;
    if (ch.primary === 'adv' && !(t.startsWith('<') && t.endsWith('>'))) return `<${t}>`;
    return t;
  }

  function renderBookColoredSentenceHtml(chunks, useSlashes = false) {
    const sep = useSlashes ? ' <span style="color:var(--line-strong);font-family:var(--f-mono)">/</span> ' : ' ';
    return chunks.map((ch) => {
      const disp = esc(formatChunkDisplayEn(ch));
      if (ch.primary === 's') return `<span class="bk-s">${disp}</span>`;
      if (ch.primary === 'v') return `<span class="bk-v">${disp}</span>`;
      if (ch.primary === 'o') return `<span class="bk-o">${disp}</span>`;
      if (ch.primary === 'mod') return `<span class="bk-mod">${disp}</span>`;
      return `<span class="bk-adv">${disp}</span>`;
    }).join(sep);
  }

  // =========================================================================
  // 4. WEB SPEECH API (iOS SAFARI + DESKTOP ENGLISH TTS ENGINE)
  // =========================================================================
  const TTS = (() => {
    const synth = window.speechSynthesis || null;
    let voice = null;
    let seqTimer = null;
    let activeKey = null;
    let seqRunId = 0;

    function pickVoice() {
      if (!synth) return;
      const vs = synth.getVoices() || [];
      if (!vs.length) return;
      const prefs = [
        (v) => /Google US English/i.test(v.name),
        (v) => /Microsoft (Aria|Jenny|Guy|Ava)/i.test(v.name) && /en-US/i.test(v.lang),
        (v) => /Samantha|Alex|Daniel/i.test(v.name) && /en/i.test(v.lang),
        (v) => /^en-US/i.test(v.lang) && !/compact/i.test(v.name),
        (v) => /^en-/i.test(v.lang),
      ];
      for (const fn of prefs) {
        const found = vs.find(fn);
        if (found) { voice = found; return; }
      }
      voice = vs[0];
    }

    if (synth) {
      pickVoice();
      if (typeof synth.onvoiceschanged !== 'undefined') synth.onvoiceschanged = pickVoice;
    }

    function stop() {
      seqRunId++;
      if (seqTimer) { clearTimeout(seqTimer); seqTimer = null; }
      activeKey = null;
      if (synth && (synth.speaking || synth.pending)) {
        try { synth.cancel(); } catch (e) {}
      }
      document.querySelectorAll('.speaking').forEach((el) => el.classList.remove('speaking'));
      document.querySelectorAll('[data-tts-state="playing"]').forEach((btn) => {
        btn.dataset.ttsState = '';
        btn.classList.remove('btn-icon-active');
        if (btn.dataset.idleHtml) btn.innerHTML = btn.dataset.idleHtml;
      });
    }

    function speak(text, key, btnEl, onEnd) {
      if (!synth) return;
      if (key && activeKey === key) { stop(); return; }
      stop();
      pickVoice();
      const clean = String(text || '').replace(/________/g, 'blank').replace(/\(A\)/g, 'blank');
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = voice ? voice.lang : 'en-US';
      if (voice) u.voice = voice;
      u.rate = hubMeta.ttsRate || 0.96;
      activeKey = key || 'single';
      if (btnEl) {
        if (!btnEl.dataset.idleHtml) btnEl.dataset.idleHtml = btnEl.innerHTML;
        btnEl.dataset.ttsState = 'playing';
        btnEl.classList.add('btn-icon-active');
        btnEl.innerHTML = ICO.stop + ' 멈춤';
      }
      u.onend = () => {
        if (activeKey === (key || 'single')) {
          stop();
          if (onEnd) onEnd();
        }
      };
      u.onerror = () => stop();
      synth.speak(u);
    }

    function speakSequence(chunks, btnEl, onHighlight, onFinish) {
      if (!synth) return;
      if (activeKey === 'sequence') { stop(); return; }
      stop();
      pickVoice();
      const myRun = ++seqRunId;
      activeKey = 'sequence';
      if (btnEl) {
        if (!btnEl.dataset.idleHtml) btnEl.dataset.idleHtml = btnEl.innerHTML;
        btnEl.dataset.ttsState = 'playing';
        btnEl.classList.add('btn-icon-active');
        btnEl.innerHTML = ICO.stop + ' 순차 멈춤';
      }

      let idx = 0;
      function next() {
        if (myRun !== seqRunId) return;
        if (idx >= chunks.length) {
          stop();
          if (onFinish) onFinish();
          return;
        }
        const cur = idx++;
        if (onHighlight) onHighlight(cur);
        const u = new SpeechSynthesisUtterance(chunks[cur].en);
        u.lang = voice ? voice.lang : 'en-US';
        if (voice) u.voice = voice;
        u.rate = Math.max(0.75, (hubMeta.ttsRate || 0.96) - 0.04);
        u.onend = () => {
          if (myRun !== seqRunId) return;
          seqTimer = setTimeout(next, 460);
        };
        u.onerror = () => stop();
        synth.speak(u);
      }
      next();
    }

    return { speak, speakSequence, stop };
  })();

  // =========================================================================
  // 5. GLOBAL UI STATE & HUB/CHAPTER ROUTER
  // =========================================================================
  const state = {
    view: IS_HUB ? 'hub' : 'home',
    conceptIdx: 0,
    conceptScanOn: true,
    conceptHintOpen: false,
    conceptAnsOpen: false,
    syntaxTheme: 'all',
    syntaxMode: 'xray',
    syntaxLayout: 'single',
    syntaxIdx: 0,
    xrayStep: 0,
    railMaskedMode: false,
    railRevealCount: 1,
    activeChunkIdx: 0,
    lens: { s: true, v: true, o: true, mod: true, adv: true, dimFlesh: true, ko: true },
    listShowRoles: true,
    listShowKo: true,
    solvePen: 's',
    solveAssignments: {},
    solveGraded: false,
    vocabTab: 'list',
    vocabTier: 'all',
    vocabHideKo: false,
    vocabHideEn: false,
    flashIdx: 0,
    flashFlipped: false,
    quizMode: 'choice',
    quizIdx: 0,
    quizDeck: [],
    quizAnswered: null,
    quizScore: { ok: 0, total: 0 },
    chunkHideKo: false,
    contextInputs: {},
    contextGraded: {},
    pracGroup: 'core',
    pracTheme: 'all',
    pracIdx: 0,
    pracChoicePicked: null,
    pracShowComm: false,
    pracCommTab: 'scan',
    pracTimerSec: 0,
    pracTimerRunning: false,
    pracTimerId: null,
  };

  function resetAllChapterUIState() {
    state.conceptIdx = 0;
    state.conceptHintOpen = false;
    state.conceptAnsOpen = false;
    state.syntaxTheme = 'all';
    state.syntaxMode = 'xray';
    state.syntaxLayout = 'single';
    state.syntaxIdx = 0;
    state.xrayStep = 0;
    state.railMaskedMode = false;
    state.railRevealCount = 1;
    state.activeChunkIdx = 0;
    state.solveAssignments = {};
    state.solveGraded = false;
    state.vocabTab = 'list';
    state.vocabTier = 'all';
    state.flashIdx = 0;
    state.flashFlipped = false;
    state.quizDeck = [];
    state.quizIdx = 0;
    state.quizAnswered = null;
    state.contextInputs = {};
    state.contextGraded = {};
    state.pracGroup = 'core';
    state.pracTheme = 'all';
    state.pracIdx = 0;
    state.pracChoicePicked = null;
    state.pracShowComm = false;
    state.pracCommTab = 'scan';
    state.pracTimerSec = 0;
  }

  function getFlatChapters() {
    return MANIFEST ? MANIFEST.volumes.flatMap((v) => v.chapters) : [];
  }

  function findChapterMetaByNumber(num) {
    const code = 'Ch.' + String(num).padStart(2, '0');
    return getFlatChapters().find((c) => c.chapter_code === code) || null;
  }

  function findChapterMetaBySlug(slug) {
    return getFlatChapters().find((c) => c.slug === slug) || null;
  }

  function syncChromeForContext() {
    const backBtn = document.getElementById('backToHubBtn');
    const swWrap = document.getElementById('chSwitcherWrap');
    const chNav = document.getElementById('chapterNav');
    const brandBtn = document.getElementById('brandHomeBtn');
    const brandMeta = document.getElementById('brandMeta');

    if (!IS_HUB || IS_LOCKED) {
      if (backBtn) backBtn.hidden = true;
      if (swWrap) swWrap.hidden = true;
      if (chNav) chNav.hidden = false;
      if (brandBtn) brandBtn.hidden = false;
      if (DATA) {
        applyVolumeTheme(DATA.volume_key);
        if (brandMeta) brandMeta.textContent = `${DATA.volume_key.replace('eng_', '').toUpperCase()} · ${DATA.chapter_code.toUpperCase()}`;
        document.title = `${DATA.chapter_code} ${DATA.chapter_title} · 문장의 질서`;
      }
      return;
    }

    const inHub = state.view === 'hub';
    if (backBtn) backBtn.hidden = inHub;
    if (swWrap) swWrap.hidden = inHub;
    if (chNav) chNav.hidden = inHub;
    if (brandBtn) brandBtn.hidden = !inHub;

    if (inHub) {
      if (brandMeta) brandMeta.textContent = `전 ${MANIFEST.volumes.length}권 · ${MANIFEST.totals.chapters}강`;
      applyVolumeTheme(hubMeta.selectedVol || 'eng_vol1');
      document.title = '문장의 질서 : SYNTAX ANATOMY — 전 3권 24강 인터랙티브 학습실';
    } else if (DATA) {
      applyVolumeTheme(DATA.volume_key);
      const flat = getFlatChapters();
      const idx = flat.findIndex((c) => c.slug === CURRENT_SLUG);
      const sel = document.getElementById('chSelect');
      if (sel) sel.value = CURRENT_SLUG;
      const pBtn = document.getElementById('prevChBtn');
      const nBtn = document.getElementById('nextChBtn');
      if (pBtn) pBtn.disabled = idx <= 0;
      if (nBtn) nBtn.disabled = idx < 0 || idx >= flat.length - 1;
      document.title = `${DATA.chapter_code} ${DATA.chapter_title} · 문장의 질서`;
    }
  }

  async function openChapter(slug, targetView = 'home', pushHash = true) {
    TTS.stop();
    stopPracticeTimer();
    if (IS_LOCKED && LOCKED_SLUG) slug = LOCKED_SLUG;
    const meta = findChapterMetaBySlug(slug);
    if (!meta) { if (!IS_LOCKED) openHub(hubMeta.selectedVol, pushHash); return; }

    const needSwitch = slug !== CURRENT_SLUG || !DATA;
    if (needSwitch) {
      // Show subtle loading inside target section
      showOnlySection(targetView);
      const sec = document.getElementById('view-' + targetView);
      if (sec) sec.innerHTML = `<div class="hub-loading">${esc(meta.chapter_code)} ${esc(meta.chapter_title)} 불러오는 중…</div>`;

      try {
        if (!CHAPTER_CACHE[slug]) {
          const res = await fetch(`./data/${slug}.json?v=${encodeURIComponent(MANIFEST.build_ver || '1')}`);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          CHAPTER_CACHE[slug] = await res.json();
        }
        DATA = CHAPTER_CACHE[slug];
        CURRENT_SLUG = slug;
        loadChapterSaved(slug);
        resetAllChapterUIState();
      } catch (err) {
        if (sec) {
          sec.innerHTML = `
            <div class="editorial-card" style="max-width:620px;margin:32px auto;text-align:center">
              <h2 class="concept-h2">챕터 데이터를 불러올 수 없습니다</h2>
              <p style="color:var(--ink-2)">로컬 파일(<code>file://</code>)로 직접 연 경우 브라우저 보안 정책상 챕터 JSON 로딩이 차단됩니다. <strong>GitHub Pages 링크(https://...)</strong>에서 열어 주세요.</p>
              <button type="button" class="btn btn-primary" id="errBackHubBtn">허브로 돌아가기</button>
            </div>`;
          const b = document.getElementById('errBackHubBtn');
          if (b) b.addEventListener('click', () => openHub());
        }
        return;
      }
    }

    hubMeta.selectedVol = meta.volume_key;
    hubMeta.lastSlug = slug;
    hubMeta.lastView = targetView;
    persistHubMeta();

    navigate(targetView, pushHash);
  }

  function openHub(volKey, pushHash = true) {
    if (IS_LOCKED) { navigate('home', pushHash); return; }
    TTS.stop();
    stopPracticeTimer();
    if (volKey && VOL_PALETTES[volKey]) {
      hubMeta.selectedVol = volKey;
      persistHubMeta();
    }
    state.view = 'hub';
    showOnlySection('hub');
    syncChromeForContext();
    if (pushHash) {
      const h = '#hub' + (hubMeta.selectedVol ? '/' + hubMeta.selectedVol.replace('eng_', '') : '');
      try { history.replaceState(null, '', h); } catch (e) {}
    }
    renderHub();
    updateGlobalProgress();
    window.scrollTo(0, 0);
  }

  function showOnlySection(viewName) {
    document.querySelectorAll('.section-view').forEach((sec) => {
      sec.hidden = sec.id !== 'view-' + viewName;
    });
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      if (btn.dataset.view === viewName) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
  }

  function navigate(view, pushHash = true) {
    TTS.stop();
    stopPracticeTimer();
    if (view === 'hub' && IS_HUB) { openHub(hubMeta.selectedVol, pushHash); return; }
    const valid = ['home', 'concept', 'syntax', 'vocab', 'practice'];
    if (!valid.includes(view)) view = 'home';
    state.view = view;
    showOnlySection(view);
    syncChromeForContext();

    if (IS_HUB && !IS_LOCKED && CURRENT_SLUG) {
      hubMeta.lastSlug = CURRENT_SLUG;
      hubMeta.lastView = view;
      persistHubMeta();
      const chShort = 'ch' + DATA.chapter_code.replace(/\D+/g, '').padStart(2, '0');
      if (pushHash) {
        try { history.replaceState(null, '', `#${chShort}/${view}`); } catch (e) {}
      }
    } else if (pushHash) {
      try { history.replaceState(null, '', '#' + view); } catch (e) {}
    }

    renderCurrentView();
    updateGlobalProgress();
    window.scrollTo(0, 0);
  }

  function renderCurrentView() {
    if (state.view === 'hub') renderHub();
    else if (state.view === 'home') renderHome();
    else if (state.view === 'concept') renderConcept();
    else if (state.view === 'syntax') renderSyntax();
    else if (state.view === 'vocab') renderVocab();
    else if (state.view === 'practice') renderPractice();
  }

  // =========================================================================
  // 5B. VIEW HUB: 3-VOLUME 24-CHAPTER MASTER DASHBOARD
  // =========================================================================
  function renderHub() {
    if (!MANIFEST) return;
    const el = document.getElementById('view-hub');
    const curVolKey = hubMeta.selectedVol || 'eng_vol1';
    const curVol = MANIFEST.volumes.find((v) => v.volume_key === curVolKey) || MANIFEST.volumes[0];
    const lastMeta = hubMeta.lastSlug ? findChapterMetaBySlug(hubMeta.lastSlug) : null;
    const viewLabels = { home: '개요', concept: '개념·도식', syntax: '구문 분석실', vocab: '어휘·청크', practice: '실전·5단계' };

    el.innerHTML = `
      <article class="hero-sheet">
        <div class="hero-eyebrow">
          <span>BORN ENGLISH</span>
          <span class="sep">/</span>
          <span>2028 CSAT EDITION</span>
          <span class="sep">/</span>
          <span>교재 · 강의 PPTX 100% 연동</span>
        </div>
        <h1 class="hero-h1">문장의 질서 : SYNTAX ANATOMY</h1>
        <p class="hero-subtitle">영어 문장을 뼈와 살로 해부하는 2028 수능 정통 구문독해. 전 3권 24강 모든 대표 예문·드릴·어휘·실전 문항을 책·PPT와 동일한 4색 컬러 스캔으로 훈련합니다.</p>
        <div class="hero-stats">
          <div class="hero-stat"><b>${MANIFEST.totals.chapters}강</b><span>전 3권 · ${MANIFEST.totals.themes} 테마</span></div>
          <div class="hero-stat"><b>${MANIFEST.totals.syntax_sentences.toLocaleString()}</b><span>4색 스캔 구문 문장</span></div>
          <div class="hero-stat"><b>${MANIFEST.totals.words.toLocaleString()}</b><span>필수·학술 어휘</span></div>
          <div class="hero-stat"><b>${MANIFEST.totals.problems.toLocaleString()}</b><span>실전·누적·미니테스트</span></div>
        </div>
      </article>

      ${lastMeta ? `
        <div class="resume-strip">
          <div class="resume-info">
            <span class="resume-kicker">CONTINUE STUDY · 최근 학습 이어하기</span>
            <span class="resume-title">${esc(lastMeta.chapter_code)} ${esc(lastMeta.chapter_title)} · ${viewLabels[hubMeta.lastView] || '구문 분석실'}</span>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="resumeLastBtn">이어 학습하기 ${ICO.arrowR}</button>
        </div>
      ` : ''}

      ${SCAN_LEGEND_HTML}

      <section class="vol-selector-grid" role="tablist" aria-label="권 선택">
        ${MANIFEST.volumes.map((v) => {
          const pal = VOL_PALETTES[v.volume_key] || VOL_PALETTES.eng_vol1;
          const vPct = Math.round(v.chapters.reduce((a, c) => a + (hubMeta.chPct[c.slug] || 0), 0) / Math.max(1, v.chapters.length));
          return `
            <button type="button" class="vol-card" role="tab"
              data-vol="${esc(v.volume_key)}"
              aria-selected="${v.volume_key === curVol.volume_key}"
              style="--vc-brand:${pal.brand};--vc-tint:${pal.soft}">
              <div class="vol-card-top">
                <span>${esc(v.ch_range)}</span>
                <span class="vol-band">${esc(v.target_grade_band)}</span>
              </div>
              <h2>${esc(v.title)}</h2>
              <p>${esc(v.tagline)}</p>
              <div class="vol-card-prog">
                <div class="mini-bar"><div class="mini-bar-fill" style="width:${vPct}%;background:${pal.brand}"></div></div>
                <span>${vPct}% 완료</span>
              </div>
            </button>
          `;
        }).join('')}
      </section>

      <div class="view-header" style="margin-bottom:14px">
        <div>
          <div class="view-eyebrow">${esc(curVol.vol_en)} · ${esc(curVol.target_grade_band)}</div>
          <h2 class="view-title" style="font-size:21px">${esc(curVol.title)} (${curVol.chapters.length}강)</h2>
        </div>
        <span class="badge-muted">카드의 모듈 버튼을 누르면 해당 학습실로 바로 입장합니다</span>
      </div>

      <section class="hub-ch-grid" aria-label="${esc(curVol.title)} 챕터 목록">
        ${curVol.chapters.map((ch) => {
          const cp = hubMeta.chPct[ch.slug] || 0;
          const isRecent = hubMeta.lastSlug === ch.slug;
          return `
            <article class="hub-ch-card ${isRecent ? 'is-recent' : ''}">
              <div class="hub-ch-head">
                <span class="hub-ch-code">${esc(ch.chapter_code)}</span>
                <div class="hub-ch-head-right">
                  <button type="button" class="hub-copy-btn" data-copy-ch="${esc(ch.chapter_code)}" title="학생에게 이 챕터만 보이도록 단독 링크 복사">${ICO.link} 학생 링크</button>
                  <span class="hub-ch-pct ${cp > 0 ? 'has-prog' : ''}">${cp > 0 ? `진도 ${cp}%` : '학습 전'}</span>
                </div>
              </div>
              <h3 class="hub-ch-title">${esc(ch.chapter_title)}</h3>
              <div class="hub-ch-meta">테마 ${ch.themes} · 구문 ${ch.syntax_sentences}문장 · 어휘 ${ch.words} · 실전 ${ch.problems}문항</div>
              <div class="hub-ch-btns">
                <button type="button" class="hub-mod-btn" data-open-ch="${esc(ch.slug)}" data-open-view="concept">개념·도식</button>
                <button type="button" class="hub-mod-btn is-core" data-open-ch="${esc(ch.slug)}" data-open-view="syntax">구문 분석실</button>
                <button type="button" class="hub-mod-btn" data-open-ch="${esc(ch.slug)}" data-open-view="vocab">어휘·청크</button>
                <button type="button" class="hub-mod-btn" data-open-ch="${esc(ch.slug)}" data-open-view="practice">실전·5단계</button>
              </div>
              <div class="mini-bar" style="max-width:100%"><div class="mini-bar-fill" style="width:${cp}%"></div></div>
            </article>
          `;
        }).join('')}
      </section>
    `;

    const resBtn = document.getElementById('resumeLastBtn');
    if (resBtn && lastMeta) {
      resBtn.addEventListener('click', () => openChapter(lastMeta.slug, hubMeta.lastView || 'syntax'));
    }

    el.querySelectorAll('.vol-card').forEach((btn) => {
      btn.addEventListener('click', () => openHub(btn.dataset.vol));
    });

    el.querySelectorAll('[data-open-ch]').forEach((btn) => {
      btn.addEventListener('click', () => openChapter(btn.dataset.openCh, btn.dataset.openView));
    });

    el.querySelectorAll('[data-copy-ch]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        copyWithFeedback(getLockedShareUrl(btn.dataset.copyCh), btn, '링크 복사됨');
      });
    });
  }

  // =========================================================================
  // 6. VIEW 0: CHAPTER HOME OVERVIEW
  // =========================================================================
  function renderHome() {
    if (!DATA) return;
    const el = document.getElementById('view-home');
    const cDone = Object.values(saved.conceptDone).filter(Boolean).length;
    const sDone = Object.keys(saved.syntaxSolved).length;
    const vDone = Object.values(saved.knownWords).filter(Boolean).length;
    const maintLen = DATA.maintenance ? DATA.maintenance.length : 0;
    const pTotal = DATA.core_problems.length + maintLen + DATA.unit_check.length;
    const pDone = Object.keys(saved.practiceDone).length;
    const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

    el.innerHTML = `
      <article class="hero-sheet">
        <div class="hero-eyebrow">
          <span>SYNTAX ANATOMY</span>
          <span class="sep">/</span>
          <span>${esc(DATA.curriculum_meta.volume_title)}</span>
          <span class="sep">/</span>
          <span>${esc(DATA.chapter_code)}</span>
          <span class="sep">/</span>
          <span>${esc(DATA.curriculum_meta.target_grade_band)}</span>
        </div>
        <h1 class="hero-h1">${esc(DATA.chapter_title)}</h1>
        <p class="hero-subtitle">${esc(DATA.subtitle)}</p>
        <div class="hero-stats">
          <div class="hero-stat"><b>${DATA.themes.length}</b><span>핵심 구문 테마</span></div>
          <div class="hero-stat"><b>${DATA.syntax_sentences.length}</b><span>4색 스캔 분석 문장</span></div>
          <div class="hero-stat"><b>${DATA.vocab.all_words.length}</b><span>필수·학술 어휘</span></div>
          <div class="hero-stat"><b>${pTotal}</b><span>본편·누적·미니테스트</span></div>
        </div>
      </article>

      ${IS_HUB && !IS_LOCKED ? `
        <div class="teacher-share-bar" aria-label="학생 단독 배포 링크 복사">
          <div class="teacher-share-text">
            <span class="teacher-share-badge">단독 공유</span>
            <span>학생에게 <strong>${esc(DATA.chapter_code)}</strong>만 보이게 공유 (타 챕터·허브 이동 버튼 숨김)</span>
          </div>
          <div class="teacher-share-actions">
            <button type="button" class="btn btn-sm" id="copyLockedChBtn">${ICO.link} 이 강 단독 링크 복사</button>
            <button type="button" class="btn btn-sm" id="copyLockedSyntaxBtn">${ICO.link} 구문 분석실 바로가기 복사</button>
          </div>
        </div>
      ` : ''}

      <section class="rulebook-card" aria-label="STEP 0 행동강령 및 4색 컬러 스캔 약속">
        <div class="rulebook-top">
          <div class="rulebook-head">
            <span class="rulebook-kicker">STEP 0 · CHAPTER ACTION RULE (교재·PPT 100% 동일)</span>
          </div>
          <p class="rulebook-step0">${esc(DATA.action_card.step0_rule)}</p>
        </div>
        <div class="rulebook-body">
          <ul class="mantra-grid">
            ${DATA.action_card.fixed_mantras.map((m, i) => `
              <li class="mantra-item">
                <span class="mantra-no">0${i + 1}</span>
                <span>${esc(m)}</span>
              </li>
            `).join('')}
          </ul>

          <div class="scan-promise-grid" aria-label="4색 컬러 스캔 5역할 공식 약속">
            <div class="sp-box sp-s"><span class="sp-code">[ S ] 주어</span><span class="sp-desc">파란색 · 핵심 주어 뼈대</span></div>
            <div class="sp-box sp-v"><span class="sp-code">[ V ] 본동사</span><span class="sp-desc">붉은색 볼드 + 밑줄</span></div>
            <div class="sp-box sp-o"><span class="sp-code">[ O / C ] 목적·보어</span><span class="sp-desc">초록색 · 술부 완결 뼈대</span></div>
            <div class="sp-box sp-mod"><span class="sp-code">( MOD ) 수식어</span><span class="sp-desc">보라색 괄호 ( ) 격리</span></div>
            <div class="sp-box sp-adv"><span class="sp-code">&lt; ADV &gt; 부사·전환</span><span class="sp-desc">호박색 꺾쇠 &lt; &gt; 격리</span></div>
          </div>
        </div>
      </section>

      <section class="module-grid" aria-label="학습 모듈 선택">
        <button type="button" class="module-card" data-go="concept">
          <div class="module-card-top">
            <span class="module-step">BOOK 1 · MODULE 01</span>
            <span class="module-tag">${DATA.themes.length}개 테마</span>
          </div>
          <h2>개념 · 1.68x 와이드 도식</h2>
          <p>개념교재·강의 PPT와 동일한 원리 스토리, 핵심 공식, 와이드 구문 도식 SVG, 4색 컬러 스캔 대표 예문을 학습합니다.</p>
          <div class="module-card-foot">
            <div class="module-bar-wrap">
              <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct(cDone, DATA.themes.length)}%"></div></div>
              <span>${cDone} / ${DATA.themes.length} 완료</span>
            </div>
            <span class="module-arrow">시작 ${ICO.arrowR}</span>
          </div>
        </button>

        <button type="button" class="module-card featured" data-go="syntax">
          <div class="module-card-top">
            <span class="module-step">CORE STUDIO · MODULE 02</span>
            <span class="module-tag">${DATA.syntax_sentences.length}문장 · 4색 컬러 스캔</span>
          </div>
          <h2>구문 분석실 (SYNTAX X-RAY)</h2>
          <p>원문 직면 → 살(보라 괄호·호박 꺾쇠) 격리 → 뼈대 직결 아크(파랑 S·빨강 밑줄 V·초록 O/C) → 순차 직독 → 직접 분석 채점.</p>
          <div class="module-card-foot">
            <div class="module-bar-wrap">
              <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct(sDone, DATA.syntax_sentences.length)}%"></div></div>
              <span>${sDone} / ${DATA.syntax_sentences.length} 분석 완료</span>
            </div>
            <span class="module-arrow">분석실 열기 ${ICO.arrowR}</span>
          </div>
        </button>

        <button type="button" class="module-card" data-go="vocab">
          <div class="module-card-top">
            <span class="module-step">VOCAB BOOK · MODULE 03</span>
            <span class="module-tag">${DATA.vocab.all_words.length}어휘 · ${DATA.vocab.syntax_chunks.length}청크 · ${DATA.vocab.context_quiz.length}퀴즈</span>
          </div>
          <h2>어휘 · 핵심 구문 청크</h2>
          <p>어휘북과 1:1 연동된 단어장·플래시카드·뜻/철자 테스트·구문 청크·문맥 빈칸 퀴즈를 원어민 음성과 함께 훈련합니다.</p>
          <div class="module-card-foot">
            <div class="module-bar-wrap">
              <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct(vDone, DATA.vocab.all_words.length)}%"></div></div>
              <span>${vDone} / ${DATA.vocab.all_words.length} 암기</span>
            </div>
            <span class="module-arrow">시작 ${ICO.arrowR}</span>
          </div>
        </button>

        <button type="button" class="module-card" data-go="practice">
          <div class="module-card-top">
            <span class="module-step">BOOK 2·3 · MODULE 04</span>
            <span class="module-tag">본편 ${DATA.core_problems.length}${maintLen ? ` + 누적 ${maintLen}` : ''} + 미니테스트 ${DATA.unit_check.length}</span>
          </div>
          <h2>실전 문제 · 5단계 정밀해설</h2>
          <p>유형연습서·정밀해설지와 100% 동일한 문항·4색 컬러 스캔 해부·오역 함정·5단계 행동강령 해설을 제공합니다.</p>
          <div class="module-card-foot">
            <div class="module-bar-wrap">
              <div class="mini-bar"><div class="mini-bar-fill" style="width:${pct(pDone, pTotal)}%"></div></div>
              <span>${pDone} / ${pTotal} 풀이</span>
            </div>
            <span class="module-arrow">시작 ${ICO.arrowR}</span>
          </div>
        </button>
      </section>

      <aside class="opener-note">
        <strong>CHAPTER PROLOGUE · 단원 도입 스토리</strong>
        ${esc(DATA.opener_story)}
      </aside>
    `;

    el.querySelectorAll('[data-go]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.dataset.go));
    });

    const cpAll = document.getElementById('copyLockedChBtn');
    if (cpAll) cpAll.addEventListener('click', () => copyWithFeedback(getLockedShareUrl(DATA.chapter_code), cpAll, '단독 링크 복사됨'));
    const cpSyn = document.getElementById('copyLockedSyntaxBtn');
    if (cpSyn) cpSyn.addEventListener('click', () => copyWithFeedback(getLockedShareUrl(DATA.chapter_code, 'syntax'), cpSyn, '구문 링크 복사됨'));
  }

  // =========================================================================
  // 7. VIEW 1: CONCEPT & DIAGRAM STUDIO
  // =========================================================================
  function renderConcept() {
    if (!DATA) return;
    const el = document.getElementById('view-concept');
    const t = DATA.themes[state.conceptIdx] || DATA.themes[0];
    const isDone = !!saved.conceptDone[t.code];
    const anchorSentIdx = DATA.syntax_sentences.findIndex((s) => s.id === 'ANC-' + t.code);

    el.innerHTML = `
      <div class="view-header">
        <div>
          <div class="view-eyebrow">${esc(DATA.chapter_code)} · BOOK 1 · CONCEPT & 1.68x WIDE DIAGRAM</div>
          <h1 class="view-title">개념 원리 · 구문 도식</h1>
        </div>
        <button type="button" class="btn ${isDone ? 'btn-primary' : ''}" id="toggleConceptDone">
          ${ICO.check} ${isDone ? '테마 학습 완료됨' : '이 테마 완료 표시'}
        </button>
      </div>

      <div class="theme-tabs" role="tablist">
        ${DATA.themes.map((th, i) => `
          <button type="button" class="theme-tab" role="tab" data-ti="${i}" aria-selected="${i === state.conceptIdx}">
            <div class="theme-tab-top">
              <span>THEME ${esc(th.code)}</span>
              <span>${saved.conceptDone[th.code] ? '완료' : '★'.repeat(th.stars)}</span>
            </div>
            <div class="theme-tab-title">${esc(th.title)}</div>
          </button>
        `).join('')}
      </div>

      <div class="concept-spread">
        <article class="editorial-card">
          <div class="concept-badge-row">
            <span class="badge-pill">${esc(t.concept_type)}</span>
            <span class="badge-muted">${esc(t.concept_label)}</span>
          </div>
          <h2 class="concept-h2">${esc(t.code)} · ${esc(t.title)}</h2>
          <p class="concept-story">${esc(t.nude_story)}</p>

          <div class="formula-box">
            <div class="formula-en">${esc(t.core_pattern.formula_en)}</div>
            <div class="formula-ko">${esc(t.core_pattern.formula_ko)}</div>
            <div class="signal-list">
              <span class="signal-label">SIGNALS</span>
              ${t.core_pattern.signal_words.map((w) => `<span class="signal-word">${esc(w)}</span>`).join('')}
            </div>
          </div>

          <div class="def-box">${fmtMark(t.definition)}</div>

          <ul class="two-lines">
            ${t.first_two_lines.map((line, idx) => `
              <li><span class="step-idx">${idx + 1}</span><span>${fmtMark(line)}</span></li>
            `).join('')}
          </ul>

          <div class="trap-box">
            <b>EXAM TRAP · 자주 걸리는 오역 함정</b>
            ${esc(t.trap)}
          </div>
        </article>

        <aside class="editorial-card">
          <div class="view-eyebrow" style="margin-bottom:10px">STRUCTURAL DIAGRAM (교재·PPT 1.68x 와이드 원본)</div>
          <div class="diagram-frame">${t.diagram_svg}</div>
          <p class="diagram-caption">${esc(t.diagram_caption)}</p>

          <div class="thought-card">
            <span class="thought-kicker">STUDENT QUESTION</span>
            <p class="thought-q">“${esc(t.thought_bubble)}”</p>
          </div>

          <details class="script-details" open>
            <summary>
              <span>선생님 핵심 코멘트 (강의 노트)</span>
              <span style="font-size:11px;color:var(--ink-3)">접기/펼치기</span>
            </summary>
            <div class="script-body">${esc(t.speaker_script)}</div>
          </details>
        </aside>
      </div>

      <div class="concept-bottom-grid">
        <section class="editorial-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <div class="view-eyebrow" style="margin:0">ANCHOR SENTENCE · 대표 예문 컬러 스캔</div>
            <button type="button" class="btn btn-subtle btn-sm ${state.conceptScanOn ? 'btn-icon-active' : ''}" id="toggleConceptScanBtn">
              ${state.conceptScanOn ? '컬러 스캔 켜짐' : '원문만 보기'}
            </button>
          </div>
          <p class="anchor-preview-en">
            ${state.conceptScanOn
              ? renderBookColoredSentenceHtml(t.anchor_sentence.chunks_scan, false)
              : esc(t.anchor_sentence.raw_en)}
          </p>
          <p class="anchor-preview-ko">${esc(t.anchor_sentence.natural_ko)}</p>
          <div class="chip-row">
            <button type="button" class="btn btn-sm" id="playAnchorBtn">${ICO.play} 원어민 듣기</button>
            <button type="button" class="btn btn-primary btn-sm" id="jumpAnchorBtn">구문 분석실에서 단계별 해부 ${ICO.arrowR}</button>
          </div>
        </section>

        <section class="editorial-card">
          <div class="view-eyebrow">EX CHECK-UP · ${esc(t.check_up.tag)}</div>
          <p class="anchor-preview-en">${esc(t.check_up.sentence_en)}</p>
          <p style="font-size:13.5px;font-weight:700;margin:0 0 12px;color:var(--ink-2)">${esc(t.check_up.question_ko)}</p>
          <div class="chip-row">
            <button type="button" class="btn btn-sm" id="playCheckBtn">${ICO.play} 듣기</button>
            <button type="button" class="btn btn-subtle btn-sm" id="toggleHintBtn">${state.conceptHintOpen ? '힌트 숨기기' : '힌트 보기'}</button>
            <button type="button" class="btn btn-sm" id="toggleAnsBtn">${state.conceptAnsOpen ? '정답 숨기기' : '정답·컬러 스캔 확인'}</button>
          </div>
          ${state.conceptHintOpen ? `<div class="checkup-reveal"><strong>힌트:</strong> ${esc(t.check_up.hint)}</div>` : ''}
          ${state.conceptAnsOpen ? `
            <div class="checkup-reveal">
              <div style="font-weight:700;color:var(--ok);margin-bottom:8px">${esc(t.check_up.answer_ko)}</div>
              <div style="font-family:var(--f-en);font-size:16px;line-height:1.75;margin-bottom:8px">
                ${renderBookColoredSentenceHtml(t.check_up.chunks_scan, true)}
              </div>
              <div class="chip-row" style="gap:6px">
                ${t.check_up.chunks_scan.map((ch) => `
                  <span style="background:var(--sheet);border:1px solid var(--line);border-radius:4px;padding:3px 8px;font-size:12.5px">
                    <span class="role-badge t-${ch.primary}" style="margin-right:4px">${esc(ch.badge)}</span>
                    <span>${esc(ch.ko)}</span>
                  </span>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </section>
      </div>
    `;

    el.querySelectorAll('.theme-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        TTS.stop();
        state.conceptIdx = +btn.dataset.ti;
        state.conceptHintOpen = false;
        state.conceptAnsOpen = false;
        renderConcept();
      });
    });

    document.getElementById('toggleConceptDone').addEventListener('click', () => {
      saved.conceptDone[t.code] = !saved.conceptDone[t.code];
      persist();
      renderConcept();
    });

    document.getElementById('toggleConceptScanBtn').addEventListener('click', () => {
      state.conceptScanOn = !state.conceptScanOn;
      renderConcept();
    });

    document.getElementById('playAnchorBtn').addEventListener('click', (e) => {
      TTS.speak(t.anchor_sentence.raw_en, 'anchor-' + t.code, e.currentTarget);
    });

    document.getElementById('playCheckBtn').addEventListener('click', (e) => {
      TTS.speak(t.check_up.sentence_en, 'check-' + t.code, e.currentTarget);
    });

    document.getElementById('jumpAnchorBtn').addEventListener('click', () => {
      state.syntaxTheme = 'all';
      state.syntaxMode = 'xray';
      state.syntaxLayout = 'single';
      state.syntaxIdx = anchorSentIdx >= 0 ? anchorSentIdx : 0;
      state.xrayStep = 0;
      navigate('syntax');
    });

    document.getElementById('toggleHintBtn').addEventListener('click', () => { state.conceptHintOpen = !state.conceptHintOpen; renderConcept(); });
    document.getElementById('toggleAnsBtn').addEventListener('click', () => { state.conceptAnsOpen = !state.conceptAnsOpen; renderConcept(); });
  }

  // =========================================================================
  // 8. VIEW 2: SYNTAX X-RAY STUDIO — BOOK & PPTX 4-COLOR SCAN 100% SYNC
  // =========================================================================
  let arcObserver = null;

  function getFilteredSentences() {
    if (!DATA) return [];
    if (state.syntaxTheme === 'all') return DATA.syntax_sentences;
    if (state.syntaxTheme === 'bookmarked') return DATA.syntax_sentences.filter((s) => saved.bookmarks[s.id]);
    return DATA.syntax_sentences.filter((s) => s.theme_code === state.syntaxTheme);
  }

  function resetSentenceViewState() {
    state.xrayStep = 0;
    state.activeChunkIdx = 0;
    state.railMaskedMode = false;
    state.railRevealCount = 1;
    state.solveAssignments = {};
    state.solveGraded = false;
  }

  function renderSyntax() {
    if (!DATA) return;
    if (arcObserver) { arcObserver.disconnect(); arcObserver = null; }
    const el = document.getElementById('view-syntax');
    const pool = getFilteredSentences();
    if (state.syntaxIdx >= pool.length) state.syntaxIdx = Math.max(0, pool.length - 1);
    const bmCount = Object.values(saved.bookmarks).filter(Boolean).length;

    const themeFilters = [
      { id: 'all', label: '전체', count: DATA.syntax_sentences.length },
      ...DATA.themes.map((t) => ({
        id: t.code,
        label: t.code + ' ' + t.title.split('(')[0].trim().slice(0, 10),
        count: DATA.syntax_sentences.filter((s) => s.theme_code === t.code).length,
      })),
      { id: 'bookmarked', label: '복습 북마크', count: bmCount },
    ];

    el.innerHTML = `
      <div class="view-header">
        <div>
          <div class="view-eyebrow">${esc(DATA.chapter_code)} · 4-COLOR SYNTAX SCAN X-RAY STUDIO</div>
          <h1 class="view-title">구문 분석실</h1>
        </div>
        <div class="chip-row">
          <div class="seg-control" role="group" aria-label="분석 모드">
            <button type="button" class="seg-btn" data-smode="xray" aria-pressed="${state.syntaxMode === 'xray'}">단계별 해부</button>
            <button type="button" class="seg-btn" data-smode="solve" aria-pressed="${state.syntaxMode === 'solve'}">직접 분석 풀이</button>
          </div>
          <div class="seg-control" role="group" aria-label="보기 형식">
            <button type="button" class="seg-btn" data-slayout="single" aria-pressed="${state.syntaxLayout === 'single'}">한 문장씩</button>
            <button type="button" class="seg-btn" data-slayout="list" aria-pressed="${state.syntaxLayout === 'list'}">전체 목록</button>
          </div>
          <button type="button" class="btn btn-subtle btn-sm" id="toggleFontBtn" title="영문 서체 전환">
            ${hubMeta.enSans ? 'Aa 고딕' : 'Aa Georgia'}
          </button>
        </div>
      </div>

      <div class="syntax-subbar">
        <div class="chip-row" role="group" aria-label="테마 필터">
          ${themeFilters.map((f) => `
            <button type="button" class="filter-chip" data-stheme="${esc(f.id)}" aria-pressed="${state.syntaxTheme === f.id}">
              ${esc(f.label)}<span class="cnt">${f.count}</span>
            </button>
          `).join('')}
        </div>
      </div>

      ${SCAN_LEGEND_HTML}

      <div id="syntaxBody"></div>
    `;

    el.querySelectorAll('[data-smode]').forEach((b) => {
      b.addEventListener('click', () => {
        TTS.stop();
        state.syntaxMode = b.dataset.smode;
        state.syntaxLayout = 'single';
        state.solveAssignments = {};
        state.solveGraded = false;
        renderSyntax();
      });
    });

    el.querySelectorAll('[data-slayout]').forEach((b) => {
      b.addEventListener('click', () => { TTS.stop(); state.syntaxLayout = b.dataset.slayout; renderSyntax(); });
    });

    el.querySelectorAll('[data-stheme]').forEach((b) => {
      b.addEventListener('click', () => {
        TTS.stop();
        state.syntaxTheme = b.dataset.stheme;
        state.syntaxIdx = 0;
        resetSentenceViewState();
        renderSyntax();
      });
    });

    document.getElementById('toggleFontBtn').addEventListener('click', () => {
      hubMeta.enSans = !hubMeta.enSans;
      document.body.classList.toggle('en-sans', hubMeta.enSans);
      persistHubMeta();
      renderSyntax();
    });

    const body = document.getElementById('syntaxBody');
    if (!pool.length) {
      body.innerHTML = `<div class="editorial-card" style="text-align:center;padding:48px 20px;color:var(--ink-2);margin-top:12px">북마크된 복습 문장이 아직 없습니다. 문장 우측 상단의 별표(복습) 버튼을 눌러 어려운 문장을 모아 보세요.</div>`;
      return;
    }

    if (state.syntaxLayout === 'list') renderSyntaxList(body, pool);
    else renderSyntaxStage(body, pool, pool[state.syntaxIdx]);
  }

  function getStepCoachCopy(sent, step) {
    const modCount = sent.chunks.filter((c) => c.primary === 'mod').length;
    const advCount = sent.chunks.filter((c) => c.primary === 'adv').length;
    const hasSC = sent.chunks.some((c) => c.subrole === 'sc');
    const hasOC = sent.chunks.some((c) => c.subrole === 'oc');
    const hasIODO = sent.chunks.some((c) => c.subrole === 'io') && sent.chunks.some((c) => c.subrole === 'do');

    if (step === 0) return `<strong>Step 0 · 원문 직면</strong> 흑백 시험지 그대로 문장을 마주합니다. 읽기 전 1초 동안 수식어 괄호 ( )·부사 꺾쇠 &lt; &gt;와 본동사 자리를 눈으로 먼저 짚어 보세요.`;
    if (step === 1) {
      const parts = [];
      if (modCount) parts.push(`보라색 수식어 ( ) ${modCount}개`);
      if (advCount) parts.push(`호박색 부사·전환 < > ${advCount}개`);
      if (parts.length) return `<strong>Step 1 · 살(수식·부사) 격리</strong> ${parts.join('와 ')}를 괄호로 격리해 흐리게 비웠습니다. 괄호 밖의 진한 뼈대만 먼저 연결해 보세요.`;
      return `<strong>Step 1 · 살(수식·부사) 확인</strong> 이 문장은 덧붙은 수식어 살이 없는 순수 뼈대 문장입니다. 바로 뼈대 직결로 넘어가세요.`;
    }
    if (step === 2) {
      let extra = '파란색 핵심 주어 [S]와 붉은 밑줄 본동사 [V]가 수식어를 건너뛰어 직결됩니다.';
      if (hasOC) extra = '5형식 넥서스 구조입니다. 초록색 목적어(O)와 목적격보어(OC)가 주술 관계(O = OC)로 묶입니다.';
      else if (hasSC) extra = '2형식 연결동사 구조입니다. 파란색 주어(S)와 초록색 주격보어(SC)의 등호(S = SC)를 확인하세요.';
      else if (hasIODO) extra = '4형식 수여동사 구조입니다. 초록색 목적어 영역에서 IO(~에게)와 DO(~을)의 경계를 갈라 읽으세요.';
      return `<strong>Step 2 · 뼈대 직결 (4색 스캔)</strong> ${extra}`;
    }
    if (step === 3) return `<strong>Step 3 · 의미 덩어리 직독직해</strong> 교재·PPT와 동일한 4색 컬러 스캔으로 앞에서 뒤로 한 덩어리씩 읽습니다. 덩어리를 클릭하면 개별 음성과 역할을 확인합니다.`;
    return `<strong>Step 4 · 완전 통합</strong> 5가지 컬러 스캔 렌즈를 자유롭게 켜고 끄며 구조 감각을 고정하세요. 이어서 직접 분석 풀이에 도전해 보세요.`;
  }

  function renderSyntaxStage(container, pool, sent) {
    const isBookmarked = !!saved.bookmarks[sent.id];
    const isSolved = saved.syntaxSolved[sent.id];
    const srcCls = sent.source_type === 'ANCHOR' ? 'is-anchor' : sent.source_type === 'CHECK' ? 'is-check' : '';

    const stepsMeta = [
      { n: 0, label: '원문 직면' },
      { n: 1, label: '살 격리 ( ) < >' },
      { n: 2, label: '뼈대 직결' },
      { n: 3, label: '덩어리 직독' },
      { n: 4, label: '완전 통합' },
    ];

    container.innerHTML = `
      <div class="syntax-stage">
        <div class="stage-meta">
          <div class="stage-meta-left">
            <span class="sent-index">${String(state.syntaxIdx + 1).padStart(2, '0')} / ${String(pool.length).padStart(2, '0')}</span>
            <span class="src-badge ${srcCls}">${esc(sent.source_label)}</span>
            <span class="stage-theme-name">${esc(sent.theme_code)} · ${esc(sent.theme_title)}</span>
            ${isSolved ? `<span class="badge-pill" style="background:var(--ok-bg);color:var(--ok);border-color:var(--ok-line)">풀이 ${isSolved.ok}/${isSolved.total}</span>` : ''}
          </div>
          <div class="stage-audio-actions">
            <button type="button" class="btn btn-sm" id="playFullSentBtn">${ICO.play} 문장 듣기</button>
            <button type="button" class="btn btn-sm" id="playSeqSentBtn">${ICO.seq} 덩어리 순차 직독</button>
            <button type="button" class="btn btn-subtle btn-sm ${isBookmarked ? 'btn-icon-active' : ''}" id="bmBtn" aria-pressed="${isBookmarked}">
              ${isBookmarked ? ICO.starFill : ICO.star} 복습
            </button>
          </div>
        </div>

        ${state.syntaxMode === 'xray' ? renderXrayBodyHtml(sent, stepsMeta) : renderSolveBodyHtml(sent)}

        <div class="stage-footer">
          <button type="button" class="btn btn-sm" id="prevSentBtn" ${state.syntaxIdx === 0 ? 'disabled' : ''}>${ICO.arrowL} 이전 문장</button>
          <select class="sent-jump-select" id="sentJumpSelect" aria-label="문장 바로 이동">
            ${pool.map((s, idx) => `
              <option value="${idx}" ${idx === state.syntaxIdx ? 'selected' : ''}>
                ${String(idx + 1).padStart(2, '0')}. [${s.source_label}] ${esc(s.raw_en.slice(0, 44))}${s.raw_en.length > 44 ? '…' : ''}
              </option>
            `).join('')}
          </select>
          <button type="button" class="btn btn-sm" id="nextSentBtn" ${state.syntaxIdx === pool.length - 1 ? 'disabled' : ''}>다음 문장 ${ICO.arrowR}</button>
        </div>
      </div>
    `;

    document.getElementById('playFullSentBtn').addEventListener('click', (e) => TTS.speak(sent.raw_en, 'sent-' + sent.id, e.currentTarget));

    document.getElementById('playSeqSentBtn').addEventListener('click', (e) => {
      if (state.syntaxMode === 'xray' && state.xrayStep < 3) {
        state.xrayStep = 3;
        renderSyntaxStage(container, pool, sent);
        runSequentialRead(sent, document.getElementById('playSeqSentBtn'));
        return;
      }
      runSequentialRead(sent, e.currentTarget);
    });

    document.getElementById('bmBtn').addEventListener('click', () => {
      saved.bookmarks[sent.id] = !saved.bookmarks[sent.id];
      persist();
      renderSyntax();
    });

    document.getElementById('prevSentBtn').addEventListener('click', () => {
      if (state.syntaxIdx > 0) { TTS.stop(); state.syntaxIdx--; resetSentenceViewState(); renderSyntaxStage(container, pool, pool[state.syntaxIdx]); }
    });

    document.getElementById('nextSentBtn').addEventListener('click', () => {
      if (state.syntaxIdx < pool.length - 1) { TTS.stop(); state.syntaxIdx++; resetSentenceViewState(); renderSyntaxStage(container, pool, pool[state.syntaxIdx]); }
    });

    document.getElementById('sentJumpSelect').addEventListener('change', (e) => {
      TTS.stop(); state.syntaxIdx = +e.target.value; resetSentenceViewState(); renderSyntaxStage(container, pool, pool[state.syntaxIdx]);
    });

    if (state.syntaxMode === 'xray') wireXrayInteractions(container, pool, sent);
    else wireSolveInteractions(container, pool, sent);
  }

  function runSequentialRead(sent, btnEl) {
    TTS.speakSequence(
      sent.chunks,
      btnEl,
      (idx) => {
        document.querySelectorAll('.speaking').forEach((n) => n.classList.remove('speaking'));
        const inlineEl = document.querySelector(`.x-chunk[data-ci="${idx}"]`);
        const cardEl = document.querySelector(`.chunk-card[data-ci="${idx}"]`);
        if (inlineEl) inlineEl.classList.add('speaking');
        if (cardEl) {
          cardEl.classList.remove('masked');
          cardEl.classList.add('speaking');
          cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        state.activeChunkIdx = idx;
        updateChunkInspector(sent);
      },
      () => {}
    );
  }

  function renderXrayBodyHtml(sent, stepsMeta) {
    const st = state.xrayStep;
    const lensClasses = st === 4
      ? [
          state.lens.s ? 'lens-s' : '',
          state.lens.v ? 'lens-v' : '',
          state.lens.o ? 'lens-o' : '',
          state.lens.mod ? 'lens-mod' : '',
          state.lens.adv ? 'lens-adv' : '',
          state.lens.dimFlesh ? 'dim-flesh' : '',
        ].filter(Boolean).join(' ')
      : '';

    const inlineHtml = sent.chunks.map((ch, i) => {
      const lb = ch.primary === 'mod' ? '(' : (ch.primary === 'adv' ? '<' : '');
      const rb = ch.primary === 'mod' ? ')' : (ch.primary === 'adv' ? '>' : '');
      const hasAlready = (ch.primary === 'mod' && ch.en.startsWith('(') && ch.en.endsWith(')'))
        || (ch.primary === 'adv' && ch.en.startsWith('<') && ch.en.endsWith('>'));
      const isShort = ch.en.length <= 24;
      const cls = [
        'x-chunk',
        'role-' + ch.primary,
        ch.is_flesh ? 'is-flesh' : 'is-core',
        isShort ? 'is-short' : '',
        st === 3 && i === state.activeChunkIdx ? 'is-active-chunk' : '',
      ].filter(Boolean).join(' ');

      const words = ch.en.split(' ');
      const firstWord = words[0] || '';
      const restWords = words.length > 1 ? ' ' + words.slice(1).join(' ') : '';
      const tagHtml = `<span class="x-tag t-${ch.primary}">${esc(ch.badge)}</span>`;
      const openB = ch.is_flesh && !hasAlready ? `<span class="x-brk">${esc(lb)}</span>` : '';
      const closeB = ch.is_flesh && !hasAlready ? `<span class="x-brk">${esc(rb)}</span>` : '';
      const textHtml = `<span class="x-lead-glue">${openB}${tagHtml}<span class="x-txt">${esc(firstWord)}</span></span>${restWords ? `<span class="x-txt">${esc(restWords)}</span>` : ''}${closeB}`;
      const slash = i < sent.chunks.length - 1 ? '<span class="x-slash" aria-hidden="true">/</span>' : '';
      return `<span class="${cls}" data-ci="${i}" title="${esc(ch.detail)} — 클릭하여 듣기">${textHtml}</span>${slash}`;
    }).join(' ');

    let skeletonHtml = '';
    if (st === 2) {
      const coreChunks = sent.chunks.filter((c) => !c.is_flesh);
      skeletonHtml = `
        <div class="skeleton-strip">
          <div class="skeleton-kicker">
            <span>EXTRACTED CORE SKELETON · 살(MOD·ADV)을 걷어낸 핵심 뼈대</span>
            <span>전체 ${sent.chunks.length}덩어리 중 뼈대 ${coreChunks.length}덩어리</span>
          </div>
          <div class="skeleton-nodes">
            ${coreChunks.map((ch, idx) => {
              let conn = '';
              if (idx > 0) {
                const prev = coreChunks[idx - 1];
                if (ch.subrole === 'oc' && prev.primary === 'o') conn = '<span class="skel-connector is-nexus">O = OC 넥서스</span>';
                else if (ch.subrole === 'sc') conn = '<span class="skel-connector is-nexus">S = SC 보어</span>';
                else if (prev.subrole === 'io' && ch.subrole === 'do') conn = '<span class="skel-connector is-dative">IO(~에게) / DO(~을)</span>';
                else conn = '<span class="skel-connector">→</span>';
              }
              const dm = ch.detail.match(/\(([^)]+)\)/);
              const subDesc = dm ? dm[1] : ROLE_META[ch.primary].ko;
              return `${conn}
                <div class="skel-node r-${ch.primary}">
                  <span class="skel-role">${esc(ch.badge)} · ${esc(subDesc)}</span>
                  <span class="skel-en">${esc(ch.en)}</span>
                  <span class="skel-ko">${esc(ch.ko)}</span>
                </div>`;
            }).join('')}
          </div>
        </div>
      `;
    }

    let chunkRailHtml = '';
    if (st === 3) {
      const activeCh = sent.chunks[state.activeChunkIdx] || sent.chunks[0];
      chunkRailHtml = `
        <div class="chunk-rail-panel">
          <div class="rail-head">
            <span class="rail-kicker">CHUNK-BY-CHUNK READING · 앞에서 뒤로 4색 컬러 스캔 직독직해</span>
            <div class="rail-controls">
              <button type="button" class="btn btn-subtle btn-sm ${state.railMaskedMode ? 'btn-icon-active' : ''}" id="toggleMaskRailBtn">
                ${ICO.eye} ${state.railMaskedMode ? '전체 덩어리 보기' : '한 덩어리씩 가리고 열기'}
              </button>
              ${state.railMaskedMode && state.railRevealCount < sent.chunks.length ? `
                <button type="button" class="btn btn-primary btn-sm" id="revealNextChunkBtn">
                  다음 덩어리 열기 (${state.railRevealCount}/${sent.chunks.length}) ${ICO.arrowR}
                </button>
              ` : ''}
            </div>
          </div>

          <div class="chunk-rail">
            ${sent.chunks.map((ch, idx) => {
              const masked = state.railMaskedMode && idx >= state.railRevealCount;
              const active = idx === state.activeChunkIdx;
              return `
                <button type="button" class="chunk-card r-${ch.primary} ${active ? 'active' : ''} ${masked ? 'masked' : ''}" data-ci="${idx}">
                  <div class="cc-top">
                    <span class="cc-num">0${idx + 1}</span>
                    <span class="role-badge t-${ch.primary}">${esc(ch.badge)}</span>
                  </div>
                  <div class="cc-en">${esc(formatChunkDisplayEn(ch))}</div>
                  <div class="cc-role-detail">${esc(ch.detail)}</div>
                  <div class="cc-ko">${esc(ch.ko)}</div>
                </button>
              `;
            }).join('')}
          </div>

          <div class="chunk-inspector" id="chunkInspector">
            <div class="insp-body">
              <div class="insp-title">덩어리 0${state.activeChunkIdx + 1} · ${esc(activeCh.detail)}</div>
              <div class="insp-desc">
                <strong style="font-family:var(--f-en);margin-right:6px;color:${ROLE_META[activeCh.primary].color}">${esc(formatChunkDisplayEn(activeCh))}</strong>
                → ${esc(activeCh.ko)}
                ${activeCh.is_flesh ? ' (괄호·꺾쇠로 격리하는 살 성분)' : ' (문장 골격을 이루는 핵심 뼈대)'}
              </div>
            </div>
            <button type="button" class="btn btn-sm" id="playActiveChunkBtn">${ICO.play} 이 덩어리 듣기</button>
          </div>
        </div>
      `;
    }

    let step4Html = '';
    if (st === 4) {
      step4Html = `
        <div class="lens-bar" role="group" aria-label="4색 컬러 스캔 렌즈">
          <span class="lens-label">컬러 스캔 렌즈</span>
          ${['s', 'v', 'o', 'mod', 'adv'].map((r) => `
            <button type="button" class="lens-btn" data-lens="${r}" aria-pressed="${state.lens[r]}">
              <span class="lens-dot" style="background:${ROLE_META[r].color}"></span>
              ${ROLE_META[r].code} ${ROLE_META[r].ko}
            </button>
          `).join('')}
          <button type="button" class="lens-btn" data-lens="dimFlesh" aria-pressed="${state.lens.dimFlesh}">살(MOD·ADV) 흐리게</button>
          <button type="button" class="lens-btn" data-lens="ko" aria-pressed="${state.lens.ko}">직독 한글</button>
        </div>

        ${state.lens.ko ? `
          <div class="inline-gloss-strip">
            ${sent.chunks.map((ch, i) => `
              <span class="ig-item">
                ${i > 0 ? '<span class="ig-slash">/</span>' : ''}
                <span class="role-badge t-${ch.primary}">${esc(ch.badge)}</span>
                <span>${esc(ch.ko)}</span>
              </span>
            `).join('')}
          </div>
        ` : ''}

        <div class="synthesis-panel">
          <div class="synth-box">
            <span class="synth-kicker">NATURAL TRANSLATION · 자연스러운 해석</span>
            <p class="synth-ko">${esc(sent.natural_ko)}</p>
          </div>
          <div class="synth-box is-point">
            <span class="synth-kicker">SYNTAX FOCUS POINT · 이 문장의 핵심</span>
            <p class="synth-point">${esc(sent.focus_point)}</p>
            <div style="margin-top:12px">
              <button type="button" class="btn btn-primary btn-sm" id="switchToSolveBtn">이 문장 직접 분석해 보기 ${ICO.arrowR}</button>
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="xray-stepper-bar">
        <div class="stepper-track" role="tablist" aria-label="구문 해부 5단계">
          ${stepsMeta.map((s) => `
            <button type="button" class="step-pill ${s.n < st ? 'passed' : ''}" data-step="${s.n}" ${s.n === st ? 'aria-current="step"' : ''}>
              <span class="s-dot">${s.n}</span>
              <span>${s.label}</span>
            </button>
          `).join('')}
        </div>
        <div class="stepper-nav">
          <button type="button" class="btn btn-subtle btn-sm" id="prevStepBtn" ${st === 0 ? 'disabled' : ''}>이전 단계</button>
          <button type="button" class="btn btn-primary btn-sm" id="nextStepBtn" ${st === 4 ? 'disabled' : ''}>
            ${st < 4 ? '다음 단계 (Space) ' + ICO.arrowR : '해부 완료'}
          </button>
        </div>
      </div>

      <div class="sentence-canvas-wrap step-${st}" id="sentenceCanvas">
        <svg class="arc-svg" id="syntaxArcSvg" aria-hidden="true"></svg>
        <p class="xray-sentence st-${st} ${lensClasses}" id="xraySentence">${inlineHtml}</p>
      </div>

      <div class="step-coach">
        <div class="step-coach-text">${getStepCoachCopy(sent, st)}</div>
      </div>

      ${skeletonHtml}
      ${chunkRailHtml}
      ${step4Html}
    `;
  }

  function updateChunkInspector(sent) {
    const box = document.getElementById('chunkInspector');
    if (box) {
      const ch = sent.chunks[state.activeChunkIdx] || sent.chunks[0];
      box.querySelector('.insp-title').textContent = `덩어리 0${state.activeChunkIdx + 1} · ${ch.detail}`;
      box.querySelector('.insp-desc').innerHTML = `
        <strong style="font-family:var(--f-en);margin-right:6px;color:${ROLE_META[ch.primary].color}">${esc(formatChunkDisplayEn(ch))}</strong>
        → ${esc(ch.ko)}
        ${ch.is_flesh ? ' (괄호·꺾쇠로 격리하는 살 성분)' : ' (문장 골격을 이루는 핵심 뼈대)'}
      `;
    }
    document.querySelectorAll('.chunk-card').forEach((card) => card.classList.toggle('active', +card.dataset.ci === state.activeChunkIdx));
    document.querySelectorAll('.x-chunk').forEach((span) => span.classList.toggle('is-active-chunk', state.xrayStep === 3 && +span.dataset.ci === state.activeChunkIdx));
  }

  function drawSyntaxArcs(sent) {
    const svg = document.getElementById('syntaxArcSvg');
    const wrap = document.getElementById('sentenceCanvas');
    if (!svg || !wrap) return;
    svg.innerHTML = '';
    if (state.xrayStep !== 2) return;

    const wrapRect = wrap.getBoundingClientRect();
    const els = sent.chunks.map((_, i) => wrap.querySelector(`.x-chunk[data-ci="${i}"]`));
    const getBox = (idx) => {
      const el = els[idx];
      if (!el) return null;
      const rects = el.getClientRects();
      if (!rects.length) return null;
      const r = rects[0];
      return {
        left: r.left - wrapRect.left,
        right: r.right - wrapRect.left,
        top: r.top - wrapRect.top,
        bottom: r.bottom - wrapRect.top,
        cx: (r.left + r.right) / 2 - wrapRect.left,
        lineY: Math.round(r.top - wrapRect.top),
      };
    };

    const arcs = [];
    const sIdx = sent.chunks.findIndex((c) => c.primary === 's');
    const vIdx = sent.chunks.findIndex((c, i) => i > sIdx && c.primary === 'v');
    if (sIdx >= 0 && vIdx > sIdx) {
      const hasFleshBetween = sent.chunks.slice(sIdx + 1, vIdx).some((c) => c.is_flesh);
      arcs.push({ from: sIdx, to: vIdx, color: '#1D4ED8', label: hasFleshBetween ? '수식어 건너뛰기 · S-V 직결' : 'S — V 뼈대' });
    }

    const ocIdx = sent.chunks.findIndex((c) => c.subrole === 'oc');
    const oIdx = ocIdx > 0 ? sent.chunks.findIndex((c, i) => i < ocIdx && c.primary === 'o') : -1;
    if (oIdx >= 0 && ocIdx > oIdx) {
      arcs.push({ from: oIdx, to: ocIdx, color: '#047857', label: 'O = OC 넥서스' });
    } else {
      const scIdx = sent.chunks.findIndex((c) => c.subrole === 'sc');
      if (sIdx >= 0 && scIdx > sIdx && scIdx !== vIdx) arcs.push({ from: sIdx, to: scIdx, color: '#047857', label: 'S = SC 주격보어' });
    }

    const ioIdx = sent.chunks.findIndex((c) => c.subrole === 'io');
    const doIdx = sent.chunks.findIndex((c, i) => i > ioIdx && c.subrole === 'do');
    if (ioIdx >= 0 && doIdx > ioIdx) arcs.push({ from: ioIdx, to: doIdx, color: '#047857', label: 'IO(~에게) ┆ DO(~을)' });

    const NS = 'http://www.w3.org/2000/svg';
    const drawnRanges = [];

    const drawPill = (cx, cy, label, color) => {
      const text = document.createElementNS(NS, 'text');
      text.setAttribute('x', cx);
      text.setAttribute('y', cy);
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('dominant-baseline', 'middle');
      text.setAttribute('fill', color);
      text.setAttribute('class', 'arc-label-text');
      text.textContent = label;
      svg.appendChild(text);
      const tBox = text.getBBox();
      const rect = document.createElementNS(NS, 'rect');
      rect.setAttribute('x', tBox.x - 6);
      rect.setAttribute('y', tBox.y - 2);
      rect.setAttribute('width', tBox.width + 12);
      rect.setAttribute('height', tBox.height + 4);
      rect.setAttribute('rx', '4');
      rect.setAttribute('stroke', color);
      rect.setAttribute('stroke-opacity', '0.42');
      rect.setAttribute('class', 'arc-label-bg');
      svg.insertBefore(rect, text);
    };

    arcs.forEach((a) => {
      const b1 = getBox(a.from);
      const b2 = getBox(a.to);
      if (!b1 || !b2) return;

      if (Math.abs(b1.lineY - b2.lineY) <= 18 && b2.cx - b1.cx >= 28) {
        const x1 = b1.cx;
        const x2 = b2.cx;
        let level = 0;
        for (const rng of drawnRanges) {
          if (Math.abs(rng.lineY - b1.lineY) < 18 && !(x2 < rng.x1 || x1 > rng.x2)) level = Math.max(level, rng.level + 1);
        }
        drawnRanges.push({ lineY: b1.lineY, x1, x2, level });

        const yBase = b1.top - 5;
        const archH = 26 + level * 22;
        const midX = (x1 + x2) / 2;
        const ctrlY = yBase - archH * 1.45;
        const apexY = yBase - archH * 0.72;

        const path = document.createElementNS(NS, 'path');
        path.setAttribute('d', `M ${x1} ${yBase} Q ${midX} ${ctrlY} ${x2} ${yBase}`);
        path.setAttribute('pathLength', '100');
        path.setAttribute('stroke', a.color);
        path.setAttribute('class', 'arc-path');
        svg.appendChild(path);

        [[x1, yBase], [x2, yBase]].forEach(([cx, cy]) => {
          const dot = document.createElementNS(NS, 'circle');
          dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.setAttribute('r', '3'); dot.setAttribute('fill', a.color);
          svg.appendChild(dot);
        });

        drawPill(midX, apexY - 2, a.label, a.color);
        return;
      }

      if (Math.abs(b1.lineY - b2.lineY) > 18) {
        const yTop = b1.top - 5;
        const yBot = b2.bottom + 5;
        const t1 = document.createElementNS(NS, 'line');
        t1.setAttribute('x1', b1.cx); t1.setAttribute('y1', yTop);
        t1.setAttribute('x2', b1.cx); t1.setAttribute('y2', yTop - 11);
        t1.setAttribute('stroke', a.color); t1.setAttribute('stroke-width', '1.6');
        svg.appendChild(t1);
        const d1 = document.createElementNS(NS, 'circle');
        d1.setAttribute('cx', b1.cx); d1.setAttribute('cy', yTop); d1.setAttribute('r', '2.8'); d1.setAttribute('fill', a.color);
        svg.appendChild(d1);
        drawPill(b1.cx, yTop - 19, a.label + ' ⤵', a.color);

        const t2 = document.createElementNS(NS, 'line');
        t2.setAttribute('x1', b2.cx); t2.setAttribute('y1', yBot);
        t2.setAttribute('x2', b2.cx); t2.setAttribute('y2', yBot + 11);
        t2.setAttribute('stroke', a.color); t2.setAttribute('stroke-width', '1.6');
        svg.appendChild(t2);
        const d2 = document.createElementNS(NS, 'circle');
        d2.setAttribute('cx', b2.cx); d2.setAttribute('cy', yBot); d2.setAttribute('r', '2.8'); d2.setAttribute('fill', a.color);
        svg.appendChild(d2);
        drawPill(b2.cx, yBot + 20, '⤴ ' + a.label, a.color);
      }
    });
  }

  function wireXrayInteractions(container, pool, sent) {
    container.querySelectorAll('.step-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        TTS.stop();
        state.xrayStep = +btn.dataset.step;
        if (state.xrayStep === 4) { saved.syntaxViewed[sent.id] = true; persist(); }
        renderSyntaxStage(container, pool, sent);
      });
    });

    const prevS = document.getElementById('prevStepBtn');
    const nextS = document.getElementById('nextStepBtn');
    if (prevS) prevS.addEventListener('click', () => {
      if (state.xrayStep > 0) { TTS.stop(); state.xrayStep--; renderSyntaxStage(container, pool, sent); }
    });
    if (nextS) nextS.addEventListener('click', () => {
      if (state.xrayStep < 4) {
        TTS.stop();
        state.xrayStep++;
        if (state.xrayStep === 4) { saved.syntaxViewed[sent.id] = true; persist(); }
        renderSyntaxStage(container, pool, sent);
      }
    });

    container.querySelectorAll('.x-chunk').forEach((span) => {
      span.addEventListener('click', () => {
        const ci = +span.dataset.ci;
        state.activeChunkIdx = ci;
        TTS.speak(sent.chunks[ci].en, 'chunk-' + sent.id + '-' + ci);
        document.querySelectorAll('.x-chunk.speaking').forEach((n) => n.classList.remove('speaking'));
        span.classList.add('speaking');
        setTimeout(() => span.classList.remove('speaking'), 1100);
        updateChunkInspector(sent);
      });
    });

    container.querySelectorAll('.chunk-card').forEach((card) => {
      card.addEventListener('click', () => {
        const ci = +card.dataset.ci;
        if (state.railMaskedMode && ci >= state.railRevealCount) {
          state.railRevealCount = ci + 1;
          state.activeChunkIdx = ci;
          renderSyntaxStage(container, pool, sent);
          TTS.speak(sent.chunks[ci].en, 'chunk-' + sent.id + '-' + ci);
          return;
        }
        state.activeChunkIdx = ci;
        updateChunkInspector(sent);
        TTS.speak(sent.chunks[ci].en, 'chunk-' + sent.id + '-' + ci);
      });
    });

    const maskBtn = document.getElementById('toggleMaskRailBtn');
    if (maskBtn) maskBtn.addEventListener('click', () => {
      state.railMaskedMode = !state.railMaskedMode;
      state.railRevealCount = 1;
      state.activeChunkIdx = 0;
      renderSyntaxStage(container, pool, sent);
    });

    const revNext = document.getElementById('revealNextChunkBtn');
    if (revNext) revNext.addEventListener('click', () => {
      if (state.railRevealCount < sent.chunks.length) {
        const idx = state.railRevealCount;
        state.railRevealCount++;
        state.activeChunkIdx = idx;
        renderSyntaxStage(container, pool, sent);
        TTS.speak(sent.chunks[idx].en, 'chunk-' + sent.id + '-' + idx);
      }
    });

    const playChBtn = document.getElementById('playActiveChunkBtn');
    if (playChBtn) playChBtn.addEventListener('click', (e) => {
      const ch = sent.chunks[state.activeChunkIdx] || sent.chunks[0];
      TTS.speak(ch.en, 'insp-' + sent.id + '-' + state.activeChunkIdx, e.currentTarget);
    });

    container.querySelectorAll('.lens-btn').forEach((b) => {
      b.addEventListener('click', () => { state.lens[b.dataset.lens] = !state.lens[b.dataset.lens]; renderSyntaxStage(container, pool, sent); });
    });

    const toSolve = document.getElementById('switchToSolveBtn');
    if (toSolve) toSolve.addEventListener('click', () => {
      state.syntaxMode = 'solve';
      state.solveAssignments = {};
      state.solveGraded = false;
      renderSyntax();
    });

    if (state.xrayStep === 2) {
      requestAnimationFrame(() => drawSyntaxArcs(sent));
      const wrap = document.getElementById('sentenceCanvas');
      if (wrap && typeof ResizeObserver !== 'undefined') {
        arcObserver = new ResizeObserver(() => drawSyntaxArcs(sent));
        arcObserver.observe(wrap);
      }
    }
  }

  function renderSolveBodyHtml(sent) {
    const pens = [
      { id: 's',     key: '1', label: '[S] 주어' },
      { id: 'v',     key: '2', label: '[V] 본동사' },
      { id: 'o',     key: '3', label: '[O·C] 목적·보어' },
      { id: 'mod',   key: '4', label: '(MOD) 수식어' },
      { id: 'adv',   key: '5', label: '<ADV> 부사·전환' },
      { id: 'erase', key: '0', label: '지우기' },
    ];

    const assignedCount = Object.keys(state.solveAssignments).length;
    let okCount = 0;

    const tilesHtml = sent.chunks.map((ch, idx) => {
      const picked = state.solveAssignments[idx] || '';
      let tileCls = 'solve-tile';
      if (picked) tileCls += ' asg-' + picked;

      const dispEn = picked === 'mod' ? `(${ch.en})` : (picked === 'adv' ? `<${ch.en}>` : ch.en);
      let gradeNote = '';
      let slotText = picked ? `${ROLE_META[picked].code} ${ROLE_META[picked].ko}` : '컬러 스캔 지정 (?)';

      if (state.solveGraded) {
        const isRight = ch.accept.includes(picked);
        if (isRight) {
          okCount++;
          tileCls += ' graded-ok';
          slotText = `<span class="st-mark-ok">✓ ${esc(ch.badge)}</span>`;
        } else {
          tileCls += ' graded-bad';
          const pLbl = picked ? ROLE_META[picked].code : '미지정';
          slotText = `<span class="st-mark-bad">✕ ${esc(pLbl)} → ${esc(ch.badge)}</span>`;
        }
        gradeNote = `<div class="st-grade-note"><div>${esc(ch.detail)}</div><div style="color:var(--title);font-weight:600;margin-top:2px">${esc(ch.ko)}</div></div>`;
      }

      return `
        <button type="button" class="${tileCls}" data-sci="${idx}">
          <span class="st-en">${esc(state.solveGraded ? formatChunkDisplayEn(ch) : dispEn)}</span>
          <span class="st-slot">
            <span>${slotText}</span>
            ${ch.is_compound && !state.solveGraded ? '<span class="st-compound-hint">복합</span>' : ''}
          </span>
          ${gradeNote}
        </button>
      `;
    }).join('');

    let resultBanner = '';
    if (state.solveGraded) {
      const perfect = okCount === sent.chunks.length;
      resultBanner = `
        <div class="solve-result-banner ${perfect ? 'is-perfect' : 'is-partial'}">
          <div style="font-weight:700;margin-bottom:6px">
            ${perfect ? `완벽합니다! ${okCount} / ${sent.chunks.length} 책·PPT 컬러 스캔과 100% 일치합니다.` : `채점 결과: ${okCount} / ${sent.chunks.length} — 빨간 테두리 덩어리의 정답 스캔을 확인해 보세요.`}
          </div>
          <div style="margin-bottom:4px"><strong>자연스러운 해석:</strong> ${esc(sent.natural_ko)}</div>
          <div><strong>핵심 포인트:</strong> ${esc(sent.focus_point)}</div>
        </div>
      `;
    }

    return `
      <div class="solve-palette-bar">
        <div class="pen-group" role="group" aria-label="4색 컬러 스캔 펜 선택">
          ${pens.map((p) => `
            <button type="button" class="pen-btn" data-pen="${p.id}" aria-pressed="${state.solvePen === p.id}">
              <span class="kbd">${p.key}</span>${esc(p.label)}
            </button>
          `).join('')}
        </div>
        <button type="button" class="btn btn-subtle btn-sm" id="solveHintFleshBtn">힌트: 살(MOD·ADV)만 표시</button>
      </div>

      <div class="solve-board">
        <p class="solve-instruction">
          책·PPT와 동일한 5가지 컬러 스캔 펜을 선택한 뒤(단축키 1~5), 각 영어 덩어리를 클릭해 직접 해부하세요. (현재 ${assignedCount} / ${sent.chunks.length} 지정됨)
        </p>

        <div class="solve-tiles">${tilesHtml}</div>

        <div class="solve-actions">
          <div class="chip-row">
            <button type="button" class="btn btn-primary" id="gradeSolveBtn">${ICO.check} 채점하기</button>
            <button type="button" class="btn" id="revealSolveBtn">정답 보기</button>
            <button type="button" class="btn btn-subtle" id="resetSolveBtn">${ICO.reset} 초기화</button>
          </div>
          <button type="button" class="btn btn-subtle btn-sm" id="backToXrayBtn">단계별 해부로 돌아가기</button>
        </div>

        ${resultBanner}
      </div>
    `;
  }

  function wireSolveInteractions(container, pool, sent) {
    container.querySelectorAll('.pen-btn').forEach((btn) => {
      btn.addEventListener('click', () => { state.solvePen = btn.dataset.pen; renderSyntaxStage(container, pool, sent); });
    });

    container.querySelectorAll('.solve-tile').forEach((tile) => {
      tile.addEventListener('click', () => {
        const idx = +tile.dataset.sci;
        if (state.solveGraded) state.solveGraded = false;
        if (state.solvePen === 'erase') delete state.solveAssignments[idx];
        else state.solveAssignments[idx] = state.solvePen;
        renderSyntaxStage(container, pool, sent);
      });
    });

    document.getElementById('solveHintFleshBtn').addEventListener('click', () => {
      state.solveGraded = false;
      sent.chunks.forEach((ch, idx) => { if (ch.is_flesh) state.solveAssignments[idx] = ch.primary; });
      renderSyntaxStage(container, pool, sent);
    });

    document.getElementById('gradeSolveBtn').addEventListener('click', () => {
      state.solveGraded = true;
      let ok = 0;
      sent.chunks.forEach((ch, idx) => { if (ch.accept.includes(state.solveAssignments[idx] || '')) ok++; });
      saved.syntaxSolved[sent.id] = { ok, total: sent.chunks.length };
      persist();
      renderSyntaxStage(container, pool, sent);
    });

    document.getElementById('revealSolveBtn').addEventListener('click', () => {
      sent.chunks.forEach((ch, idx) => { state.solveAssignments[idx] = ch.primary; });
      state.solveGraded = true;
      renderSyntaxStage(container, pool, sent);
    });

    document.getElementById('resetSolveBtn').addEventListener('click', () => {
      state.solveAssignments = {};
      state.solveGraded = false;
      renderSyntaxStage(container, pool, sent);
    });

    document.getElementById('backToXrayBtn').addEventListener('click', () => { state.syntaxMode = 'xray'; renderSyntax(); });
  }

  function renderSyntaxList(container, pool) {
    container.innerHTML = `
      <div class="chip-row" style="margin:14px 0">
        <button type="button" class="filter-chip" id="listToggleRoles" aria-pressed="${state.listShowRoles}">4색 컬러 스캔 표시</button>
        <button type="button" class="filter-chip" id="listToggleKo" aria-pressed="${state.listShowKo}">자연스러운 해석 표시</button>
      </div>
      <div class="syntax-list-wrap">
        ${pool.map((s, idx) => `
          <article class="list-card">
            <div class="list-card-top">
              <div class="stage-meta-left">
                <span class="sent-index">${String(idx + 1).padStart(2, '0')}</span>
                <span class="src-badge ${s.source_type === 'ANCHOR' ? 'is-anchor' : s.source_type === 'CHECK' ? 'is-check' : ''}">${esc(s.source_label)}</span>
                <span class="stage-theme-name">${esc(s.theme_code)}</span>
                ${saved.syntaxSolved[s.id] ? `<span class="badge-pill" style="background:var(--ok-bg);color:var(--ok);border-color:var(--ok-line)">풀이 ${saved.syntaxSolved[s.id].ok}/${saved.syntaxSolved[s.id].total}</span>` : ''}
              </div>
              <div class="chip-row">
                <button type="button" class="btn btn-subtle btn-sm list-play" data-li="${idx}">${ICO.play} 듣기</button>
                <button type="button" class="btn btn-sm list-open" data-li="${idx}">단계별 해부 ${ICO.arrowR}</button>
              </div>
            </div>
            <p class="list-card-en">${state.listShowRoles ? renderBookColoredSentenceHtml(s.chunks, true) : esc(s.raw_en)}</p>
            ${state.listShowKo ? `<p class="list-card-ko">${esc(s.natural_ko)}</p>` : ''}
          </article>
        `).join('')}
      </div>
    `;

    document.getElementById('listToggleRoles').addEventListener('click', () => { state.listShowRoles = !state.listShowRoles; renderSyntaxList(container, pool); });
    document.getElementById('listToggleKo').addEventListener('click', () => { state.listShowKo = !state.listShowKo; renderSyntaxList(container, pool); });
    container.querySelectorAll('.list-play').forEach((b) => {
      b.addEventListener('click', () => { const s = pool[+b.dataset.li]; TTS.speak(s.raw_en, 'list-' + s.id, b); });
    });
    container.querySelectorAll('.list-open').forEach((b) => {
      b.addEventListener('click', () => {
        TTS.stop();
        state.syntaxIdx = +b.dataset.li;
        state.syntaxLayout = 'single';
        state.syntaxMode = 'xray';
        resetSentenceViewState();
        renderSyntax();
      });
    });
  }

  // =========================================================================
  // 9. VIEW 3: VOCAB & SYNTAX CHUNKS STUDIO
  // =========================================================================
  function getFilteredWords() {
    if (!DATA) return [];
    const all = DATA.vocab.all_words;
    if (state.vocabTier === 'essential') return all.filter((w) => w.tier === 'essential');
    if (state.vocabTier === 'academic') return all.filter((w) => w.tier === 'academic');
    if (state.vocabTier === 'unknown') return all.filter((w) => !saved.knownWords[w.word]);
    return all;
  }

  function renderVocab() {
    if (!DATA) return;
    const el = document.getElementById('view-vocab');
    const knownCount = DATA.vocab.all_words.filter((w) => saved.knownWords[w.word]).length;

    const tabs = [
      { id: 'list', label: `단어장 (${DATA.vocab.all_words.length})` },
      { id: 'flash', label: '플래시카드' },
      { id: 'quiz', label: '뜻·철자 테스트' },
      { id: 'chunks', label: `핵심 구문 청크 (${DATA.vocab.syntax_chunks.length})` },
      { id: 'context', label: `문맥 빈칸 퀴즈 (${DATA.vocab.context_quiz.length})` },
    ];

    el.innerHTML = `
      <div class="view-header">
        <div>
          <div class="view-eyebrow">${esc(DATA.chapter_code)} · VOCAB BOOK · MODULE 03</div>
          <h1 class="view-title">어휘 · 핵심 구문 청크 연습실</h1>
        </div>
        <div class="badge-pill">암기 완료 ${knownCount} / ${DATA.vocab.all_words.length}</div>
      </div>

      <div class="subtabs-line" role="tablist">
        ${tabs.map((t) => `
          <button type="button" class="subtab-btn" role="tab" data-vtab="${t.id}" aria-selected="${state.vocabTab === t.id}">${t.label}</button>
        `).join('')}
      </div>

      <div id="vocabBody"></div>
    `;

    el.querySelectorAll('.subtab-btn').forEach((b) => {
      b.addEventListener('click', () => {
        TTS.stop();
        state.vocabTab = b.dataset.vtab;
        if (state.vocabTab === 'quiz' && !state.quizDeck.length) initVocabQuiz();
        renderVocab();
      });
    });

    const body = document.getElementById('vocabBody');
    if (state.vocabTab === 'list') renderVocabList(body);
    else if (state.vocabTab === 'flash') renderVocabFlash(body);
    else if (state.vocabTab === 'quiz') renderVocabQuiz(body);
    else if (state.vocabTab === 'chunks') renderSyntaxChunks(body);
    else if (state.vocabTab === 'context') renderContextQuiz(body);
  }

  function renderVocabList(container) {
    const words = getFilteredWords();
    container.innerHTML = `
      <div class="syntax-subbar">
        <div class="chip-row">
          ${[
            ['all', '전체', DATA.vocab.all_words.length],
            ['essential', '필수 어휘', DATA.vocab.essential_words.length],
            ['academic', '학술 심화', DATA.vocab.academic_words.length],
            ['unknown', '미암기만', DATA.vocab.all_words.filter((w) => !saved.knownWords[w.word]).length],
          ].map(([id, lbl, cnt]) => `
            <button type="button" class="filter-chip" data-vtier="${id}" aria-pressed="${state.vocabTier === id}">
              ${lbl}<span class="cnt">${cnt}</span>
            </button>
          `).join('')}
        </div>
        <div class="chip-row">
          <button type="button" class="btn btn-subtle btn-sm ${state.vocabHideKo ? 'btn-icon-active' : ''}" id="hideKoBtn">${ICO.eye} 뜻 가리기</button>
          <button type="button" class="btn btn-subtle btn-sm ${state.vocabHideEn ? 'btn-icon-active' : ''}" id="hideEnBtn">${ICO.eye} 영어 가리기</button>
        </div>
      </div>

      <div class="vocab-grid">
        ${words.map((w) => {
          const isKnown = !!saved.knownWords[w.word];
          return `
            <article class="word-card ${isKnown ? 'is-known' : ''}">
              <div class="word-head">
                <div class="word-term">
                  <span class="word-en ${state.vocabHideEn ? 'masked-text' : ''}">${esc(w.word)}</span>
                  <span class="word-pos">${esc(w.pos)}</span>
                  <span class="word-tier">${w.tier === 'academic' ? '학술' : '필수'} · ${esc(w.source)}</span>
                </div>
                <div class="chip-row" style="gap:4px">
                  <button type="button" class="btn btn-subtle btn-sm v-play" data-w="${esc(w.word)}" title="발음 듣기">${ICO.play}</button>
                  <button type="button" class="btn btn-sm v-know ${isKnown ? 'btn-primary' : ''}" data-w="${esc(w.word)}">${isKnown ? '암기됨' : '외움'}</button>
                </div>
              </div>
              <div class="word-meaning ${state.vocabHideKo ? 'masked-text' : ''}">${esc(w.meaning)}</div>
              ${w.nuance ? `<div class="word-nuance">${esc(w.nuance)}</div>` : ''}
              <div class="word-ctx">
                <div class="word-ctx-en">${esc(w.context_en)}</div>
                <div>${esc(w.context_ko)}</div>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;

    container.querySelectorAll('[data-vtier]').forEach((b) => { b.addEventListener('click', () => { state.vocabTier = b.dataset.vtier; renderVocabList(container); }); });
    document.getElementById('hideKoBtn').addEventListener('click', () => { state.vocabHideKo = !state.vocabHideKo; renderVocabList(container); });
    document.getElementById('hideEnBtn').addEventListener('click', () => { state.vocabHideEn = !state.vocabHideEn; renderVocabList(container); });
    container.querySelectorAll('.masked-text').forEach((m) => m.addEventListener('click', () => m.classList.toggle('revealed')));
    container.querySelectorAll('.v-play').forEach((b) => { b.addEventListener('click', () => TTS.speak(b.dataset.w, 'word-' + b.dataset.w)); });
    container.querySelectorAll('.v-know').forEach((b) => {
      b.addEventListener('click', () => { saved.knownWords[b.dataset.w] = !saved.knownWords[b.dataset.w]; persist(); renderVocab(); });
    });
  }

  function renderVocabFlash(container) {
    const deck = getFilteredWords();
    if (!deck.length) { container.innerHTML = `<div class="editorial-card" style="text-align:center;padding:44px">모든 단어를 암기했습니다!</div>`; return; }
    if (state.flashIdx >= deck.length) state.flashIdx = 0;
    const w = deck[state.flashIdx];

    container.innerHTML = `
      <div class="flash-stage">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
          <span class="sent-index">${state.flashIdx + 1} / ${deck.length} · ${w.tier === 'academic' ? '학술 심화' : '필수 어휘'}</span>
          <button type="button" class="btn btn-subtle btn-sm" id="flashSpeakBtn">${ICO.play} 발음 듣기</button>
        </div>

        <div class="flash-card" id="flashCard" role="button" tabindex="0">
          <div class="word-pos">${esc(w.pos)}</div>
          <div class="flash-word">${esc(w.word)}</div>
          ${state.flashFlipped ? `
            <div class="flash-meaning">${esc(w.meaning)}</div>
            ${w.nuance ? `<div class="word-nuance">${esc(w.nuance)}</div>` : ''}
            <div class="flash-ctx">${esc(w.context_en)}<br><span style="font-family:var(--f-ko);font-size:13.5px;color:var(--ink-3)">${esc(w.context_ko)}</span></div>
          ` : `<div style="font-size:13px;color:var(--ink-3);margin-top:8px">카드를 클릭하면 뜻과 예문이 열립니다</div>`}
        </div>

        <div class="flash-controls">
          <button type="button" class="btn" id="flashPrevBtn">${ICO.arrowL} 이전</button>
          <button type="button" class="btn btn-subtle" id="flashRetryBtn">다시 보기</button>
          <button type="button" class="btn btn-primary" id="flashKnownBtn">${ICO.check} 외웠어요</button>
          <button type="button" class="btn" id="flashNextBtn">다음 ${ICO.arrowR}</button>
        </div>
      </div>
    `;

    document.getElementById('flashCard').addEventListener('click', () => { state.flashFlipped = !state.flashFlipped; renderVocabFlash(container); });
    document.getElementById('flashSpeakBtn').addEventListener('click', () => TTS.speak(w.word + '. ' + w.context_en, 'fl-' + w.word));
    document.getElementById('flashPrevBtn').addEventListener('click', () => { state.flashIdx = (state.flashIdx - 1 + deck.length) % deck.length; state.flashFlipped = false; renderVocabFlash(container); });
    document.getElementById('flashNextBtn').addEventListener('click', () => { state.flashIdx = (state.flashIdx + 1) % deck.length; state.flashFlipped = false; renderVocabFlash(container); });
    document.getElementById('flashRetryBtn').addEventListener('click', () => { saved.knownWords[w.word] = false; persist(); state.flashIdx = (state.flashIdx + 1) % deck.length; state.flashFlipped = false; renderVocabFlash(container); });
    document.getElementById('flashKnownBtn').addEventListener('click', () => { saved.knownWords[w.word] = true; persist(); state.flashIdx = (state.flashIdx + 1) % deck.length; state.flashFlipped = false; renderVocab(); });
  }

  function initVocabQuiz() {
    const arr = [...DATA.vocab.all_words];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    state.quizDeck = arr.slice(0, 15);
    state.quizIdx = 0;
    state.quizAnswered = null;
    state.quizScore = { ok: 0, total: 0 };
  }

  function renderVocabQuiz(container) {
    if (!state.quizDeck.length) initVocabQuiz();
    const done = state.quizIdx >= state.quizDeck.length;

    if (done) {
      container.innerHTML = `
        <div class="quiz-box" style="text-align:center">
          <div class="view-eyebrow">QUIZ COMPLETED</div>
          <h2 class="concept-h2" style="margin-top:6px">테스트 완료 · ${state.quizScore.ok} / ${state.quizScore.total} 정답</h2>
          <p style="color:var(--ink-2);margin-bottom:20px">새로운 문제 세트로 다시 도전하거나 모드(뜻 고르기 ↔ 철자 쓰기)를 바꿔 연습해 보세요.</p>
          <button type="button" class="btn btn-primary" id="restartQuizBtn">${ICO.reset} 새 테스트 시작</button>
        </div>
      `;
      document.getElementById('restartQuizBtn').addEventListener('click', () => { initVocabQuiz(); renderVocabQuiz(container); });
      return;
    }

    const cur = state.quizDeck[state.quizIdx];
    const distractors = DATA.vocab.all_words.filter((w) => w.word !== cur.word).sort(() => Math.random() - 0.5).slice(0, 3);
    const options = state.quizAnswered ? state.quizAnswered.options : [cur, ...distractors].sort(() => Math.random() - 0.5);

    container.innerHTML = `
      <div class="quiz-box">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;margin-bottom:18px">
          <div class="seg-control">
            <button type="button" class="seg-btn" data-qmode="choice" aria-pressed="${state.quizMode === 'choice'}">뜻 고르기 (4지선다)</button>
            <button type="button" class="seg-btn" data-qmode="spell" aria-pressed="${state.quizMode === 'spell'}">철자 쓰기</button>
          </div>
          <span class="sent-index">${state.quizIdx + 1} / ${state.quizDeck.length} · 정답 ${state.quizScore.ok}</span>
        </div>

        ${state.quizMode === 'choice' ? `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <div>
              <div class="word-pos">${esc(cur.pos)}</div>
              <div style="font-family:var(--f-en);font-size:30px;font-weight:700;color:var(--title)">${esc(cur.word)}</div>
            </div>
            <button type="button" class="btn btn-subtle btn-sm" id="qSpeakBtn">${ICO.play} 듣기</button>
          </div>
          <div style="font-family:var(--f-en);font-size:15px;color:var(--ink-2);margin-top:6px">“${esc(cur.context_en)}”</div>

          <div class="quiz-choices">
            ${options.map((o, i) => {
              let cls = 'quiz-opt';
              if (state.quizAnswered) {
                if (o.word === cur.word) cls += ' is-right';
                else if (state.quizAnswered.picked === o.word) cls += ' is-wrong';
              }
              return `<button type="button" class="${cls}" data-opt="${esc(o.word)}" ${state.quizAnswered ? 'disabled' : ''}>${i + 1}. ${esc(o.meaning)}</button>`;
            }).join('')}
          </div>
        ` : `
          <div style="margin-bottom:14px">
            <div class="word-pos">${esc(cur.pos)} · 첫 글자 힌트: <strong style="color:var(--title)">${esc(cur.word[0])}___ (${cur.word.length}글자)</strong></div>
            <div style="font-size:22px;font-weight:700;margin:6px 0;color:var(--title)">${esc(cur.meaning)}</div>
            <div style="font-size:14px;color:var(--ink-2)">문맥: ${esc(cur.context_ko)}</div>
          </div>
          <div style="display:flex;gap:8px">
            <input type="text" class="text-input" id="spellInput" placeholder="영어 철자를 입력하세요" autocomplete="off" spellcheck="false" ${state.quizAnswered ? 'disabled' : ''} value="${state.quizAnswered ? esc(state.quizAnswered.typed || '') : ''}">
            <button type="button" class="btn btn-primary" id="spellSubmitBtn" ${state.quizAnswered ? 'disabled' : ''}>확인</button>
          </div>
          ${state.quizAnswered ? `
            <div class="solve-result-banner ${state.quizAnswered.ok ? 'is-perfect' : 'is-partial'}" style="margin-top:12px">
              ${state.quizAnswered.ok ? `정답입니다! <strong>${esc(cur.word)}</strong>` : `오답 — 정답은 <strong>${esc(cur.word)}</strong> 입니다.`}
              <div style="font-family:var(--f-en);margin-top:4px">${esc(cur.context_en)}</div>
            </div>
          ` : ''}
        `}

        ${state.quizAnswered ? `<div style="margin-top:18px;display:flex;justify-content:flex-end"><button type="button" class="btn btn-primary" id="nextQuizBtn">다음 문제 ${ICO.arrowR}</button></div>` : ''}
      </div>
    `;

    container.querySelectorAll('[data-qmode]').forEach((b) => { b.addEventListener('click', () => { state.quizMode = b.dataset.qmode; initVocabQuiz(); renderVocabQuiz(container); }); });
    const spBtn = document.getElementById('qSpeakBtn');
    if (spBtn) spBtn.addEventListener('click', () => TTS.speak(cur.word, 'qz-' + cur.word));
    container.querySelectorAll('.quiz-opt').forEach((b) => {
      b.addEventListener('click', () => {
        const ok = b.dataset.opt === cur.word;
        state.quizScore.total++;
        if (ok) state.quizScore.ok++;
        state.quizAnswered = { ok, picked: b.dataset.opt, options };
        renderVocabQuiz(container);
      });
    });
    const spSub = document.getElementById('spellSubmitBtn');
    const spIn = document.getElementById('spellInput');
    if (spSub && spIn) {
      const checkSpell = () => {
        const typed = spIn.value.trim();
        if (!typed) return;
        const ok = typed.toLowerCase() === cur.word.toLowerCase();
        state.quizScore.total++;
        if (ok) state.quizScore.ok++;
        state.quizAnswered = { ok, typed, options };
        renderVocabQuiz(container);
      };
      spSub.addEventListener('click', checkSpell);
      spIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') checkSpell(); });
      spIn.focus();
    }
    const nxt = document.getElementById('nextQuizBtn');
    if (nxt) nxt.addEventListener('click', () => { state.quizIdx++; state.quizAnswered = null; renderVocabQuiz(container); });
  }

  function renderSyntaxChunks(container) {
    container.innerHTML = `
      <div class="syntax-subbar">
        <span style="font-size:13.5px;color:var(--ink-2)">${esc(DATA.chapter_code)} 실전 문항에서 반드시 알아야 할 ${DATA.vocab.syntax_chunks.length}개 핵심 구문 표현입니다.</span>
        <button type="button" class="btn btn-subtle btn-sm ${state.chunkHideKo ? 'btn-icon-active' : ''}" id="toggleChunkKoBtn">${ICO.eye} 뜻·포인트 가리기</button>
      </div>
      <div class="vocab-grid">
        ${DATA.vocab.syntax_chunks.map((sc, i) => `
          <article class="word-card">
            <div class="word-head">
              <span style="font-family:var(--f-en-sans);font-size:16.5px;font-weight:700;color:var(--brand)">${esc(sc.expr)}</span>
              <div class="chip-row" style="gap:4px">
                <span class="word-tier">${esc(sc.source)}</span>
                <button type="button" class="btn btn-subtle btn-sm sc-play" data-i="${i}">${ICO.play}</button>
              </div>
            </div>
            <div class="word-meaning ${state.chunkHideKo ? 'masked-text' : ''}">${esc(sc.meaning)}</div>
            <div class="word-ctx ${state.chunkHideKo ? 'masked-text' : ''}">${esc(sc.grammar_point)}</div>
          </article>
        `).join('')}
      </div>
    `;
    document.getElementById('toggleChunkKoBtn').addEventListener('click', () => { state.chunkHideKo = !state.chunkHideKo; renderSyntaxChunks(container); });
    container.querySelectorAll('.masked-text').forEach((m) => m.addEventListener('click', () => m.classList.toggle('revealed')));
    container.querySelectorAll('.sc-play').forEach((b) => {
      b.addEventListener('click', () => {
        const expr = DATA.vocab.syntax_chunks[+b.dataset.i].expr.replace(/\([^)]*\)/g, '');
        TTS.speak(expr, 'sc-' + b.dataset.i);
      });
    });
  }

  function renderContextQuiz(container) {
    const items = DATA.vocab.context_quiz;
    const okTotal = Object.values(saved.contextQuizOk).filter(Boolean).length;

    container.innerHTML = `
      <div class="syntax-subbar">
        <span style="font-size:13.5px;color:var(--ink-2)">교재 예문 빈칸에 알맞은 영어 단어를 직접 입력해 보세요. (완료 ${okTotal} / ${items.length})</span>
        <div class="chip-row">
          <button type="button" class="btn btn-primary btn-sm" id="gradeAllCtxBtn">${ICO.check} 전체 채점</button>
          <button type="button" class="btn btn-subtle btn-sm" id="resetCtxBtn">${ICO.reset} 초기화</button>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:12px">
        ${items.map((q, i) => {
          const val = state.contextInputs[i] || '';
          const gr = state.contextGraded[i];
          return `
            <article class="editorial-card" style="padding:18px 22px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px">
                <span class="sent-index">Q${String(i + 1).padStart(2, '0')} · ${esc(q.source)}</span>
                <span class="badge-muted">힌트: ${esc(q.hint_ko)} (${q.answer[0]}___)</span>
              </div>
              <p style="font-family:var(--f-en);font-size:18px;line-height:1.7;margin:0 0 12px;color:var(--title)">${esc(q.sentence_en)}</p>
              <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
                <input type="text" class="text-input ctx-in" data-qi="${i}" style="max-width:260px" placeholder="정답 입력" value="${esc(val)}" autocomplete="off" spellcheck="false">
                <button type="button" class="btn btn-sm ctx-check" data-qi="${i}">확인</button>
                <button type="button" class="btn btn-subtle btn-sm ctx-play" data-qi="${i}">${ICO.play} 완성 문장 듣기</button>
                ${gr ? `<span style="font-size:13.5px;font-weight:700;color:${gr.ok ? 'var(--ok)' : 'var(--bad)'}">${gr.ok ? '✓ 정답!' : `✕ 정답: ${esc(q.answer)}`}</span>` : ''}
              </div>
            </article>
          `;
        }).join('')}
      </div>
    `;

    const checkOne = (i) => {
      const inp = container.querySelector(`.ctx-in[data-qi="${i}"]`);
      const typed = (inp ? inp.value : state.contextInputs[i] || '').trim();
      state.contextInputs[i] = typed;
      const ok = typed.toLowerCase() === items[i].answer.toLowerCase();
      state.contextGraded[i] = { ok };
      if (ok) { saved.contextQuizOk[i] = true; persist(); }
    };

    container.querySelectorAll('.ctx-in').forEach((inp) => {
      inp.addEventListener('input', () => { state.contextInputs[+inp.dataset.qi] = inp.value; });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { checkOne(+inp.dataset.qi); renderContextQuiz(container); } });
    });
    container.querySelectorAll('.ctx-check').forEach((b) => { b.addEventListener('click', () => { checkOne(+b.dataset.qi); renderContextQuiz(container); }); });
    container.querySelectorAll('.ctx-play').forEach((b) => {
      b.addEventListener('click', () => { const q = items[+b.dataset.qi]; TTS.speak(q.sentence_en.replace(/________/g, q.answer), 'ctx-' + b.dataset.qi, b); });
    });
    document.getElementById('gradeAllCtxBtn').addEventListener('click', () => { items.forEach((_, i) => checkOne(i)); renderContextQuiz(container); });
    document.getElementById('resetCtxBtn').addEventListener('click', () => { state.contextInputs = {}; state.contextGraded = {}; renderContextQuiz(container); });
  }

  // =========================================================================
  // 10. VIEW 4: PRACTICE & 5-STEP COMMENTARY (CORE + MAINTENANCE + UNIT CHECK)
  // =========================================================================
  function getAllPracticeProblems() {
    return [...DATA.core_problems, ...(DATA.maintenance || []), ...DATA.unit_check];
  }

  function getPracticePool() {
    if (!DATA) return [];
    let base = [];
    if (state.pracGroup === 'core') base = DATA.core_problems;
    else if (state.pracGroup === 'maint') base = DATA.maintenance || [];
    else if (state.pracGroup === 'unit') base = DATA.unit_check;
    else {
      base = getAllPracticeProblems().filter((p) => {
        const rec = saved.practiceDone[p.id];
        return rec && !rec.correct;
      });
    }
    if (state.pracTheme !== 'all') base = base.filter((p) => p.theme_code === state.pracTheme);
    return base;
  }

  function stopPracticeTimer() {
    if (state.pracTimerId) { clearInterval(state.pracTimerId); state.pracTimerId = null; }
    state.pracTimerRunning = false;
  }

  function fmtTimer(sec) {
    const neg = sec < 0;
    const a = Math.abs(sec);
    return (neg ? '-' : '') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
  }

  function loadPracticeProblem(p) {
    stopPracticeTimer();
    state.pracChoicePicked = saved.practiceDone[p.id] ? saved.practiceDone[p.id].picked : null;
    state.pracShowComm = !!saved.practiceDone[p.id];
    state.pracCommTab = 'scan';
    state.pracTimerSec = p.target_seconds || 90;
  }

  function renderPractice() {
    if (!DATA) return;
    const el = document.getElementById('view-practice');
    const maintList = DATA.maintenance || [];
    if (state.pracGroup === 'maint' && !maintList.length) state.pracGroup = 'core';
    const wrongCnt = getAllPracticeProblems().filter((p) => saved.practiceDone[p.id] && !saved.practiceDone[p.id].correct).length;
    const pool = getPracticePool();
    if (state.pracIdx >= pool.length) state.pracIdx = Math.max(0, pool.length - 1);
    const p = pool[state.pracIdx];

    el.innerHTML = `
      <div class="view-header">
        <div>
          <div class="view-eyebrow">${esc(DATA.chapter_code)} · BOOK 2·3 · EXAM PRACTICE & 5-STEP COMMENTARY</div>
          <h1 class="view-title">실전 문제 · 5단계 정밀해설</h1>
        </div>
        <div class="seg-control">
          <button type="button" class="seg-btn" data-pg="core" aria-pressed="${state.pracGroup === 'core'}">본편 실전 (${DATA.core_problems.length})</button>
          ${maintList.length ? `<button type="button" class="seg-btn" data-pg="maint" aria-pressed="${state.pracGroup === 'maint'}">누적 유지 (${maintList.length})</button>` : ''}
          <button type="button" class="seg-btn" data-pg="unit" aria-pressed="${state.pracGroup === 'unit'}">미니테스트 (${DATA.unit_check.length})</button>
          <button type="button" class="seg-btn" data-pg="wrong" aria-pressed="${state.pracGroup === 'wrong'}">오답 복습 (${wrongCnt})</button>
        </div>
      </div>

      <div class="syntax-subbar">
        <div class="chip-row">
          ${[['all', '전체 테마'], ...DATA.themes.map((t) => [t.code, t.code])].map(([id, lbl]) => `
            <button type="button" class="filter-chip" data-pt="${id}" aria-pressed="${state.pracTheme === id}">${lbl}</button>
          `).join('')}
        </div>
      </div>

      <div id="practiceBody"></div>
    `;

    el.querySelectorAll('[data-pg]').forEach((b) => {
      b.addEventListener('click', () => {
        TTS.stop();
        state.pracGroup = b.dataset.pg;
        state.pracIdx = 0;
        const np = getPracticePool()[0];
        if (np) loadPracticeProblem(np);
        renderPractice();
      });
    });

    el.querySelectorAll('[data-pt]').forEach((b) => {
      b.addEventListener('click', () => {
        TTS.stop();
        state.pracTheme = b.dataset.pt;
        state.pracIdx = 0;
        const np = getPracticePool()[0];
        if (np) loadPracticeProblem(np);
        renderPractice();
      });
    });

    const body = document.getElementById('practiceBody');
    if (!p) {
      body.innerHTML = `<div class="editorial-card" style="text-align:center;padding:48px 20px;color:var(--ink-2)">해당 조건에 맞는 문항이 없습니다.</div>`;
      return;
    }

    if (state.pracTimerSec === 0 && !state.pracTimerRunning && !saved.practiceDone[p.id]) {
      state.pracTimerSec = p.target_seconds || 90;
    }

    const rec = saved.practiceDone[p.id];
    const hasChoices = Array.isArray(p.choices) && p.choices.length > 0;
    const circ = ['1', '2', '3', '4', '5'];

    body.innerHTML = `
      <div class="practice-sheet">
        <div class="prob-head">
          <div class="prob-meta">
            <span class="prob-num">${esc(p.id)}</span>
            <span class="badge-pill">${esc(p.problem_type)}</span>
            <span class="badge-muted">${esc(p.tag)}</span>
          </div>
          <div class="chip-row">
            <div class="timer-box ${state.pracTimerSec < 0 ? 'is-over' : ''}" id="pracTimerBox">
              ${ICO.clock} <span id="pracTimerText">${fmtTimer(state.pracTimerSec)}</span>
              <button type="button" class="btn btn-subtle btn-sm" style="padding:2px 7px;font-size:11px" id="timerToggleBtn">${state.pracTimerRunning ? '일시정지' : '타이머 시작'}</button>
            </div>
            <button type="button" class="btn btn-subtle btn-sm" id="pracSpeakBtn">${ICO.play} 지문 듣기</button>
          </div>
        </div>

        <div class="prob-body">
          <p class="prob-question">${esc(p.question_ko)}</p>
          <div class="prob-passage">${esc(p.passage_en)}</div>

          ${hasChoices ? `
            <div class="choice-list">
              ${p.choices.map((ch, idx) => {
                let cls = 'choice-btn';
                if (rec) {
                  if (ch === p.answer) cls += ' is-correct';
                  else if (rec.picked === idx) cls += ' is-wrong';
                } else if (state.pracChoicePicked === idx) {
                  cls += ' selected';
                }
                return `
                  <button type="button" class="${cls}" data-ci="${idx}" ${rec ? 'disabled' : ''}>
                    <span class="choice-circ">${circ[idx] || idx + 1}</span>
                    <span>${esc(ch)}</span>
                  </button>
                `;
              }).join('')}
            </div>
            <div class="chip-row">
              ${!rec ? `<button type="button" class="btn btn-primary" id="submitChoiceBtn" ${state.pracChoicePicked === null ? 'disabled' : ''}>${ICO.check} 정답 확인</button>` : `
                <span style="font-weight:700;color:${rec.correct ? 'var(--ok)' : 'var(--bad)'}">${rec.correct ? '✓ 정답입니다!' : '✕ 오답입니다. 아래 5단계 정밀해설을 확인하세요.'}</span>
                <button type="button" class="btn btn-subtle btn-sm" id="retryProbBtn">${ICO.reset} 다시 풀기</button>
              `}
              <button type="button" class="btn btn-subtle" id="toggleCommBtn">${state.pracShowComm ? '5단계 해설 접기' : '5단계 해설 펼쳐보기'}</button>
            </div>
          ` : `
            <textarea class="open-answer-area" id="openAnsArea" placeholder="여기에 직접 주어·본동사와 직독직해를 적어 본 뒤 정밀해설과 비교해 보세요 (선택 사항)"></textarea>
            <div class="chip-row">
              <button type="button" class="btn btn-primary" id="toggleCommBtn">${state.pracShowComm ? '해설 접기' : '모범 답안 · 5단계 해설 보기'}</button>
              <button type="button" class="btn ${rec && rec.correct ? 'btn-primary' : ''}" id="markOpenOkBtn">${ICO.check} 완벽 이해</button>
              <button type="button" class="btn btn-subtle" id="markOpenRetryBtn">복습 필요</button>
            </div>
          `}
        </div>

        ${state.pracShowComm ? renderCommentaryHtml(p) : ''}

        <div class="stage-footer">
          <button type="button" class="btn btn-sm" id="prevProbBtn" ${state.pracIdx === 0 ? 'disabled' : ''}>${ICO.arrowL} 이전 문항</button>
          <select class="sent-jump-select" id="probJumpSel" aria-label="문항 이동">
            ${pool.map((item, i) => `
              <option value="${i}" ${i === state.pracIdx ? 'selected' : ''}>
                ${String(i + 1).padStart(2, '0')}. [${item.problem_type}] ${esc(item.tag.slice(0, 38))}
              </option>
            `).join('')}
          </select>
          <button type="button" class="btn btn-sm" id="nextProbBtn" ${state.pracIdx === pool.length - 1 ? 'disabled' : ''}>다음 문항 ${ICO.arrowR}</button>
        </div>
      </div>
    `;

    document.getElementById('pracSpeakBtn').addEventListener('click', (e) => TTS.speak(p.passage_en, 'prac-' + p.id, e.currentTarget));

    document.getElementById('timerToggleBtn').addEventListener('click', () => {
      if (state.pracTimerRunning) { stopPracticeTimer(); renderPractice(); }
      else {
        state.pracTimerRunning = true;
        state.pracTimerId = setInterval(() => {
          state.pracTimerSec--;
          const tEl = document.getElementById('pracTimerText');
          const bEl = document.getElementById('pracTimerBox');
          if (tEl) tEl.textContent = fmtTimer(state.pracTimerSec);
          if (bEl && state.pracTimerSec < 0) bEl.classList.add('is-over');
        }, 1000);
        renderPractice();
      }
    });

    body.querySelectorAll('.choice-btn').forEach((b) => { b.addEventListener('click', () => { state.pracChoicePicked = +b.dataset.ci; renderPractice(); }); });

    const subBtn = document.getElementById('submitChoiceBtn');
    if (subBtn) subBtn.addEventListener('click', () => {
      if (state.pracChoicePicked === null) return;
      stopPracticeTimer();
      const correct = p.choices[state.pracChoicePicked] === p.answer;
      saved.practiceDone[p.id] = { correct, picked: state.pracChoicePicked };
      state.pracShowComm = true;
      persist();
      renderPractice();
    });

    const retryBtn = document.getElementById('retryProbBtn');
    if (retryBtn) retryBtn.addEventListener('click', () => {
      delete saved.practiceDone[p.id];
      state.pracChoicePicked = null;
      state.pracShowComm = false;
      state.pracTimerSec = p.target_seconds || 90;
      persist();
      renderPractice();
    });

    const tComm = document.getElementById('toggleCommBtn');
    if (tComm) tComm.addEventListener('click', () => { state.pracShowComm = !state.pracShowComm; renderPractice(); });

    const openOk = document.getElementById('markOpenOkBtn');
    if (openOk) openOk.addEventListener('click', () => { saved.practiceDone[p.id] = { correct: true, picked: null }; state.pracShowComm = true; persist(); renderPractice(); });

    const openRe = document.getElementById('markOpenRetryBtn');
    if (openRe) openRe.addEventListener('click', () => { saved.practiceDone[p.id] = { correct: false, picked: null }; state.pracShowComm = true; persist(); renderPractice(); });

    body.querySelectorAll('.comm-tab').forEach((b) => { b.addEventListener('click', () => { state.pracCommTab = b.dataset.ctab; renderPractice(); }); });

    document.getElementById('prevProbBtn').addEventListener('click', () => {
      if (state.pracIdx > 0) { TTS.stop(); state.pracIdx--; loadPracticeProblem(pool[state.pracIdx]); renderPractice(); }
    });
    document.getElementById('nextProbBtn').addEventListener('click', () => {
      if (state.pracIdx < pool.length - 1) { TTS.stop(); state.pracIdx++; loadPracticeProblem(pool[state.pracIdx]); renderPractice(); }
    });
    document.getElementById('probJumpSel').addEventListener('change', (e) => {
      TTS.stop(); state.pracIdx = +e.target.value; loadPracticeProblem(pool[state.pracIdx]); renderPractice();
    });
  }

  function renderCommentaryHtml(p) {
    const c = p.commentary;
    const s5 = c.syntax_5step;
    const tabs = [
      { id: 'scan', label: '1 · 4색 뼈대 스캔' },
      { id: 'chunks', label: '2 · 청크 직독직해' },
      ...(s5.trap_analysis ? [{ id: 'trap', label: '3 · 오역 함정 해부' }] : []),
      { id: 'steps', label: '4 · 풀이·어휘' },
      { id: 'reflect', label: '5 · 핵심 공식·성찰' },
    ];
    if (!tabs.some((t) => t.id === state.pracCommTab)) state.pracCommTab = 'scan';

    let tabBody = '';
    if (state.pracCommTab === 'scan') {
      tabBody = `
        <div style="margin-bottom:14px;font-size:13.5px;color:var(--ink-2);white-space:pre-line">${esc(c.prediction)}</div>
        <div class="chip-row" style="margin-bottom:10px">
          <span class="role-badge t-s" style="padding:4px 9px;font-size:12px">[S] ${esc(s5.scan.main_subject)}</span>
          <span class="role-badge t-v" style="padding:4px 9px;font-size:12px;text-decoration:underline">[V] ${esc(s5.scan.main_verb)}</span>
          <span style="font-size:13px;color:var(--ink-2);font-weight:600">${esc(s5.scan.skeleton_summary)}</span>
        </div>
        <div class="bracket-display">${s5.scan.bracketed_html || esc(s5.scan.bracketed_en)}</div>
        <div style="margin-bottom:10px">${SCAN_LEGEND_HTML}</div>
        <div style="font-size:14.5px;font-weight:600;color:var(--title);margin-top:10px">
          <span style="font-family:var(--f-mono);font-size:11px;color:var(--ink-3);margin-right:6px">자연 해석</span>
          ${esc(s5.natural_ko)}
        </div>
      `;
    } else if (state.pracCommTab === 'chunks') {
      tabBody = `
        <div class="comm-chunk-list">
          ${s5.chunk_reading.map((ch) => `
            <div class="comm-chunk-row r-${ch.primary}">
              <div class="comm-chunk-en">${esc(formatChunkDisplayEn(ch))}</div>
              <div>
                <div class="comm-chunk-role">[${esc(ch.detail)}]</div>
                <div style="font-weight:600;color:var(--title)">${esc(ch.ko)}</div>
              </div>
              <div class="comm-chunk-note">${esc(ch.bridge_note || '')}</div>
            </div>
          `).join('')}
        </div>
      `;
    } else if (state.pracCommTab === 'trap' && s5.trap_analysis) {
      tabBody = `
        <div class="trap-grid">
          <div class="trap-col"><b>NAIVE MISTRANSLATION · 흔한 오역</b>${esc(s5.trap_analysis.naive_mistranslation)}</div>
          <div class="trap-col"><b>WHY WRONG · 틀린 이유</b>${esc(s5.trap_analysis.why_wrong)}</div>
          <div class="trap-col is-pivot"><b>LOGIC PIVOT · 정답 전환 축</b>${esc(s5.trap_analysis.logic_pivot)}</div>
        </div>
      `;
    } else if (state.pracCommTab === 'steps') {
      tabBody = `
        <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:16px">
          ${c.solution_steps.map((st) => `
            <div style="padding:12px 15px;background:var(--paper);border:1px solid var(--line);border-radius:6px">
              <div style="font-family:var(--f-en);font-size:15.5px;font-weight:700;color:var(--brand);margin-bottom:4px">Step ${st.step_no} · ${esc(st.focus_en)}</div>
              <div style="font-size:13.5px;color:var(--ink)">${esc(st.bridge)}</div>
            </div>
          `).join('')}
        </div>
        <div style="font-size:13px;color:var(--ink-2);padding:10px 14px;background:var(--paper);border-left:3px solid var(--ink-3);margin-bottom:14px">
          <strong>검산 포인트:</strong> ${esc(c.check_footnote)}
        </div>
        <div class="vocab-grid">
          ${s5.vocab_and_grammar.map((vg) => `
            <div style="padding:10px 14px;background:var(--paper);border:1px solid var(--line);border-radius:6px;font-size:13px">
              <div style="font-weight:700;color:var(--brand)">${esc(vg.expr)} <span style="color:var(--title);font-weight:600">· ${esc(vg.meaning)}</span></div>
              <div style="color:var(--ink-2);margin-top:3px">${esc(vg.grammar_point)}</div>
            </div>
          `).join('')}
        </div>
      `;
    } else if (state.pracCommTab === 'reflect') {
      tabBody = `
        <div class="formula-box" style="margin-bottom:14px">
          <div style="font-family:var(--f-mono);font-size:11px;color:var(--brand);font-weight:600;margin-bottom:4px">ONE-LINE RULE · 실전 행동 공식</div>
          <div style="font-size:15px;font-weight:700;margin-bottom:6px;color:var(--title)">${esc(c.idea_rule)}</div>
          <div style="font-size:13.5px;color:var(--ink-2)">${esc(c.idea_example)}</div>
        </div>
        <div style="display:grid;gap:8px;font-size:13.5px">
          <div><strong>핵심 원리:</strong> ${esc(s5.reflect_3.core_syntax_rule)}</div>
          <div><strong>출발 단원:</strong> ${esc(s5.reflect_3.from_unit)}</div>
          <div><strong>평가원 킬러 직결:</strong> <span style="color:var(--brand);font-weight:700">${esc(s5.reflect_3.to_killer_type)}</span></div>
        </div>
      `;
    }

    return `
      <div class="comm-drawer">
        <div class="comm-header">
          <div>
            <div class="view-eyebrow" style="margin-bottom:2px">BOOK 3 · 5-STEP ANATOMY COMMENTARY</div>
            <div style="font-size:14.5px;font-weight:700;color:var(--ok)">모범 답안: ${esc(p.answer)}</div>
          </div>
        </div>
        <div class="comm-tabs" role="tablist">
          ${tabs.map((t) => `<button type="button" class="comm-tab" role="tab" data-ctab="${t.id}" aria-selected="${state.pracCommTab === t.id}">${t.label}</button>`).join('')}
        </div>
        <div class="comm-card">${tabBody}</div>
      </div>
    `;
  }

  // =========================================================================
  // 11. KEYBOARD SHORTCUTS, HASH PARSER & BOOTSTRAP
  // =========================================================================
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select')) return;
    if (state.view !== 'syntax' || state.syntaxLayout !== 'single' || !DATA) return;

    const pool = getFilteredSentences();
    if (!pool.length) return;
    const body = document.getElementById('syntaxBody');

    if (e.key === 'ArrowRight') {
      if (state.syntaxIdx < pool.length - 1) {
        e.preventDefault(); TTS.stop(); state.syntaxIdx++; resetSentenceViewState();
        renderSyntaxStage(body, pool, pool[state.syntaxIdx]);
      }
    } else if (e.key === 'ArrowLeft') {
      if (state.syntaxIdx > 0) {
        e.preventDefault(); TTS.stop(); state.syntaxIdx--; resetSentenceViewState();
        renderSyntaxStage(body, pool, pool[state.syntaxIdx]);
      }
    } else if (e.key === ' ' && state.syntaxMode === 'xray') {
      e.preventDefault();
      if (state.xrayStep < 4) {
        TTS.stop(); state.xrayStep++;
        if (state.xrayStep === 4) { saved.syntaxViewed[pool[state.syntaxIdx].id] = true; persist(); }
        renderSyntaxStage(body, pool, pool[state.syntaxIdx]);
      }
    } else if (state.syntaxMode === 'solve') {
      const map = { '1': 's', '2': 'v', '3': 'o', '4': 'mod', '5': 'adv', '0': 'erase' };
      if (map[e.key]) { state.solvePen = map[e.key]; renderSyntaxStage(body, pool, pool[state.syntaxIdx]); }
    }
  });

  async function loadDedicatedLockedChapter() {
    if (!LOCKED_CFG) return false;
    applyVolumeTheme(LOCKED_CFG.volume_key || 'eng_vol1');
    const raw = location.hash.replace(/^#/, '').trim().toLowerCase();
    const valid = ['home', 'concept', 'syntax', 'vocab', 'practice'];
    const target = valid.includes(raw) ? raw : 'home';
    showOnlySection(target);
    const sec = document.getElementById('view-' + target);
    if (sec) sec.innerHTML = `<div class="hub-loading">${esc(LOCKED_CFG.chapter_code)} ${esc(LOCKED_CFG.chapter_title)} 불러오는 중…</div>`;
    try {
      const res = await fetch(LOCKED_CFG.data_url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      DATA = await res.json();
      CURRENT_SLUG = LOCKED_CFG.slug;
      loadChapterSaved(CURRENT_SLUG);
      resetAllChapterUIState();
      applyVolumeTheme(DATA.volume_key);
      navigate(target, false);
      return true;
    } catch (err) {
      if (sec) {
        sec.innerHTML = `
          <div class="editorial-card" style="max-width:620px;margin:32px auto;text-align:center">
            <h2 class="concept-h2">단원 데이터를 불러올 수 없습니다</h2>
            <p style="color:var(--ink-2)">네트워크 연결을 확인하신 뒤 페이지를 새로고침해 주세요.</p>
          </div>`;
      }
      return false;
    }
  }

  function routeFromHash() {
    const raw = location.hash.replace(/^#/, '').trim();
    if (LOCKED_CFG) {
      const valid = ['home', 'concept', 'syntax', 'vocab', 'practice'];
      const target = valid.includes(raw.toLowerCase()) ? raw.toLowerCase() : 'home';
      if (DATA) navigate(target, false);
      else loadDedicatedLockedChapter();
      return;
    }

    if (IS_HUB && IS_LOCKED && LOCKED_SLUG) {
      const valid = ['home', 'concept', 'syntax', 'vocab', 'practice'];
      const mSub = raw.match(/^(?:ch\d{1,2}\/)?(home|concept|syntax|vocab|practice)$/i);
      const target = mSub && valid.includes(mSub[1].toLowerCase()) ? mSub[1].toLowerCase() : 'home';
      openChapter(LOCKED_SLUG, target, false);
      return;
    }

    if (!IS_HUB) {
      const target = ['home', 'concept', 'syntax', 'vocab', 'practice'].includes(raw) ? raw : 'home';
      navigate(target, false);
      return;
    }

    // Hub routing: #hub, #hub/vol2, #ch09/syntax, #ch12
    const mVol = raw.match(/^hub\/(vol[123])$/i);
    if (mVol) { openHub('eng_' + mVol[1].toLowerCase(), false); return; }

    const mCh = raw.match(/^ch(\d{1,2})(?:\/(home|concept|syntax|vocab|practice))?$/i);
    if (mCh) {
      const chMeta = findChapterMetaByNumber(+mCh[1]);
      if (chMeta) { openChapter(chMeta.slug, (mCh[2] || 'home').toLowerCase(), false); return; }
    }

    openHub(hubMeta.selectedVol || 'eng_vol1', false);
  }

  // Bootstrap
  if (hubMeta.enSans) document.body.classList.add('en-sans');

  if (IS_HUB) {
    // Populate chapter switcher dropdown grouped by Volume
    const sel = document.getElementById('chSelect');
    if (sel && !IS_LOCKED) {
      sel.innerHTML = MANIFEST.volumes.map((v) => `
        <optgroup label="${esc(v.title)}">
          ${v.chapters.map((c) => `<option value="${esc(c.slug)}">${esc(c.chapter_code)} ${esc(c.chapter_title)}</option>`).join('')}
        </optgroup>
      `).join('');
      sel.addEventListener('change', () => openChapter(sel.value, state.view === 'hub' ? 'home' : state.view));
    }

    const backBtn = document.getElementById('backToHubBtn');
    if (backBtn && !IS_LOCKED) backBtn.addEventListener('click', () => openHub(DATA ? DATA.volume_key : hubMeta.selectedVol));

    const prevCh = document.getElementById('prevChBtn');
    const nextCh = document.getElementById('nextChBtn');
    if (prevCh && !IS_LOCKED) prevCh.addEventListener('click', () => {
      const flat = getFlatChapters();
      const idx = flat.findIndex((c) => c.slug === CURRENT_SLUG);
      if (idx > 0) openChapter(flat[idx - 1].slug, state.view === 'hub' ? 'home' : state.view);
    });
    if (nextCh && !IS_LOCKED) nextCh.addEventListener('click', () => {
      const flat = getFlatChapters();
      const idx = flat.findIndex((c) => c.slug === CURRENT_SLUG);
      if (idx >= 0 && idx < flat.length - 1) openChapter(flat[idx + 1].slug, state.view === 'hub' ? 'home' : state.view);
    });

    const brandBtn = document.getElementById('brandHomeBtn');
    if (brandBtn) brandBtn.addEventListener('click', () => IS_LOCKED ? navigate('home') : openHub(hubMeta.selectedVol));
  } else if (LOCKED_CFG) {
    const brandBtn = document.getElementById('brandHomeBtn');
    if (brandBtn) brandBtn.addEventListener('click', () => navigate('home'));
  } else if (DATA) {
    loadChapterSaved(CURRENT_SLUG);
    applyVolumeTheme(DATA.volume_key);
    const metaEl = document.getElementById('brandMeta');
    if (metaEl) metaEl.textContent = `${DATA.volume_key.replace('eng_', '').toUpperCase()} · ${DATA.chapter_code.toUpperCase()}`;
    const brandBtn = document.getElementById('brandHomeBtn');
    if (brandBtn) brandBtn.addEventListener('click', () => navigate('home'));
  }

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.view));
  });

  document.querySelectorAll('.tts-rate-btn').forEach((btn) => {
    const r = parseFloat(btn.dataset.rate);
    btn.setAttribute('aria-pressed', String(Math.abs(r - hubMeta.ttsRate) < 0.03));
    btn.addEventListener('click', () => {
      hubMeta.ttsRate = r;
      document.querySelectorAll('.tts-rate-btn').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      persistHubMeta();
    });
  });

  window.addEventListener('hashchange', routeFromHash);
  routeFromHash();
})();

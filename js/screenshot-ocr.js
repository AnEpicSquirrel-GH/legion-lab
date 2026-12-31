'use strict';

/* ────────────────────────────────────────────────────────────────
   SCREENSHOT READER
   Reads the MapleStory "Manage Characters" table out of a screenshot.

   How it works:
   1. Read the whole picture and look for class names. The class list is
      fixed, so a class can be matched even when a few letters are misread.
   2. Measure the text height from those matches and, if the text was too
      small or too large, read again at the right scale. Nothing depends on
      the resolution of the game or of the screenshot.
   3. For each row, find the name by its pixels (the first block of ink to the
      right of the class), so letters the reader does not know are not lost.
   4. Read each name again on its own, enlarged.
   5. Correct the name by drawing it. The class names are known text in the
      game's own font, so they reveal the font and size. Each likely spelling
      (o, ö, ó, 0, …) is drawn that way and the closest picture wins.

   The library and its language files are served from js/vendor/tesseract, so
   the page's security policy needs no exceptions and images stay on the device.
──────────────────────────────────────────────────────────────── */
const ScreenshotOCR = (function () {
  const VENDOR = new URL('js/vendor/tesseract/', document.baseURI).href;
  const TEXT_HEIGHT = 30;          // capital-letter height, in pixels, that reads best
  const MAX_PIXELS = 14e6;         // largest image handed to the reader
  const PSM_SPARSE = '11';
  const PSM_LINE = '7';

  let libraryPromise = null;

  function loadLibrary() {
    if (window.Tesseract) return Promise.resolve();
    if (!libraryPromise) {
      libraryPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = VENDOR + 'tesseract.min.js';
        s.onload = resolve;
        s.onerror = () => { libraryPromise = null; reject(new Error('Could not load the text reader')); };
        document.head.appendChild(s);
      });
    }
    return libraryPromise;
  }

  async function createWorker() {
    await loadLibrary();
    return Tesseract.createWorker('eng', 1, {
      workerPath: VENDOR + 'worker.min.js',
      corePath: VENDOR + 'tesseract-core-simd-lstm.wasm.js',
      langPath: VENDOR + 'lang',
      workerBlobURL: false,
    });
  }

  /* ── Text helpers ── */

  /** Lowercase letters and digits only, with accents removed. */
  function fold(text) {
    return (text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function editDistance(a, b) {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[b.length];
  }

  let classKeys = null;
  function getClassKeys() {
    if (!classKeys) {
      classKeys = ALL_CLASSES.map(cls => ({ key: fold(cls), cls }));
      Object.keys(CLASS_NAME_ALIAS).forEach(alias => classKeys.push({ key: fold(alias), cls: CLASS_NAME_ALIAS[alias] }));
    }
    return classKeys;
  }

  /** Closest class to some text. `tolerance` is the share of letters allowed to be wrong. */
  function matchClass(text, tolerance) {
    const key = fold(text);
    if (key.length < 3) return null;
    let best = null;
    for (const c of getClassKeys()) {
      const allowed = Math.floor(c.key.length * tolerance);
      if (Math.abs(c.key.length - key.length) > allowed) continue;
      const distance = editDistance(key, c.key);
      if (distance <= allowed && (!best || distance < best.distance)) best = { cls: c.cls, distance, length: c.key.length };
    }
    return best;
  }

  /* ── Image helpers ── */

  async function toCanvas(file) {
    const bmp = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0);
    bmp.close();
    return canvas;
  }

  function cropScaled(source, box, scale, pad = 0) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(box.w * scale)) + pad * 2;
    canvas.height = Math.max(1, Math.round(box.h * scale)) + pad * 2;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, box.x, box.y, box.w, box.h, pad, pad, canvas.width - pad * 2, canvas.height - pad * 2);
    return canvas;
  }

  /** PNG of a canvas. canvas.toBlob waits up to a second for an idle moment, which adds up over dozens of crops. */
  function toPng(canvas) {
    const bytes = atob(canvas.toDataURL('image/png').split(',')[1]);
    return new Blob([Uint8Array.from(bytes, c => c.charCodeAt(0))], { type: 'image/png' });
  }

  /** Grey values of a region, plus its background colour (the most common grey) and contrast. */
  function readGrey(source, box) {
    const x = Math.max(0, Math.round(box.x));
    const y = Math.max(0, Math.round(box.y));
    const w = Math.max(1, Math.min(source.width - x, Math.round(box.w)));
    const h = Math.max(1, Math.min(source.height - y, Math.round(box.h)));
    const d = source.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h).data;
    const grey = new Uint8Array(w * h);
    const histogram = new Array(32).fill(0);
    for (let i = 0; i < grey.length; i++) {
      grey[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      histogram[grey[i] >> 3]++;
    }
    const background = histogram.indexOf(Math.max(...histogram)) * 8 + 4;
    let contrast = 0;
    for (const g of grey) contrast = Math.max(contrast, Math.abs(g - background));
    return { x, y, w, h, grey, background, contrast };
  }

  /** Enlarged copy of a small region as dark text on white, whatever the original colours were. */
  function cleanCrop(source, box, textHeight) {
    const { background, contrast } = readGrey(source, box);
    const pad = 16;
    const canvas = cropScaled(source, box, TEXT_HEIGHT / textHeight, pad);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      const g = d[i + 3] < 255 ? background : 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const v = 255 - Math.min(255, Math.max(0, Math.abs(g - background) - 6) * 255 / Math.max(contrast - 6, 1));
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  }

  /** Horizontal blocks of ink in a table row. Columns are much further apart than words are. */
  function inkBlocks(source, box, textHeight) {
    const { x, w, h, grey, background, contrast } = readGrey(source, box);
    if (contrast < 25) return [];
    const blocks = [];
    let current = null;
    for (let cx = 0; cx < w; cx++) {
      let ink = 0;
      for (let cy = 0; cy < h; cy++) if (Math.abs(grey[cy * w + cx] - background) > contrast * 0.35) ink++;
      if (!ink || ink >= h * 0.95) continue;   // empty, or a vertical grid line
      if (current && cx - current.end <= textHeight * 0.9) current.end = cx;
      else blocks.push(current = { start: cx, end: cx });
    }
    return blocks
      .map(b => ({ x0: x + b.start, x1: x + b.end + 1 }))
      .filter(b => b.x1 - b.x0 >= textHeight * 0.4);
  }

  /* ── Matching by drawing ── */

  const FONTS = ['Arial', 'Tahoma', 'Verdana', 'Segoe UI', 'Noto Sans', 'Open Sans', 'Roboto', 'sans-serif'];
  const DRAW_SIZE = 28;                        // font size used for comparisons
  const DRAW_ABOVE = 28, DRAW_BELOW = 8;       // rows compared above and below the baseline
  const SIDE = 8;                              // blank columns kept either side of the word
  const EXACT_FIT = 0.92;                      // at or above this, the font is known rather than approximated
  const NAME_TIME_LIMIT = 1500;                // milliseconds spent correcting one name
  const MIN_FIT = 0.8;                         // below this the drawn text does not resemble the picture

  /** Spellings the reader confuses. Every letter can become any other letter in its group. */
  const LOOKALIKES = [
    'aàáâãäåæ', 'AÀÁÂÃÄÅÆ4', 'cçe', 'CÇG', 'eèéêëæc', 'EÈÉÊËÆ', 'iìíîïjl1!', 'IÌÍÎÏl1Ï', 'nñ', 'NÑ',
    'oòóôõöøð0', 'OÒÓÔÕÖØ0QD', 'uùúûüv', 'UÙÚÛÜV', 'yýÿv', 'YÝ', 'BßRb8', 'DÐO0Q', 'pþ', 'PÞ', 'S5s', 'Z2z', 'lI1ìíîï',
    'cC', 'oO', 'sS', 'vV', 'wW', 'xX×', 'zZ', 'pP', 'kK', 'uU', 'gq9', 'ft', 'rn',
  ].map(g => g.replace(/[^\p{L}\p{N}]/gu, ''));
  /** Narrow letters that are easily read as one wide letter. */
  const PAIRS = ['ll', 'lI', 'li', 'il', 'ii', 'rl', 'ri', 'rn', 'nn', 'lu', 'ul', 'cl', 'vv', 'tl', 'lt'];
  const alternatives = {};
  LOOKALIKES.forEach(g => { for (const a of g) alternatives[a] = new Set([...(alternatives[a] || []), ...g].filter(b => b !== a)); });
  const ALL_LETTERS = [...new Set('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789' + LOOKALIKES.join(''))];

  const drawCanvas = document.createElement('canvas');
  drawCanvas.width = 64;
  drawCanvas.height = DRAW_ABOVE + DRAW_BELOW;

  function drawContext() {
    return drawCanvas.getContext('2d', { willReadFrequently: true });
  }

  function blur(data, w, h, radius) {
    if (radius < 1) return data;
    const pass = (src, count, length, step, stride) => {
      const out = new Float32Array(src.length);
      for (let line = 0; line < count; line++) {
        const base = line * stride;
        let sum = 0;
        for (let i = -radius; i < length; i++) {
          if (i + radius < length) sum += src[base + (i + radius) * step];
          if (i - radius - 1 >= 0) sum -= src[base + (i - radius - 1) * step];
          if (i >= 0) out[base + i * step] = sum / (radius * 2 + 1);
        }
      }
      return out;
    };
    return pass(pass(data, h, w, 1, w), w, h, w, 1);
  }

  /**
   * Where each letter goes. Games place letters on whole pixels, so spacing is
   * rounded at the size the game drew them (style.grid); 0 means no rounding.
   */
  function layout(ctx, text, style) {
    const unit = style.grid ? DRAW_SIZE / style.grid : 0;
    let x = 0, left = Infinity, right = -Infinity;
    const letters = [...text].map(c => {
      const m = measure(ctx, style.font, c);
      const at = x;
      left = Math.min(left, x - m.left);
      right = Math.max(right, x + m.right);
      x += unit ? Math.max(1, Math.round(m.advance / unit)) * unit : m.advance;
      return { c, x: at };
    });
    return { letters, left, width: right - left };
  }

  const measured = {};
  function measure(ctx, font, c) {
    const cache = measured[font] || (measured[font] = {});
    if (!cache[c]) {
      ctx.font = font;
      const m = ctx.measureText(c);
      cache[c] = c === ' '
        ? { left: -Infinity, right: -Infinity, advance: m.width }
        : { left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight, advance: m.width };
    }
    return cache[c];
  }

  /**
   * One letter as an ink bitmap, drawn once and kept. Reading pixels back from a
   * canvas is slow, and a single name can need thousands of trial spellings.
   */
  const LETTER_WIDTH = 64, LETTER_LEFT = 12, STEPS = 4;   // letters are placed to a quarter of a column
  const letterCache = new Map();
  function letterInk(style, c, step) {
    const key = style.font + style.radius + '|' + step + c;
    let ink = letterCache.get(key);
    if (!ink) {
      const ctx = drawContext();
      const h = drawCanvas.height;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, LETTER_WIDTH, h);
      ctx.font = style.font;
      ctx.fillStyle = '#000';
      ctx.fillText(c, LETTER_LEFT + step / STEPS, DRAW_ABOVE);
      const d = ctx.getImageData(0, 0, LETTER_WIDTH, h).data;
      ink = new Float32Array(LETTER_WIDTH * h);
      for (let i = 0; i < ink.length; i++) ink[i] = 255 - d[i * 4];
      ink = blur(ink, LETTER_WIDTH, h, style.radius);
      letterCache.set(key, ink);
    }
    return ink;
  }

  /** Text drawn on a strip `width` columns wide. */
  function drawText(text, style, width) {
    const { letters, left, width: ink } = layout(drawContext(), text, style);
    const h = drawCanvas.height;
    const out = new Float32Array(width * h);
    for (const l of letters) {
      if (l.c === ' ') continue;
      const at = Math.round((SIDE - left + l.x) * STEPS);
      const column = Math.floor(at / STEPS) - LETTER_LEFT;
      const letter = letterInk(style, l.c, at - Math.floor(at / STEPS) * STEPS);
      const from = Math.max(0, -column), to = Math.min(LETTER_WIDTH, width - column);
      for (let y = 0; y < h; y++) {
        for (let x = from; x < to; x++) out[y * width + column + x] += letter[y * LETTER_WIDTH + x];
      }
    }
    return { data: out, ink };
  }

  const SLIDE = 8;   // how far a drawing may slide over the picture

  /** Ink from the picture on the same grid as drawText. Extra rows and columns allow for sliding. */
  function sampleInk(source, block, baseline, fontSize) {
    const k = DRAW_SIZE / fontSize;
    const inkWidth = Math.min(600, Math.round((block.x1 - block.x0) * k));
    const inner = inkWidth + SIDE * 2;
    const width = inner + SLIDE * 2;
    const height = drawCanvas.height + SLIDE * 2;
    const box = { x: block.x0 - (SIDE + SLIDE) / k, y: baseline - (DRAW_ABOVE + SLIDE) / k, w: width / k, h: height / k };
    const { background, contrast } = readGrey(source, {
      x: block.x0, y: baseline - DRAW_ABOVE / k, w: block.x1 - block.x0, h: drawCanvas.height / k,
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, box.x, box.y, box.w, box.h, 0, 0, width, height);
    const d = ctx.getImageData(0, 0, width, height).data;
    const data = new Float32Array(width * height);
    for (let i = 0; i < data.length; i++) {
      const g = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      data[i] = d[i * 4 + 3] < 255 ? 0 : Math.max(0, Math.abs(g - background) - contrast * 0.1);
    }
    return { data, width, inner, inkWidth };
  }

  /** How alike a drawing and the picture are, from 0 to 1, with the drawing slid by dx, dy. */
  function similarity(ink, drawn, dx, dy) {
    const n = drawn.length;
    let a = 0, b = 0, ab = 0, aa = 0, bb = 0;
    for (let y = 0, i = 0; y < drawCanvas.height; y++) {
      let at = (y + SLIDE + dy) * ink.width + SLIDE + dx;
      for (let x = 0; x < ink.inner; x++, i++, at++) {
        const p = ink.data[at], q = drawn[i];
        a += p; b += q; ab += p * q; aa += p * p; bb += q * q;
      }
    }
    const spread = Math.sqrt((aa - a * a / n) * (bb - b * b / n));
    return spread ? (ab - a * b / n) / spread : 0;
  }

  /** Best score for a text, sliding the drawing uphill from a starting position. */
  function fit(ink, text, style, start) {
    const drawn = drawText(text, style, ink.inner);
    /* The width may be off by about a pixel of the picture, but not by much more. */
    const penalty = Math.max(0, Math.abs(drawn.ink - ink.inkWidth) * style.size / DRAW_SIZE - 1.5) * 0.03;
    const at = (dx, dy) => Math.max(Math.abs(dx), Math.abs(dy)) > SLIDE ? -1 : similarity(ink, drawn.data, dx, dy);
    let best = { score: -1, dx: 0, dy: 0 };
    const consider = (dx, dy) => {
      const score = at(dx, dy);
      if (score > best.score) { best = { score, dx, dy }; return true; }
      return false;
    };
    if (start) consider(start.dx, start.dy);
    else for (const dy of range(-SLIDE, SLIDE)) for (const dx of [-3, 0, 3]) consider(dx, dy);
    for (let moved = true; moved;) {
      const { dx, dy } = best;
      moved = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => consider(dx + x, dy + y)).some(Boolean);
    }
    return { ...best, score: best.score - penalty };
  }

  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  /** Work out the game's font and size from class names, whose text is already known. */
  function calibrate(source, rows) {
    const samples = rows.filter(r => r.cls && r.classBlock).sort((a, b) => b.cls.length - a.cls.length).slice(0, 5);
    let best = null;
    const seen = new Set();
    for (const family of FONTS) {
      for (const weight of ['', 'bold ']) {
        const font = `${weight}${DRAW_SIZE}px "${family}", sans-serif`.replace('"sans-serif", ', '');
        /* A font this device lacks falls back to another one; test each look once. */
        const look = [...'mwigQ&'].map(c => measure(drawContext(), font, c).advance).join() + weight;
        if (seen.has(look)) continue;
        seen.add(look);
        const labels = samples.map(r => [r.cls, ...Object.keys(CLASS_NAME_ALIAS).filter(a => CLASS_NAME_ALIAS[a] === r.cls)]);
        for (const grid of [0, 11, 12, 13, 14, 15, 16]) {
          const style = { font, grid, radius: 2 };
          const size = median(samples.map((r, i) =>
            (r.classBlock.x1 - r.classBlock.x0) / layout(drawContext(), labels[i][0], style).width * DRAW_SIZE));
          if (!(size > 4)) continue;
          style.size = size;
          const inks = samples.map(r => sampleInk(source, r.classBlock, r.cy + size * 0.36, size));
          for (const radius of [0, 1, 2, 3]) {
            style.radius = radius;
            const fits = inks.map((ink, i) => labels[i].map(l => fit(ink, l, style)).sort((a, b) => b.score - a.score)[0]);
            const score = median(fits.map(f => f.score));
            if (!best || score > best.score) best = { ...style, score, baseline: 0.36 + median(fits.map(f => f.dy)) / DRAW_SIZE };
          }
        }
      }
    }
    return best && best.score >= MIN_FIT ? best : null;
  }

  /** Improve a name one letter at a time until no change makes the drawing more like the picture. */
  function refineName(source, block, cy, name, style) {
    const ink = sampleInk(source, block, cy + style.baseline * style.size, style.size);
    /* Accents are easy to miss, so they cost nothing; changing the letter itself needs better evidence,
       and much better evidence when the font is only approximately right. */
    const caution = style.score >= EXACT_FIT ? 0.003 : 0.015;
    const readLetters = fold(name);
    const judge = (text, start) => {
      const result = fit(ink, text, style, start);
      result.match = result.score;
      result.score -= caution * editDistance(fold(text), readLetters);
      return { name: text, ...result };
    };
    let current = { ...judge(name || 'o', name ? undefined : { dx: 0, dy: 0 }), name };
    if (!name) current.score = current.match = -1;
    let runnerUp = -1;

    const deadline = performance.now() + NAME_TIME_LIMIT;
    const improve = (candidatesAt, rounds) => {
      for (let round = 0; round < rounds && performance.now() < deadline; round++) {
        let best = current;
        runnerUp = -1;
        for (const candidate of candidatesAt([...current.name])) {
          if (performance.now() > deadline) break;
          const result = judge(candidate, current);
          if (result.score > best.score + 0.0005 && !sameShape(candidate, current.name)) { runnerUp = best.score; best = result; }
          else if (!sameShape(candidate, current.name)) runnerUp = Math.max(runnerUp, result.score);
        }
        if (best === current) return;
        current = best;
      }
    };
    const swaps = function* (letters, choose) {
      for (let i = 0; i < letters.length; i++) {
        for (const c of choose(letters[i])) yield letters.slice(0, i).join('') + c + letters.slice(i + 1).join('');
      }
    };
    const lookalikes = letters => swaps(letters, c => alternatives[c] || []);

    improve(lookalikes, 10);
    if (current.match < style.score - 0.04) {
      /* Still a poor match: allow any letter, and missing or extra letters. */
      improve(function* (letters) {
        yield* swaps(letters, c => ALL_LETTERS.filter(l => l !== c));
        if (letters.length > 1) yield* swaps(letters, () => ['']);
        yield* swaps(letters, () => PAIRS);
        for (let i = 0; i + 1 < letters.length; i++) {
          for (const c of ALL_LETTERS) yield letters.slice(0, i).join('') + c + letters.slice(i + 2).join('');
        }
        if (letters.length < 12) {
          for (let i = 0; i <= letters.length; i++) {
            for (const c of ALL_LETTERS) yield letters.slice(0, i).join('') + c + letters.slice(i).join('');
          }
        }
      }, 3);
      improve(lookalikes, 10);
    }
    return { name: settleIl(current.name), score: current.match, margin: current.score - runnerUp };
  }

  /** Capital I and small l are drawn the same in most fonts, so no picture can tell them apart. */
  function sameShape(a, b) {
    return a.replace(/I/g, 'l') === b.replace(/I/g, 'l');
  }

  /** Pick the likelier of I and l from the letters around it. */
  function settleIl(name) {
    return name.replace(/[Il]/g, (c, i) => {
      if (i === 0) return 'I';
      const before = name[i - 1], after = name[i + 1] || before;
      return /\p{Lu}/u.test(before) && /\p{Lu}/u.test(after) ? 'I' : 'l';
    });
  }

  /* ── Reading ── */

  /** Words in a canvas or image file. */
  async function recognizeWords(worker, image, psm) {
    await worker.setParameters({ tessedit_pageseg_mode: psm, tessedit_char_whitelist: '' });
    const { data } = await worker.recognize(image instanceof HTMLCanvasElement ? toPng(image) : image, {}, { text: true, blocks: true });
    const words = [];
    (data.blocks || []).forEach(b => b.paragraphs.forEach(p => p.lines.forEach(l => l.words.forEach(w => {
      if (w.text && w.text.trim()) words.push({ text: w.text.trim(), confidence: w.confidence, bbox: w.bbox });
    }))));
    return words;
  }

  /** Read part of the picture at a scale. Word positions come back in picture pixels. */
  async function readRegion(worker, source, box, scale) {
    const s = Math.min(scale, Math.sqrt(MAX_PIXELS / (box.w * box.h)));
    const words = await recognizeWords(worker, cropScaled(source, box, s), PSM_SPARSE);
    return words.map(w => {
      const x0 = box.x + w.bbox.x0 / s, x1 = box.x + w.bbox.x1 / s;
      const y0 = box.y + w.bbox.y0 / s, y1 = box.y + w.bbox.y1 / s;
      return { text: w.text, confidence: w.confidence, x0, x1, y0, y1, cy: (y0 + y1) / 2, h: y1 - y0 };
    });
  }

  function median(values) {
    const v = [...values].sort((a, b) => a - b);
    return v.length ? v[v.length >> 1] : 0;
  }

  /** Find every "level, class" pair. The leftmost class on a line wins, because a name can also be a class. */
  function findRows(words) {
    const found = [];
    for (const first of words) {
      const line = words
        .filter(w => w.x0 >= first.x0 && Math.abs(w.cy - first.cy) < Math.max(first.h, w.h) * 0.6)
        .sort((a, b) => a.x0 - b.x0);
      let text = '';
      let best = null;
      for (let i = 0; i < line.length && i < 6; i++) {
        if (i && line[i].x0 - line[i - 1].x1 > first.h * 1.5) break;
        text += line[i].text;
        const m = matchClass(text, 0.2);
        if (m && (!best || m.length - m.distance * 2 > best.length - best.distance * 2)) {
          best = { cls: m.cls, distance: m.distance, length: m.length, x0: first.x0, x1: line[i].x1, cy: first.cy, h: first.h };
        }
      }
      if (!best) continue;
      const level = words
        .filter(w => w.x1 <= first.x0 && Math.abs(w.cy - first.cy) < first.h * 0.8 && isLevel(w.text))
        .sort((a, b) => b.x1 - a.x1)[0];
      best.level = level ? parseInt(level.text, 10) : null;
      best.levelBox = level || null;
      found.push(best);
    }
    found.sort((a, b) => a.cy - b.cy || a.x0 - b.x0);
    const rows = [];
    for (const f of found) {
      const same = rows.findIndex(r => Math.abs(r.cy - f.cy) < f.h);
      if (same < 0) rows.push(f);
      else if ((!!f.levelBox && !rows[same].levelBox) || (!!f.levelBox === !!rows[same].levelBox && f.x0 < rows[same].x0)) rows[same] = f;
    }
    /* When the table is clear, a class name with no level beside it is something else on the screen. */
    const withLevel = rows.filter(r => r.levelBox);
    return withLevel.length ? rows.filter(r => r.levelBox || overlaps(r, withLevel)) : rows;
  }

  function isLevel(text) {
    return /^\d{1,3}$/.test(text) && +text >= 1 && +text <= 300;
  }

  function overlaps(row, others) {
    const x0 = Math.min(...others.map(o => o.x0)), x1 = Math.max(...others.map(o => o.x1));
    return row.x0 < x1 && row.x1 > x0;
  }

  /** Re-read doubtful levels, and look for skipped rows where the table's even spacing says they should be. */
  async function repairRows(worker, source, rows, textHeight) {
    const known = rows.filter(r => r.levelBox);
    if (known.length < 3) return;
    const levelCx = median(known.map(r => (r.levelBox.x0 + r.levelBox.x1) / 2));
    const left = Math.min(...known.map(r => r.x0));
    const right = Math.max(...known.map(r => r.x1));
    const strip = cy => ({ y: cy - textHeight * 1.05, h: textHeight * 2.1 });
    const readText = async (x, w, cy) => {
      const words = await recognizeWords(worker, cleanCrop(source, { x, w, ...strip(cy) }, textHeight), PSM_LINE);
      return words.map(v => v.text).join('');
    };
    const readLevel = async (cy) => {
      const text = (await readText(levelCx - textHeight * 2, textHeight * 4, cy)).replace(/[oO]/g, '0').replace(/\D/g, '');
      return isLevel(text) ? +text : null;
    };

    /* A number outside the level column is the row number or a position, not a level. */
    for (const r of rows) {
      if (r.levelBox && Math.abs((r.levelBox.x0 + r.levelBox.x1) / 2 - levelCx) < textHeight) continue;
      r.levelBox = null;
      r.level = await readLevel(r.cy);
    }
    if (rows.length < 3) return;
    const gaps = rows.slice(1).map((r, i) => r.cy - rows[i].cy);
    const smallest = Math.min(...gaps);
    const pitch = median(gaps.filter(g => g < smallest * 1.3));

    const readAt = async (cy) => {
      if (cy < textHeight || cy > source.height - textHeight) return false;
      const x = Math.max(0, left - textHeight);
      const block = inkBlocks(source, { x, w: right - x + textHeight, ...strip(cy) }, textHeight)[0];
      if (!block) return false;
      const m = matchClass(await readText(block.x0 - 2, block.x1 - block.x0 + 4, cy), 0.3);
      if (!m) return false;
      rows.push({ cls: m.cls, level: await readLevel(cy), x0: block.x0, x1: block.x1, cy, h: textHeight });
      return true;
    };

    const first = rows[0].cy, last = rows[rows.length - 1].cy;
    for (let cy = first + pitch; cy < last - pitch / 2; cy += pitch) {
      const near = rows.find(r => Math.abs(r.cy - cy) < pitch / 2);
      if (near) cy = near.cy;
      else await readAt(cy);
    }
    for (let cy = first - pitch; await readAt(cy); cy -= pitch);
    for (let cy = last + pitch; await readAt(cy); cy += pitch);
    rows.sort((a, b) => a.cy - b.cy);
  }

  /** Read the table, changing scale until the text is a comfortable size. */
  async function readTable(worker, source, debug) {
    const full = { x: 0, y: 0, w: source.width, h: source.height };
    const attempt = async (box, scale, label) => {
      const words = await readRegion(worker, source, box, scale);
      const rows = findRows(words);
      debug.passes.push({ label, scale: +scale.toFixed(2), words: words.length, rows: rows.length });
      return { words, rows };
    };

    let result = await attempt(full, Math.min(4, Math.max(1, 2300 / source.height)), 'whole picture');

    if (!result.rows.length) {
      /* Tiny text on a large screen: read overlapping quarters, each enlarged. */
      const w = Math.ceil(source.width * 0.6), h = Math.ceil(source.height * 0.6);
      const words = [];
      for (const x of [0, source.width - w]) {
        for (const y of [0, source.height - h]) {
          words.push(...(await attempt({ x, y, w, h }, 3, 'quarter')).words);
        }
      }
      result = { words, rows: findRows(words) };
      if (!result.rows.length) return result;
    }

    /* Read just the table again at the ideal scale. */
    const textHeight = median(result.rows.map(r => r.h));
    const ys = result.rows.map(r => r.cy);
    const pitch = result.rows.length > 1 ? median(ys.slice(1).map((y, i) => y - ys[i])) : textHeight * 3;
    const x0 = Math.max(0, Math.min(...result.rows.map(r => (r.levelBox || r).x0)) - textHeight * 10);
    const y0 = Math.max(0, Math.min(...ys) - pitch * 6);
    const table = {
      x: x0,
      y: y0,
      w: Math.min(source.width, Math.max(...result.rows.map(r => r.x1)) + textHeight * 25) - x0,
      h: Math.min(source.height, Math.max(...ys) + pitch * 6) - y0,
    };
    const second = await attempt(table, TEXT_HEIGHT / textHeight, 'table');
    const merged = second.rows.length >= result.rows.length ? second : result;
    const other = merged === second ? result : second;
    other.rows.forEach(r => { if (merged.rows.every(m => Math.abs(m.cy - r.cy) > r.h)) merged.rows.push(r); });
    merged.rows.sort((a, b) => a.cy - b.cy);
    await repairRows(worker, source, merged.rows, median(merged.rows.map(r => r.h)));
    merged.allWords = result.words.concat(second.words);
    return merged;
  }

  function findWorld(words, rows) {
    const outside = words.filter(w => rows.every(r => Math.abs(r.cy - w.cy) > r.h)).sort((a, b) => a.y0 - b.y0);
    for (const allowed of [0, 1]) {
      for (const w of outside) {
        const key = fold(w.text);
        const hit = KNOWN_WORLDS.find(k => (allowed === 0 || k.length >= 6) && editDistance(key, k.toLowerCase()) <= allowed);
        if (hit) return hit;
      }
    }
    return null;
  }

  async function readWorld(worker, source, table) {
    const found = findWorld(table.allWords, table.rows);
    if (found) return found;
    /* The world is shown in the top right corner, often in larger text. */
    const corner = { x: source.width * 0.6, y: 0, w: source.width * 0.4, h: source.height * 0.28 };
    /* Text straight on the game background is only readable one line at a time. */
    const h = median(table.rows.map(r => r.h));
    for (let y = 0; y < corner.h; y += h * 1.5) {
      const box = { ...corner, y, h: h * 3 };
      const words = await recognizeWords(worker, cleanCrop(source, box, h * 1.2), PSM_LINE);
      const world = findWorld(words.map(w => ({ text: w.text, cy: y, y0: w.bbox.y0 })), []);
      if (world) return world;
    }
    return null;
  }

  /** Reasons a name deserves a second look, or '' when it reads cleanly. */
  function nameDoubt(name, confident) {
    if (!name) return 'Could not read this name. Type it from the picture.';
    if (!confident) return 'Hard to read: compare with the picture.';
    if (/[^\x20-\x7e]/.test(name)) return 'Special characters: compare with the picture.';
    if (name.length < 4 || name.length > 12) return 'Unusual length for a name: compare with the picture.';
    if (/^l|[A-Z0-9][Il1]|[Il1][A-Z0-9]|[a-z]I|0[A-Za-z]|[A-Za-z]0|O\d|\dO/.test(name)) return 'Look-alike letters (I, l, 1, O, 0): compare with the picture.';
    return '';
  }

  /** Find the class and name blocks of a row by their pixels. */
  function locateBlocks(source, row, textHeight) {
    const from = Math.max(0, row.x0 - textHeight * 0.3);
    const blocks = inkBlocks(source, {
      x: from, y: row.cy - textHeight * 1.05, w: Math.min(source.width - from, textHeight * 45), h: textHeight * 2.1,
    }, textHeight);
    row.classBlock = blocks[0] || null;
    row.nameBlock = blocks[1] && blocks[1].x1 - blocks[1].x0 < textHeight * 16 ? blocks[1] : null;
  }

  async function readName(worker, source, row, textHeight, style) {
    const result = { name: '', level: row.level, cls: row.cls, thumb: null };
    let confident = false;
    if (row.nameBlock) {
      const pad = textHeight * 0.25;
      const box = {
        x: Math.max(0, row.nameBlock.x0 - pad), y: Math.max(0, row.cy - textHeight * 1.05),
        w: row.nameBlock.x1 - row.nameBlock.x0 + pad * 2, h: textHeight * 2.1,
      };
      /* Character names never contain spaces or punctuation. */
      const readAt = async (enlarge) => {
        const words = await recognizeWords(worker, cleanCrop(source, box, textHeight * enlarge), PSM_LINE);
        return words.map(w => w.text).join('').normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '');
      };
      const read = await readAt(1);
      result.read = read;
      result.name = read;
      if (style) {
        let refined = refineName(source, row.nameBlock, row.cy, read, style);
        if (refined.score < style.score - 0.04) {
          const again = await readAt(1.4);
          const second = again !== read && refineName(source, row.nameBlock, row.cy, again, style);
          if (second && second.score > refined.score) refined = second;
        }
        if (refined.score >= MIN_FIT) result.name = refined.name;
        result.fit = +refined.score.toFixed(3);
        result.margin = +refined.margin.toFixed(3);
        confident = refined.score >= style.score - 0.08 && refined.margin > 0.003 &&
          (style.score >= EXACT_FIT || refined.name === read);
      }
      const thumb = cropScaled(source, box, 40 / box.h);
      result.thumb = URL.createObjectURL(toPng(thumb));
    }
    result.doubt = nameDoubt(result.name, confident);
    return result;
  }

  /**
   * Read a batch of screenshots.
   * @returns {Promise<{rows: Array, debug: Array}>} rows are { name, level, cls, world, thumb, doubt, image }
   */
  async function readCharacterScreens(files, onProgress) {
    const rows = [];
    const debug = [];
    onProgress('Loading the text reader (about 7 MB the first time)…');
    const worker = await createWorker();
    try {
      for (let i = 0; i < files.length; i++) {
        const label = files.length > 1 ? ` (picture ${i + 1} of ${files.length})` : '';
        onProgress('Looking for characters…' + label);
        const info = { file: files[i].name, passes: [] };
        debug.push(info);
        const source = await toCanvas(files[i]);
        info.size = source.width + '×' + source.height;
        const table = await readTable(worker, source, info);
        if (!table.rows.length) { info.words = table.words.slice(0, 150).map(w => w.text); continue; }
        const textHeight = info.textHeight = median(table.rows.map(r => r.h));
        const world = info.world = await readWorld(worker, source, table);
        table.rows.forEach(r => locateBlocks(source, r, textHeight));
        const style = calibrate(source, table.rows);
        info.font = style && { font: style.font, size: +style.size.toFixed(1), grid: style.grid, blur: style.radius, fit: +style.score.toFixed(3) };
        info.rows = [];
        for (let r = 0; r < table.rows.length; r++) {
          onProgress(`Reading name ${r + 1} of ${table.rows.length}…` + label);
          const row = await readName(worker, source, table.rows[r], textHeight, style);
          info.rows.push({ ...row, thumb: undefined });
          rows.push({ ...row, world, image: i });
        }
      }
    } finally {
      await worker.terminate();
    }
    return { rows, debug };
  }

  return { createWorker, recognizeWords, readCharacterScreens, fold };
})();

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const CW_EGO = pathToFileURL('C:\\Users\\빛샘애드\\.connect-ai\\connect-ai-writer\\0.3.1\\lib\\ego.mjs').href;
const { run, wrap } = await import(CW_EGO);

const runDir = path.resolve(process.argv[2]);
const postMdPath = path.join(runDir, 'naver', 'post.md');
const assetsDir = `${runDir}-assets`;
const permAssets = path.resolve('out\\assets');

const md = fs.readFileSync(postMdPath, 'utf8');
const lines = md.split(/\r?\n/);
let title = '';
let tags = [];
const blocks = [];
let buf = [];

const flushText = () => {
  const txt = buf.join('\n').trim();
  if (txt) blocks.push({ type: 'text', text: txt });
  buf = [];
};

const resolveImage = (fname) => {
  const candidates = [
    path.join(assetsDir, fname),
    path.join(permAssets, fname),
    path.join(runDir, 'source', 'files', fname),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
};

for (const raw of lines) {
  const line = raw.trim();
  if (line.startsWith('keyword:')) continue;
  if (line.startsWith('# ') && !title) {
    title = line.slice(2).trim();
    continue;
  }
  if (line.startsWith('tags:')) {
    flushText();
    tags = line.slice(5).split(',').map((s) => s.trim()).filter(Boolean);
    continue;
  }
  const imgMatch = line.match(/^\[image:\s*file\s+([^\s\]]+)/);
  if (imgMatch) {
    flushText();
    const fp = resolveImage(imgMatch[1]);
    if (fp) blocks.push({ type: 'image', file: fp });
    continue;
  }
  if (line.startsWith('## ')) {
    flushText();
    blocks.push({ type: 'h2', text: line.slice(3).trim() });
    continue;
  }
  if (line === '') {
    flushText();
  } else {
    const clean = raw.replace(/\s*\[S?\d+\]/g, '');
    buf.push(clean);
  }
}
flushText();

// Line-level emphasis rules (NEVER click toolbar mid-line to prevent Naver SmartEditor text duplication!)
const RED_LINE_KEYS = [
  '10.2%', '400%', '90%', '15만 개', '15초 영상', '1시간 만에 400', '1천만원', '500만원', '기존 15분에서 1분',
  '판독 불가 위험', '최소치보다 13cm', '최대 판독거리 272m', '40:60 여백 원칙',
  '8~10점', '4점 이하', '글자 40% · 여백 60%',
];
const BLUE_LINE_KEYS = [
  '간판자동화연구소 signailab', '싸인AI랩은 AI 간판 연구소입니다', 'Q.', 'Q1.', 'Q2.', 'Q3.',
  '간판 가독성·여백 시뮬레이터 앱', '멘트 복사', '10가지 자가점검표',
];

const pickLineStyle = (line) => {
  const t = line.trim();
  if (/^https?:\/\//.test(t)) return { color: '#0078cb', bold: false };
  if (BLUE_LINE_KEYS.some((k) => t.startsWith(k) || (k.length > 6 && t.includes(k)))) {
    return { color: '#0078cb', bold: true };
  }
  if (RED_LINE_KEYS.some((k) => t.includes(k)) && t.length <= 130) {
    return { color: '#ba0000', bold: true };
  }
  return { color: '#333333', bold: false };
};

const shotPath = path.join(runDir, 'naver', `editor-clean-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12)}.png`);

const SCRIPT = `
await step('네이버 블로그 글쓰기 열기');
await page.goto('https://blog.naver.com/GoBlogWrite.naver', {timeout: 60000});
await W(5000);
const loggedOut = async () => /nid\\.naver\\.com|\\/login/.test(await page.url()) || await page.evaluate(() => !document.querySelector('iframe#mainFrame, .se-documentTitle') && /로그인|log in/i.test(document.body.innerText.slice(0, 2000)));
if (await loggedOut()) { done({status: 'logged-out', url: await page.url()}); }
else {
  const frame = await page.evaluate(() => document.querySelector('iframe#mainFrame')?.src || null);
  const editorUrl = frame || await page.url();
  await page.goto(editorUrl, {timeout: 60000});
  await page.waitForSelector('.se-documentTitle .se-text-paragraph', {timeout: 30000});
  await W(2500);
  const restore = await page.evaluate(() => { const p = document.querySelector('.se-popup-alert-confirm, .se-popup-alert'); return p && p.offsetParent ? p.innerText.trim().slice(0, 200) : null; });
  if (restore) {
    done({status: 'needs-you', restorePopup: true, keepOpen: true, error: 'Naver asks whether to continue an unfinished post (' + restore.split('\\n')[0] + ').'});
  } else {
    await page.evaluate(() => { const b = document.querySelector('.se-help-panel-close-button'); if (b && b.offsetParent) b.click(); });

    const setFontSize16 = async () => {
      const opened = await page.evaluate(() => {
        const b = document.querySelector('button.se-font-size-code-toolbar-button');
        if (b && b.offsetParent) { b.click(); return true; }
        return false;
      });
      if (!opened) return false;
      await W(180);
      const ok = await page.evaluate(() => {
        const opt = document.querySelector('button.se-toolbar-option-font-size-code-fs16-button');
        if (opt && opt.offsetParent) { opt.click(); return true; }
        const bs = [...document.querySelectorAll('button')].filter(x => x.offsetParent && /^(16|16pt)$/.test(x.innerText.trim()));
        if (bs[0]) { bs[0].click(); return true; }
        return false;
      });
      await W(140);
      return ok;
    };

    const setFontColor = async (hex) => {
      const opened = await page.evaluate(() => {
        const b = document.querySelector('button.se-font-color-toolbar-button');
        if (b && b.offsetParent) { b.click(); return true; }
        return false;
      });
      if (!opened) return false;
      await W(180);
      const ok = await page.evaluate((targetHex) => {
        const norm = (h) => h.toLowerCase().replace('#', '');
        const t = norm(targetHex);
        const toRgb = (hex6) => [parseInt(hex6.slice(0,2),16), parseInt(hex6.slice(2,4),16), parseInt(hex6.slice(4,6),16)];
        const [tr, tg, tb] = toRgb(t);
        const pals = [...document.querySelectorAll('button.se-color-palette, .se-color-palette-layer button')].filter(b => b.offsetParent);
        let best = null, bestD = 1e9;
        for (const p of pals) {
          const dc = p.getAttribute('data-color') || '';
          let rgb = null;
          if (/^#?[0-9a-f]{6}$/i.test(dc)) rgb = toRgb(norm(dc));
          else {
            const bg = getComputedStyle(p).backgroundColor;
            const m = bg && bg.match(/(\\d+),\\s*(\\d+),\\s*(\\d+)/);
            if (m && !(m[1]==='0'&&m[2]==='0'&&m[3]==='0'&&bg.includes('rgba')&&bg.includes(', 0)'))) rgb = [+m[1], +m[2], +m[3]];
          }
          if (!rgb) continue;
          const d = (rgb[0]-tr)**2 + (rgb[1]-tg)**2 + (rgb[2]-tb)**2;
          if (d < bestD) { bestD = d; best = p; }
        }
        if (best) { best.click(); return true; }
        const closeBtn = document.querySelector('button.se-font-color-toolbar-button');
        if (closeBtn) closeBtn.click();
        return false;
      }, hex);
      await W(140);
      return ok;
    };

    const setBold = async (wantBold) => {
      await page.evaluate((want) => {
        const b = document.querySelector('button.se-bold-toolbar-button');
        if (!b || !b.offsetParent) return;
        const isBold = b.classList.contains('se-is-selected') || b.getAttribute('aria-pressed') === 'true';
        if (isBold !== want) b.click();
      }, wantBold);
      await W(90);
    };

    const fmt = async (kind) => {
      await page.click('button.se-text-format-toolbar-button', {label: 'open paragraph style'});
      await page.waitForSelector('.se-toolbar-option-text-format-' + kind + '-button', {timeout: 5000});
      await page.click('.se-toolbar-option-text-format-' + kind + '-button', {label: kind});
      await W(180);
    };

    const count = (sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel);

    let curColor = '#333333';
    let curBold = false;
    const applyStyle = async (color, bold) => {
      if (curColor !== color) { await setFontColor(color); curColor = color; }
      if (curBold !== bold) { await setBold(bold); curBold = bold; }
    };

    await step('제목과 16pt 무중복 본문 입력');
    await page.click('.se-documentTitle .se-text-paragraph', {label: 'click title'});
    await page.keyboard.insertText(P.title);
    await page.click('.se-component.se-text .se-text-paragraph', {label: 'click body'});
    await W(300);
    const fsOk = await setFontSize16();
    await setFontColor('#333333');
    curColor = '#333333';
    curBold = false;

    let prev = null, pictures = 0, headings = 0;
    for (const b of P.blocks) {
      if (b.type === 'image') {
        const before = await count('.se-component.se-image');
        const chooser = page.waitForFileChooser({timeout: 15000});
        await page.click('button.se-image-toolbar-button', {label: 'add image'});
        const c = await chooser; await c.setFiles(b.file);
        await page.waitForFunction((n) => document.querySelectorAll('.se-component.se-image').length > n, before, {timeout: 40000});
        await W(1200);
        await setFontSize16();
        curColor = ''; curBold = false;
        await applyStyle('#333333', false);
        pictures++;
      } else if (b.type === 'h2') {
        if (prev === 'text') { await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); }
        else if (prev === 'image') { await page.keyboard.press('Enter'); }
        await fmt('sectionTitle');
        curColor = ''; curBold = false;
        await applyStyle('#004e82', true);
        await page.keyboard.insertText(b.text);
        await page.keyboard.press('Enter');
        await fmt('text');
        await setFontSize16();
        curColor = ''; curBold = true;
        await applyStyle('#333333', false);
        await page.keyboard.press('Enter');
        headings++;
      } else {
        if (prev === 'text') { await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); }
        await setFontSize16();
        for (let i = 0; i < b.lines.length; i++) {
          if (i) await page.keyboard.press('Enter');
          const item = b.lines[i];
          if (item.text) {
            await applyStyle(item.color, item.bold);
            await page.keyboard.insertText(item.text);
          }
        }
      }
      prev = b.type;
    }

    if (P.tags && P.tags.length) {
      if (prev === 'text') { await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); }
      await setFontSize16();
      await applyStyle('#0078cb', false);
      await page.keyboard.insertText(P.tags.map((t) => '#' + String(t).replace(/[^\\p{L}\\p{N}_]+/gu, '')).filter((t) => t.length > 1).join(' '));
      await applyStyle('#333333', false);
    }

    await W(1200);
    // Verify NO duplicated text in the editor DOM
    const bodyCheck = await page.evaluate(() => {
      const ps = [...document.querySelectorAll('.se-component.se-text .se-text-paragraph')].map(p => p.innerText.trim()).filter(Boolean);
      const firstLine = ps[0] || '';
      const hasDup = ps.some(line => /(.{10,})\\1/.test(line));
      return { paragraphCount: ps.length, firstLine: firstLine.slice(0, 80), hasDup };
    });

    await page.evaluate(() => { const s = document.querySelector('.se-documentTitle'); if (s) s.scrollIntoView({block: 'start'}); });
    await W(800);
    await step('화면 찍기');
    const shot = await page.screenshot({path: P.shot});

    await step('임시 저장');
    const drafts = () => page.evaluate(() => Number((document.querySelector('button[aria-label^="임시저장된 글 보기"]')?.getAttribute('aria-label') || '').replace(/\\D+/g, '') || 0));
    const before = await drafts();
    const found = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /^저장$/.test(x.innerText.trim()) || /save_btn/.test(x.className)); if (b) { b.setAttribute('data-caiw', 'save'); return true; } return false; });
    if (found) {
      await page.click('[data-caiw="save"]', {label: 'save draft'});
      await page.waitForFunction((n) => Number((document.querySelector('button[aria-label^="임시저장된 글 보기"]')?.getAttribute('aria-label') || '').replace(/\\D+/g, '') || 0) > n, before, {timeout: 15000}).catch(() => {});
    }
    const after = await drafts();
    done({status: found && after > before ? 'saved-as-draft' : 'filled-draft-not-saved', fontSize16: fsOk, bodyCheck, pictures, headings, drafts: {before, after}, screenshot: shot});
  }
}
`;

// Precompute per-line styles so SCRIPT never touches toolbar mid-line
const styledBlocks = blocks.map((b) => {
  if (b.type !== 'text') return b;
  const ls = String(b.text).split('\n').map((t) => {
    const st = pickLineStyle(t);
    return { text: t, color: st.color, bold: st.bold };
  });
  return { type: 'text', lines: ls };
});

const params = {
  space: `signailab 무중복 16pt 초안 ${new Date().toTimeString().slice(0, 5)}`,
  title,
  blocks: styledBlocks,
  tags,
  shot: shotPath,
  saveDraft: true,
  leaveOpen: false,
};

const result = await run(wrap(SCRIPT, params, {
  plan: ['네이버 블로그 글쓰기 열기', '제목과 16pt 무중복 본문 입력', '화면 찍기', '임시 저장'],
}), { log: console.log, timeoutMs: 240000 });

console.log(JSON.stringify(result, null, 2));

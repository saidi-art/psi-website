// Browser checks for the built site (docs/). Run: node build.mjs && node test/site.test.mjs
// Serves docs/ itself; the form endpoint is intercepted, nothing is sent.
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = join(ROOT, 'docs');
const SHOTS = process.env.SHOTS_DIR || null;
const config = JSON.parse(readFileSync(join(ROOT, 'site.config.json'), 'utf8'));

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain' };
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = join(DOCS, p);
  if (!f.startsWith(DOCS) || !existsSync(f)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream' });
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}`;

let failures = 0;
const ok = (cond, msg) => { if (cond) console.log(`  ok  ${msg}`); else { failures++; console.log(`  FAIL ${msg}`); } };

const browser = await chromium.launch();
const PAGES = ['index.html', 'en.html', 'mentions-legales.html', 'confidentialite.html', 'cgv.html'];
const WIDTHS = [360, 390, 768, 1280, 1440];

// ---- contrast helpers ----------------------------------------------------------
const lum = (hex) => { const c = hex.match(/\w\w/g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
console.log('Contrast (WCAG AA 4.5:1 for text)');
for (const [fg, bg, what] of [
  ['151515', 'EEECE7', 'ink on paper'], ['5E5C57', 'EEECE7', 'grey on paper'], ['3E3D3A', 'EEECE7', 'secondary on paper'],
  ['5E5C57', 'FFFFFF', 'grey on white card'], ['6B5A1E', 'FFFFFF', 'accent on white'], ['6B5A1E', 'EEECE7', 'accent (hover) on paper'],
  ['151515', 'F2C230', 'ink on yellow'], ['EEECE7', '151515', 'paper on ink'], ['CFCBC2', '151515', 'on-dark on ink'],
  ['A9A59C', '151515', 'on-dark-2 on ink'], ['F2C230', '151515', 'yellow numbers on ink'], ['3E3D3A', 'C9C5BC', 'slot label'],
  ['8A1C1C', 'FFFFFF', 'error text on white'],
]) ok(ratio(fg, bg) >= 4.5, `${what}: ${ratio(fg, bg).toFixed(2)}:1`);

// ---- layout at every width -------------------------------------------------------
console.log('Layout');
for (const w of WIDTHS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  const page = await ctx.newPage();
  for (const p of PAGES) {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/${p}`);
    await page.evaluate(() => document.fonts.ready);
    const r = await page.evaluate(() => {
      const visibleText = document.body.innerText;
      const smallTargets = [...document.querySelectorAll('a, button, input, select, textarea')].filter((el) => {
        if (el.closest('.honey') || el.closest('.consent') || el.closest('p') || el.closest('dd') || el.closest('li:not(.service)') && !el.closest('nav')) return false;
        const b = el.getBoundingClientRect();
        if (!b.width || getComputedStyle(el).visibility === 'hidden') return false;
        return el.type !== 'checkbox' && el.type !== 'hidden' && b.height < 24;
      }).map((el) => `${el.tagName}:${(el.textContent || el.name || '').trim().slice(0, 30)}`);
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        placeholder: (visibleText.match(/\[[^\]\n]{1,80}\]/) || [null])[0],
        banned: (visibleText.match(/SLA Tier-1|24\/7|Lead Engineer|TAFE|AIPR|10\+ (ans|years)/i) || [null])[0],
        smallTargets,
        fontPx: [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]), select, textarea')].filter((e) => e.offsetParent).map((e) => parseFloat(getComputedStyle(e).fontSize)),
      };
    });
    const tag = `${w}px ${p}`;
    ok(r.overflow <= 0, `${tag}: no horizontal scroll (${r.overflow}px)`);
    ok(!r.placeholder, `${tag}: no visible [placeholder]${r.placeholder ? ' -> ' + r.placeholder : ''}`);
    ok(!r.banned, `${tag}: no banned old-site wording${r.banned ? ' -> ' + r.banned : ''}`);
    ok(r.fontPx.every((s) => s >= 16), `${tag}: form inputs are 16px+`);
    ok(r.smallTargets.length === 0, `${tag}: tap targets >= 24px${r.smallTargets.length ? ' -> ' + r.smallTargets.join(', ') : ''}`);
    ok(errors.length === 0, `${tag}: no JS errors${errors.length ? ' -> ' + errors.join('; ') : ''}`);
    if (SHOTS && (p === 'index.html' || p === 'en.html')) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, `${p.replace('.html', '')}-${w}.png`), fullPage: true });
    }
  }
  // mobile-only UI
  await page.goto(`${BASE}/index.html`);
  const mobile = w <= 760;
  const ui = await page.evaluate(() => ({
    menuBtn: !!document.querySelector('.menu-btn').offsetParent,
    menuBtnSize: (() => { const b = document.querySelector('.menu-btn').getBoundingClientRect(); return Math.min(b.width, b.height); })(),
    navVisible: !!document.querySelector('#site-nav a').offsetParent,
    sticky: getComputedStyle(document.querySelector('.sticky-bar')).display !== 'none',
    extraShown: [...document.querySelectorAll('.field-extra')].some((e) => e.offsetParent),
  }));
  if (mobile) {
    ok(ui.menuBtn && ui.menuBtnSize >= 44 && !ui.navVisible, `${w}px: nav collapsed behind a 44px menu button`);
    ok(ui.sticky, `${w}px: sticky Appeler/Devis bar shown`);
    ok(!ui.extraShown, `${w}px: form cut to name, phone, service, request`);
    await page.click('.menu-btn');
    ok(await page.isVisible('#site-nav a[href="#methode"]'), `${w}px: menu opens`);
    ok((await page.getAttribute('.menu-btn', 'aria-expanded')) === 'true', `${w}px: aria-expanded updates`);
    await page.click('#site-nav a[href="#methode"]');
    ok(!(await page.isVisible('#site-nav a[href="#methode"]')), `${w}px: menu closes after choosing`);
  } else {
    ok(!ui.menuBtn && ui.navVisible && !ui.sticky && ui.extraShown, `${w}px: full nav, full form, no sticky bar`);
  }
  await ctx.close();
}

// ---- form + tracking -----------------------------------------------------------
async function formPage(width, lang = 'index.html', respond = { status: 200, body: { success: 'true' } }) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  const sent = [];
  await page.route('https://formsubmit.co/**', async (route) => {
    sent.push({ url: route.request().url(), body: route.request().postData() || '' });
    await route.fulfill({ status: respond.status, contentType: 'application/json', body: JSON.stringify(respond.body) });
  });
  await page.goto(`${BASE}/${lang}`);
  return { ctx, page, sent, events: () => page.evaluate(() => (window.dataLayer || []).map((e) => e.event)) };
}

console.log('Form (desktop)');
{
  const { ctx, page, sent, events } = await formPage(1280);
  ok(!(await page.isChecked('#f-consent')), 'consent unticked by default');
  await page.click('#quote-form button[type=submit]');
  const errs = await page.locator('#form-errors li').allTextContents();
  ok(errs.length >= 3 && sent.length === 0, `empty submit blocked with ${errs.length} listed errors, nothing sent`);
  ok(await page.evaluate(() => document.activeElement.id === 'f-nom'), 'focus moves to first invalid field');
  await page.fill('#f-nom', 'Agence Test');
  await page.fill('#f-message', 'Remise en état T2');
  await page.check('#f-consent');
  await page.click('#quote-form button[type=submit]');
  ok(sent.length === 0 && (await page.locator('#form-errors').textContent()).includes('e-mail ou un téléphone'), 'needs email or phone');
  await page.fill('#f-email', 'pas-un-email');
  await page.click('#quote-form button[type=submit]');
  ok(sent.length === 0, 'invalid email rejected');
  await page.fill('#f-email', 'agence@example.com');
  await page.click('#quote-form button[type=submit]');
  await page.waitForSelector('.form-success');
  ok(sent.length === 1 && sent[0].url === config.form.ajaxEndpoint, `email alone is enough; posted to ${config.form.ajaxEndpoint}`);
  ok(/agence@example.com/.test(sent[0].body) && /Consentement/.test(sent[0].body) && /_honey/.test(sent[0].body), 'payload carries fields, consent record and honeypot');
  ok((await events()).filter((e) => e === config.events.quoteSubmit).length === 1, `one ${config.events.quoteSubmit} event on success`);
  ok(await page.evaluate(() => document.activeElement.classList.contains('form-success')), 'success message on page and focused');
  await ctx.close();
}
{
  const { ctx, page, sent, events } = await formPage(1280);
  await page.fill('#f-nom', 'Bot'); await page.fill('#f-tel', '0605676598'); await page.fill('#f-message', 'x'); await page.check('#f-consent');
  await page.evaluate(() => { document.querySelector('[name=_honey]').value = 'spam'; });
  await page.click('#quote-form button[type=submit]');
  await page.waitForSelector('.form-success');
  ok(sent.length === 0 && !(await events()).includes(config.events.quoteSubmit), 'honeypot: nothing sent, no conversion counted');
  await ctx.close();
}
{
  const { ctx, page, events } = await formPage(1280, 'en.html', { status: 500, body: { success: 'false' } });
  await page.fill('#f-nom', 'Test'); await page.fill('#f-tel', '06 05 67 65 98'); await page.fill('#f-message', 'x'); await page.check('#f-consent');
  await page.click('#quote-form button[type=submit]');
  await page.waitForFunction(() => document.querySelector('#form-errors').textContent.includes('could not be sent'));
  ok(!(await events()).includes(config.events.quoteSubmit), 'send failure: error with phone + email shown, no conversion counted');
  ok(await page.isVisible('#form-errors a[href^="tel:"]'), 'send failure offers the phone number');
  await ctx.close();
}

console.log('Form (phone)');
{
  const { ctx, page, sent } = await formPage(390);
  await page.fill('#f-nom', 'Syndic Test'); await page.fill('#f-message', 'Fuite'); await page.check('#f-consent');
  await page.click('#quote-form button[type=submit]');
  ok(sent.length === 0 && (await page.locator('#form-errors').textContent()).includes('téléphone'), 'phone required when email field is hidden');
  await page.fill('#f-tel', '06 05 67 65 98');
  await page.click('#quote-form button[type=submit]');
  await page.waitForSelector('.form-success');
  ok(sent.length === 1 && !/name="agence"/.test(sent[0].body) && !/name="ville"/.test(sent[0].body), 'hidden desktop-only fields not sent');
  await ctx.close();
}

console.log('Call tracking');
{
  const { ctx, page, events } = await formPage(390);
  await page.evaluate(() => document.querySelectorAll('a[href^="tel:"]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault())));
  const n = await page.locator('a[href^="tel:"]:visible').count();
  for (let i = 0; i < n; i++) await page.locator('a[href^="tel:"]:visible').nth(i).click();
  const calls = (await events()).filter((e) => e === config.events.callClick).length;
  ok(n >= 4 && calls === n, `every tel: click fires ${config.events.callClick} (${calls}/${n})`);
  ok(await page.evaluate(() => [...document.querySelectorAll('a[href^="tel:"]')].every((a) => a.getAttribute('href') === 'tel:+33605676598')), 'all tel: links use +33605676598');
  await ctx.close();
}

console.log('Gallery');
{
  const gallery = JSON.parse(readFileSync(join(ROOT, 'src', 'content', 'gallery.json'), 'utf8'));
  for (const [file, lang] of [['index.html', 'fr'], ['en.html', 'en']]) {
    const html = readFileSync(join(DOCS, file), 'utf8');
    ok(!/drive\.google|googleusercontent/.test(html), `${file}: no Google Drive image URLs`);
    for (const w of [390, 1280]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/${file}`);
      const order = await page.evaluate(() => [...document.querySelectorAll('#chantiers h2, #fondateur, #chantiers, #devis, #prestations')].map((e) => e.id || e.tagName));
      const info = await page.evaluate(async () => {
        const imgs = [...document.querySelectorAll('.work-grid img')];
        const lazyAttr = imgs.map((i) => i.getAttribute('loading'));
        for (const img of imgs) { img.loading = 'eager'; }
        await Promise.all(imgs.map((img) => img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; })));
        return {
          heading: document.querySelector('#chantiers h2').textContent,
          intro: document.querySelector('#chantiers .work-head p').textContent,
          captions: document.querySelectorAll('#chantiers figcaption').length,
          cols: getComputedStyle(document.querySelector('.work-grid')).gridTemplateColumns.split(' ').length,
          tiles: [...document.querySelectorAll('.work-item')].map((li) => li.clientWidth / li.clientHeight),
          imgs: imgs.map((i, n) => ({ src: i.getAttribute('src'), alt: i.alt, w: +i.getAttribute('width'), h: +i.getAttribute('height'), lazy: lazyAttr[n], dec: i.getAttribute('decoding'), loaded: i.naturalWidth > 0, distortion: Math.abs((i.clientWidth / i.clientHeight) - (i.naturalWidth / i.naturalHeight)), fit: getComputedStyle(i).objectFit })),
        };
      });
      const tag = `${w}px ${file}`;
      ok(info.heading === gallery.heading[lang] && info.intro === gallery.intro[lang], `${tag}: heading + intro from gallery.json`);
      ok(info.imgs.length === gallery.photos.length && info.imgs.every((im, i) => im.src === `assets/img/work/${gallery.photos[i].file}.jpg`), `${tag}: ${gallery.photos.length} photos in brief order, self-hosted`);
      ok(info.imgs.every((im, i) => im.alt === gallery.photos[i].alt[lang]), `${tag}: alt text matches the brief (${lang})`);
      ok(info.imgs.every((im, i) => im.w === gallery.photos[i].width && im.h === gallery.photos[i].height && im.lazy === 'lazy' && im.dec === 'async'), `${tag}: width/height, lazy, async on every image`);
      ok(info.imgs.every((im) => im.loaded), `${tag}: every image loads`);
      ok(info.imgs.every((im) => im.fit === 'cover' || im.distortion < 0.02), `${tag}: no distorted image`);
      ok(info.tiles.every((r) => Math.abs(r - 4 / 3) < 0.01), `${tag}: every tile is 4:3`);
      ok(info.captions === 0, `${tag}: no visible captions`);
      const spans = await page.evaluate(() => [...document.querySelectorAll('.work-item')].map((li) => Math.round(li.getBoundingClientRect().width)));
      const full = await page.evaluate(() => Math.round(document.querySelector('.work-grid').getBoundingClientRect().width));
      ok(spans[0] === full && (w <= 760 || spans.slice(1).every((x) => x < full * 0.6)), `${tag}: first photo is full width${w > 760 ? ', the rest in two columns (four even rows)' : ''}`);
      ok(info.cols === (w <= 760 ? 1 : 2), `${tag}: ${w <= 760 ? 1 : 2} column(s)`);
      const sec = await page.evaluate(() => { const ids = [...document.querySelectorAll('main > section')].map((s) => s.id); return ids; });
      ok(sec.indexOf('prestations') < sec.indexOf('chantiers') && sec.indexOf('chantiers') === sec.indexOf('devis') - 1, `${tag}: gallery sits after services, directly before the quote block (${sec.join(' > ')})`);
      await ctx.close();
    }
  }
}

console.log('Report card');
{
  const card = JSON.parse(readFileSync(join(ROOT, 'src', 'content', 'report-card.json'), 'utf8'));
  for (const [file, lang] of [['index.html', 'fr'], ['en.html', 'en']]) {
    for (const w of [390, 1280]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/${file}`);
      await page.evaluate(() => Promise.all([...document.querySelectorAll('.report img')].map((i) => i.decode().catch(() => 0))));
      const r = await page.evaluate(() => ({
        hidden: document.querySelector('.report .slots').getAttribute('aria-hidden'),
        title: document.querySelector('.report-title').textContent,
        items: [...document.querySelectorAll('.report .checklist li span:first-child')].map((e) => e.textContent),
        imgs: [...document.querySelectorAll('.report .slot img')].map((i) => ({ src: i.getAttribute('src'), alt: i.alt, w: i.getAttribute('width'), h: i.getAttribute('height'), loading: i.getAttribute('loading'), ok: i.complete && i.naturalWidth > 0 && /psi-ba-[a-z]+-[0-9](-400)?\.jpg$/.test(i.currentSrc), fit: getComputedStyle(i).objectFit, cover: Math.abs(i.clientWidth - i.parentElement.clientWidth) < 2 && Math.abs(i.clientHeight - i.parentElement.clientHeight) < 2 })),
        labels: [...document.querySelectorAll('.report .slot-label')].map((e) => ({ t: e.textContent, v: e.offsetParent !== null })),
      }));
      const tag = `${w}px ${file}`;
      const fill = await page.evaluate(() => { const h = document.querySelector('.hero'); const cs = getComputedStyle(h); return Math.round(document.querySelector('.report').getBoundingClientRect().width - (h.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight))); });
      if (w <= 760) ok(Math.abs(fill) <= 1, `${tag}: report card fills the column on phones (off by ${fill}px)`);
      ok(r.hidden === null, `${tag}: card photos are exposed to screen readers (no aria-hidden)`);
      ok(r.title === card.title[lang] && r.items.join('|') === card.checklist.map((c) => c[lang]).join('|'), `${tag}: card title + checklist from report-card.json`);
      ok(r.imgs.length === 2 && r.imgs[0].src === `assets/img/report/${card.before.file}.jpg` && r.imgs[1].src === `assets/img/report/${card.after.file}.jpg`, `${tag}: before/after photos wired (${card.before.file}, ${card.after.file})`);
      ok(r.imgs[0].alt === card.before.alt[lang] && r.imgs[1].alt === card.after.alt[lang], `${tag}: card alt text (${lang})`);
      ok(r.imgs.every((i) => i.w === '800' && i.h === '600' && i.loading === 'eager' && i.ok && i.fit === 'cover' && i.cover), `${tag}: 800x600 attrs, eager, loaded (400/800 via srcset), cover-filling the tile`);
      ok(r.labels.length === 2 && r.labels[0].t === card.labels.before[lang] && r.labels[1].t === card.labels.after[lang] && r.labels.every((l) => l.v), `${tag}: Before/After labels visible on the photos`);
      await ctx.close();
    }
  }
}

console.log('Head / SEO');
for (const p of ['index.html', 'en.html']) {
  const html = readFileSync(join(DOCS, p), 'utf8');
  ok(/<html lang="(fr|en)">/.test(html) && /hreflang="fr"/.test(html) && /hreflang="en"/.test(html) && /hreflang="x-default"/.test(html), `${p}: lang + hreflang`);
  ok(/<meta name="description" content="[^"]{60,}"/.test(html) && /og:title/.test(html) && /og:url" content="https:\/\//.test(html), `${p}: description + Open Graph`);
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  ok(ld['@type'] === 'HomeAndConstructionBusiness' && ld.telephone === '+33605676598' && ld.areaServed.length === 2, `${p}: Schema.org business data`);
  ok(!/fonts\.googleapis|fonts\.gstatic/.test(html), `${p}: no third-party font requests`);
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);

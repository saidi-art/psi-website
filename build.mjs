#!/usr/bin/env node
// Builds the static site into docs/ (served by GitHub Pages).
//
//   node build.mjs           build; warns about missing launch facts
//   node build.mjs --check   build, then exit 1 if any launch fact is missing
//   node build.mjs --assume-launch   indexable build for Lighthouse audits only; do not commit its output
//
// Templates (src/) use a tiny syntax:
//   {{path}}                 HTML-escaped value from the context (build fails if null)
//   {{{path}}}               raw value
//   {{#if path}}…{{else}}…{{/if}}   block kept only when the value is set (non-null, non-empty, not false)
//   {{> name}}               include src/partials/name.html
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, 'src');
const OUT = join(ROOT, 'docs');
const config = JSON.parse(readFileSync(join(ROOT, 'site.config.json'), 'utf8'));
const gallery = JSON.parse(readFileSync(join(SRC, 'content', 'gallery.json'), 'utf8'));
const card = JSON.parse(readFileSync(join(SRC, 'content', 'report-card.json'), 'utf8'));

const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const isSet = (v) => !(v === null || v === undefined || v === false || v === '' || (Array.isArray(v) && v.length === 0));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- launch readiness ------------------------------------------------------
const missing = config.launchRequired.filter((p) => !isSet(get(config, p)));
const launchReady = missing.length === 0;
// --assume-launch: index as if every fact were present (for Lighthouse SEO audits only; never deploy this build).
const indexable = launchReady || process.argv.includes('--assume-launch');

// ---- derived values ----------------------------------------------------------
const joinSet = (parts) => parts.filter(isSet).join(' · ');
const derived = {
  legalLine: joinSet([config.legal.status, config.legal.siret && `SIRET ${config.legal.siret}`, config.legal.address]),
  insuranceLine: joinSet([config.insurance.type, config.insurance.insurer, config.insurance.policyNumber && `n° ${config.insurance.policyNumber}`, config.insurance.area]),
  insuranceLineEn: joinSet([config.insurance.type, config.insurance.insurer, config.insurance.policyNumber && `policy ${config.insurance.policyNumber}`, config.insurance.area]),
  baseHost: new URL(config.site.baseUrl).host,
  year: new Date().getFullYear(),
  robots: indexable ? 'index, follow' : 'noindex, nofollow',
};

const pageUrl = (path) => `${config.site.baseUrl}/${path === 'index.html' ? '' : path}`;

function jsonLd() {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'HomeAndConstructionBusiness',
    name: config.site.name,
    url: pageUrl('index.html'),
    telephone: config.contact.phoneTel,
    email: config.contact.email,
    founder: { '@type': 'Person', name: config.founder.name },
    knowsLanguage: ['fr', 'en'],
    address: { '@type': 'PostalAddress', addressLocality: config.contact.locality, addressRegion: 'Oise', addressCountry: 'FR' },
    areaServed: [
      { '@type': 'AdministrativeArea', name: 'Oise' },
      { '@type': 'AdministrativeArea', name: "Nord de l'Île-de-France" },
    ],
  };
  if (isSet(config.openingHours)) data.openingHours = config.openingHours;
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

// ---- work-photos gallery ------------------------------------------------------
// Images are self-hosted: 1600 px source plus an 800 px copy for phones.
// The first photo spans both desktop columns (lead tile), so it needs the full-width size hint.
const TILE_SIZES = '(max-width: 760px) calc(100vw - 40px), (max-width: 1280px) calc(50vw - 52px), 588px';
const LEAD_SIZES = '(max-width: 1280px) calc(100vw - 80px), 1200px';
function galleryHtml(lang) {
  const items = gallery.photos.map((p, i) => {
    const alt = p.alt[lang];
    if (!alt) throw new Error(`gallery.json: ${p.file} has no ${lang} alt text`);
    const src = `assets/img/work/${p.file}.jpg`;
    const small = `assets/img/work/${p.file}-800.jpg`;
    for (const f of [src, small]) if (!existsSync(join(ROOT, f))) throw new Error(`gallery: missing ${f}`);
    const orient = p.width > p.height ? 'landscape' : 'portrait';
    return `      <li class="work-item work-${orient}"><img src="${src}" srcset="${small} ${p.width / 2}w, ${src} ${p.width}w" sizes="${i === 0 ? LEAD_SIZES : TILE_SIZES}" width="${p.width}" height="${p.height}" alt="${esc(alt)}" loading="lazy" decoding="async"></li>`;
  });
  return `<ul class="work-grid" role="list">\n${items.join('\n')}\n    </ul>`;
}

// ---- hero sample report card --------------------------------------------------
// Title, before/after photos (eager: the card is above the fold) and checklist.
function cardHtml(lang) {
  const slot = (key, cls) => {
    const p = card[key];
    const src = `assets/img/report/${p.file}.jpg`;
    if (!existsSync(join(ROOT, src))) throw new Error(`report card: missing ${src}`);
    if (!p.alt[lang]) throw new Error(`report-card.json: ${key} has no ${lang} alt text`);
    const small = `assets/img/report/${p.file}-400.jpg`;
    if (!existsSync(join(ROOT, small))) throw new Error(`report card: missing ${small}`);
    // fetchpriority=low: eager (no pop-in) but behind the headline font, which is the LCP.
    return `      <figure class="slot ${cls}"><img src="${src}" srcset="${small} 400w, ${src} 800w" sizes="(max-width: 760px) calc(50vw - 42px), 280px" width="800" height="600" alt="${esc(p.alt[lang])}" loading="eager" fetchpriority="low" decoding="async"><figcaption class="slot-label">${esc(card.labels[key][lang])}</figcaption></figure>`;
  };
  const items = card.checklist.map((it) => {
    const st = it.pending ? card.status.pending[lang] : card.status.done[lang];
    return `      <li><span>${esc(it[lang])}</span><span class="status${it.pending ? ' status-pending' : ''}">${esc(st)}</span></li>`;
  });
  return [
    `<p class="report-title">${esc(card.title[lang])}</p>`,
    `    <div class="slots">`, slot('before', 'slot-a'), slot('after', 'slot-b'), `    </div>`,
    `    <ul class="checklist">`, ...items, `    </ul>`,
  ].join('\n');
}

// ---- template engine ---------------------------------------------------------
function render(tpl, ctx, file) {
  // includes (repeat to allow nested partials)
  for (let i = 0; i < 10 && /\{\{>\s*[\w-]+\s*\}\}/.test(tpl); i++) {
    tpl = tpl.replace(/\{\{>\s*([\w-]+)\s*\}\}/g, (_, name) => readFileSync(join(SRC, 'partials', `${name}.html`), 'utf8'));
  }
  // conditionals, innermost first
  const ifRe = /\{\{#if ([\w.]+)\}\}((?:(?!\{\{#if )[\s\S])*?)\{\{\/if\}\}/;
  while (ifRe.test(tpl)) {
    tpl = tpl.replace(ifRe, (_, path, body) => {
      const [yes, no = ''] = body.split('{{else}}');
      return isSet(get(ctx, path)) ? yes : no;
    });
  }
  tpl = tpl.replace(/\{\{\{\s*([\w.]+)\s*\}\}\}/g, (_, path) => {
    const v = get(ctx, path);
    if (!isSet(v)) throw new Error(`${file}: {{{${path}}}} is empty; wrap it in {{#if ${path}}}`);
    return String(v);
  });
  tpl = tpl.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path) => {
    const v = get(ctx, path);
    if (v === null || v === undefined || v === false) throw new Error(`${file}: {{${path}}} is empty; wrap it in {{#if ${path}}}`);
    return esc(v);
  });
  if (/\{\{|\}\}/.test(tpl)) throw new Error(`${file}: unparsed template syntax left in output`);
  return tpl;
}

// ---- pages ---------------------------------------------------------------------
const pages = [
  {
    src: 'index.html', out: 'index.html', lang: 'fr', alt: 'en.html', home: '',
    title: 'Precision Services Immobiliers — Maintenance technique, Oise et Nord Île-de-France',
    description: "Remise en état fin de bail, peinture, petite maçonnerie, espaces verts et maintenance pour agences immobilières et syndics dans l'Oise et le nord de l'Île-de-France. Devis clair, compte rendu photo.",
  },
  {
    src: 'en.html', out: 'en.html', lang: 'en', alt: 'index.html', home: '',
    title: 'Precision Services Immobiliers — Property maintenance, Oise and North Île-de-France',
    description: 'End-of-tenancy turnovers, painting, small masonry, grounds care and maintenance for estate agents and property managers in the Oise and North Île-de-France. Clear quotes, photo reports.',
  },
  {
    src: 'mentions-legales.html', out: 'mentions-legales.html', lang: 'fr', alt: 'en.html', home: 'index.html',
    title: 'Mentions légales — Precision Services Immobiliers',
    description: "Mentions légales du site Precision Services Immobiliers : éditeur, directeur de la publication, hébergeur.",
  },
  {
    src: 'confidentialite.html', out: 'confidentialite.html', lang: 'fr', alt: 'en.html', home: 'index.html',
    title: 'Politique de confidentialité — Precision Services Immobiliers',
    description: 'Données collectées par le formulaire de devis, finalité, durée de conservation et exercice de vos droits (RGPD).',
  },
  {
    src: 'cgv.html', out: 'cgv.html', lang: 'fr', alt: 'en.html', home: 'index.html',
    title: 'Conditions générales de vente — Precision Services Immobiliers',
    description: 'Conditions générales de vente des prestations de maintenance de Precision Services Immobiliers.',
  },
];

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
cpSync(join(ROOT, 'assets'), join(OUT, 'assets'), { recursive: true });

// Anything that looks like a visible placeholder fails the build.
const placeholderRe = /\[[^\]\n]{1,80}\]/;

for (const page of pages) {
  const ctx = {
    ...config,
    ...derived,
    page: { ...page, url: pageUrl(page.out), altUrl: pageUrl(page.alt), isFr: page.lang === 'fr', isEn: page.lang === 'en' },
    urls: { fr: pageUrl('index.html'), en: pageUrl('en.html') },
    jsonLd: jsonLd(),
    card: { html: cardHtml(page.lang) },
    gallery: { heading: gallery.heading[page.lang], intro: gallery.intro[page.lang], html: galleryHtml(page.lang) },
  };
  const html = render(readFileSync(join(SRC, 'pages', page.src), 'utf8'), ctx, page.src);
  const visible = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
  const hit = visible.match(placeholderRe);
  if (hit) throw new Error(`${page.src}: visible placeholder "${hit[0]}" in output`);
  writeFileSync(join(OUT, page.out), html);
}

writeFileSync(join(OUT, 'CNAME'), `${derived.baseHost}\n`);
writeFileSync(join(OUT, '.nojekyll'), '');
writeFileSync(
  join(OUT, 'robots.txt'),
  indexable ? `User-agent: *\nAllow: /\nSitemap: ${config.site.baseUrl}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n',
);
writeFileSync(
  join(OUT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `  <url><loc>${pageUrl(p.out)}</loc></url>`).join('\n')}\n</urlset>\n`,
);

console.log(`Built ${pages.length} pages into docs/ for ${config.site.baseUrl}`);
if (launchReady) {
  console.log('Launch check: all required facts present; pages are indexable.');
} else {
  console.log(`Launch check: ${missing.length} fact(s) missing, pages are noindex and hidden from robots.txt until filled:`);
  for (const m of missing) console.log(`  - ${m}`);
  if (process.argv.includes('--check')) process.exit(1);
}

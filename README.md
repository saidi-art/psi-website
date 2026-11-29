# Precision Services Immobiliers — website v2

Static site (French + English) for Yacine Zairi's property-maintenance business.
Built from the approved mockups in the dev brief (Drive: `index.html`, `en.html`,
`mobile-reference.html`). No framework, no runtime dependencies.

## Layout

- `site.config.json` — **the one place for facts**: domain, phone, email, legal
  details, insurance, mediator, response time, portfolio link, form endpoint,
  conversion-event names.
- `src/pages/`, `src/partials/` — page templates.
- `assets/` — stylesheet, script, self-hosted fonts (SIL OFL 1.1), work photos
  in `assets/img/work/` (1600 px source + `-800` copy for phones, EXIF stripped;
  nine shown, `psi-work-06` dropped at review). Tiles are cropped to 4:3 on
  every screen size (`object-fit: cover`); the files themselves are uncropped.
- `src/content/gallery.json` — work-photos gallery: heading, intro, photo order
  and FR/EN alt text. Retitling the section is an edit of two strings there.
- `build.mjs` — renders `src/` + config into `docs/` (what GitHub Pages serves).
- `docs/` — generated output, committed. Do not edit by hand.

## Build and test

    node build.mjs            # build; lists facts still missing
    node build.mjs --check    # same, but exits 1 while anything is missing (use before ads go live)
    node test/site.test.mjs   # browser checks (needs Playwright + Chromium)

Lighthouse (mobile) is run against `node build.mjs --assume-launch`, which only
switches indexing on so the SEO audit reflects the launch state. Never commit
that output: rebuild with plain `node build.mjs` afterwards.

## No visible placeholders

A `null` value in `site.config.json` is **left out** of every page — the
sentence, row or line disappears instead of showing a `[placeholder]`. The build
also fails if anything bracket-shaped reaches visible text.

While any fact in `launchRequired` is missing, every page carries
`noindex, nofollow` and `robots.txt` disallows crawling. Filling the last one
and rebuilding switches indexing on.

Missing today (from brief §9): legal status, SIRET, address, VAT mention,
insurance (type, insurer, policy no., area), consumer mediator, Yacine's approval
of the legal texts, response time, portfolio URL, opening hours, before/after
photos.

## Quote form

- Posts with `fetch` to FormSubmit (`form.ajaxEndpoint`), which emails
  `Yacine@kubeai.info`. **The first submission sends an activation email to that
  address; Yacine must click it before any request is delivered.** Without JS
  the form posts to `form.htmlEndpoint` instead.
- Honeypot field `_honey`; no CAPTCHA.
- Email **or** phone required; consent unticked and required.
- On phones (≤ 760 px) the form shows name, phone, service, request + consent;
  hidden fields are not sent, so phone becomes required.

## Conversion events

Defined in `site.config.json → events`: `quote_form_submit` (successful send
only) and `call_click` (every `tel:` link, with `link_location`). They are pushed
to `window.dataLayer` and to `gtag()` if present. No ad or analytics tag is
loaded, so no cookie banner is needed; adding a tag requires a consent banner
that blocks it until the visitor accepts (brief §6).

## Hosting

GitHub Pages from `main` → `/docs`, custom domain from `site.baseUrl`
(written to `docs/CNAME`). DNS: CNAME `precision` → `saidi-art.github.io`.
Changing domain = edit `site.baseUrl`, rebuild.

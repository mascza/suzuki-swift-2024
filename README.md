# zabriskie.fyi: Suzuki Swift 2024+ workshop notes

> This was a lot of effort to put together. If you appreciate it, please donate to Ukraine's needs through [Come Back Alive (savelife.in.ua)](https://savelife.in.ua/), a very reputable foundation I donate to regularly myself.

**Site: https://zabriskie.fyi/**

Notes, measurements and free templates for the 2024-onwards Suzuki Swift:
Japan 5AA-ZCEDS / 5AA-ZDEDS / 5BA-ZCDDS / 5BA-ZDDDS, Europe "SWIFT VI (ZC, ZD)" 1.2 Dualjet Hybrid (series UZ, rescue-sheet ID AOL312), Australia Swift Hybrid (UZ).

| Chapter | What |
|---|---|
| 1. Why this car | what mass costs in road tax, fuel and safety; lifecycle CO₂ against hybrids and electric cars, in two charts |
| 2. Speaker upgrade | twelve 165 mm sets compared for the factory head unit, the Focal PS 165 FSE, the adapter ring |
| 3. Door damping | AQUA's pre-cut kit and video, 1:1 templates for both front doors |
| 4. Spare-wheel well damping | Dynamat Xtreme, the 3D scan, a 15-piece cut plan on four 81 × 45 cm sheets |
| 5. Spare wheel | why a 115-wide space saver on a short-offset wheel lies flat in the well |
| 6. Road trip | 7,000 km fully loaded: route, photos, packing, emergency kit |
| 7. Tyres and fuel | four all-season tyres compared in 195/55 R16, real-world fuel consumption |
| 8. Paint, rust and floor noise | touch-up paint, the order of damping and cavity wax, underbody notes |
| 9. Which Swift is this? | names and codes by market |

## How the site is built

| Path | What |
|---|---|
| `src/content/*.html` | one file per page: settings as JSON in the first comment, then the page's HTML |
| `src/site.json` | quick answers, downloads, updates, photo gallery, codes, donation and footer text, Turnstile site key |
| `src/build.py` | turns the two above into `site/` (pages, `search.json`, `sitemap.xml`, `robots.txt`) |
| `src/charts.json`, `src/charts.py` | the numbers of each chart, and the code that draws them as SVG in the page, with a table of the numbers |
| `site/` | the published site: `assets/` (CSS, JS, fonts, images, 3D previews), `files/` (downloads), `_headers` |
| `worker/index.js` | Cloudflare Worker: `POST /api/contact`; everything else is served from `site/` |
| `wrangler.jsonc` | Worker settings |
| `index.html`, `404.html` | send old links on mascza.github.io/suzuki-swift-2024/ to zabriskie.fyi |

To change the site, edit `src/`, run `python3 src/build.py` and commit `src/` and `site/` together. Pushing to `main` deploys through Cloudflare Workers Builds (`npx wrangler deploy`). That needs the GitHub app "Cloudflare Workers and Pages" to have access to this repository (GitHub > Settings > Applications > Cloudflare Workers and Pages > Repository access). Without it a push builds nothing: then Workers & Pages > zabriskie-fyi > Deployments > View build history > Retry build deploys the latest `main`.

Inside a page, `{{M}}` `{{R}}` `{{T}}` `{{S}}` `{{U}}` `{{O}}` `{{I}}` are source tags (maker, retailer, press test, study or official source, another owner or a shop, our own measurement or observation, our inference), `[[slug#id]]` links to a section with its number, `{{dl:files/x.pdf|Label}}` is a download button, `{{model:…}}` a 3D viewer and `{{youtube:…}}` a video that loads only on request, and `{{chart:name}}` a chart from `charts.json`. `build.py` explains all of them at the top.

A chapter's number is `num` in its settings and its colour is `stratum` (`--s1` to `--s9` in `site.css`), so a chapter put in front shifts the numbers but not the colours. Write links as `[[slug#id]]` without a typed chapter number: the build writes the number.

No third-party requests until a visitor asks: fonts and the 3D viewer are served from the site, the YouTube video loads on play, and Cloudflare Turnstile loads only on the contact page. `site/_headers` enforces this with a Content-Security-Policy.

## Contact form

The form posts to `/api/contact`. The Worker checks the Turnstile token and sends the message through Cloudflare Email Sending from `website@send.zabriskie.fyi`. Two secrets live only in the Cloudflare dashboard (Workers & Pages > zabriskie-fyi > Settings > Variables and secrets), never in this repo:

- `TURNSTILE_SECRET_KEY`: the secret key of the Turnstile widget "zabriskie.fyi contact form"
- `CONTACT_TO`: the inbox; it must be a verified destination address in Cloudflare Email Service

Add both as type **Secret**. The Worker limits a post to 64 kB, gives Cloudflare ten seconds to answer the human check, and keeps what visitors type out of its logs. Its tests run without a network: `node --test worker/test/contact.test.mjs`.

Never mark a message from the form as spam in the inbox: a spam complaint makes Cloudflare stop sending to that address.

## Corrections

If you have measured something on your own Swift (door depth, hole spacing, spare-wheel fit), use the [contact form](https://zabriskie.fyi/contact/) or open an issue.

## Licence

Text, scan, spare-wheel well templates, the adapter ring and its hole-pattern drawing: CC BY 4.0 (the full terms per file are in `LICENSE.md`). Parametric adapter: CC BY-SA 4.0 (peg pockets after zarkov1994's Thingiverse 6607869 Vitara ring). Door templates are traced from AQUA's kit and shared for personal DIY use. Photos: © the author. Barlow font: SIL Open Font License (`site/assets/fonts/OFL-Barlow.txt`). model-viewer: Apache 2.0. Not affiliated with Suzuki or any maker or shop named.

# Puduvai Raksha: corrections report

## Changed
- `.htaccess` (new): www + HTTPS redirect, /public/ removal, page routing.
- `public/js/app.js`: clean URLs (History API), old #/ links forwarded, desktop menu and page headings translated.
- `public/index.html`: base path, translation markers on desktop menu.
- `public/service-worker.js`: new cache name so returning visitors get the update.
- `public/manifest.webmanifest`, `public/offline.html`: root paths.

## Language: only partly fixed
Menus and main page headings now follow the selected language. Page body text, tabs, table content, many buttons,
pop-ups, notifications and the data in `data/bootstrap.json` are still English: they have no translations in the project.

## Deploy (GoDaddy Linux/cPanel hosting, Apache)
1. Back up the current site.
2. Upload the CONTENTS of `Raksha_Connect` into the domain's document root (usually `public_html`). Show hidden files so `.htaccess` is included.
3. DNS: A record `@` to your hosting IP; CNAME `www` to `puduvairaksha.in`. Keep your mail records.
4. SSL: enable a certificate covering both `puduvairaksha.in` and `www.puduvairaksha.in`.

This does not work on GoDaddy Website Builder or Windows/IIS hosting. GitHub Pages ignores `.htaccess`,
so clean page addresses would fail on refresh there.

## Tested (local Apache 2.4 + Chromium, self-signed certificate)
- Six inner pages: menu navigation, refresh, Tamil kept: passed. Back button: passed.
- Old /public/#/newyear, /#/maps and /index.html forward correctly.
- non-www and HTTP redirect to https://www. Missing file gives 404.
- No failed local requests or script errors in that run.

## Not tested
Your live server, DNS and SSL; other five non-English languages on screen; offline/install mode; mobile layout;
maps, QR and other page controls; live map tiles (outside requests were blocked).

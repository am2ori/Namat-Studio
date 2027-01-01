# Hosting the product page

The `site/` folder is a small static site (Arabic at `/`, English at `/en/`, with a privacy and a support page in each
language, and another pair under `app/` for the phone and tablet apps, which name no other program and lead only to
each other and to mail) with no JavaScript. It is separate from the app
itself (see [hosting-cloudflare.md](hosting-cloudflare.md)), so it gets its own Cloudflare Pages project.

The pages carry search and sharing tags (canonical link, language alternates, Open Graph, structured data, sitemap,
`robots.txt`, `llms.txt`) that need the real address of the site, and the privacy and support pages name an address to
write to and a publisher. None of the three is stored in the repository: the build step `scripts/build-site.mjs` copies
`site/` to `dist-site/` and fills them in from the variables `SITE_URL`, `SUPPORT_EMAIL` and `PUBLISHER`.

## Create the project

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**, and pick this repository.
2. Production branch: the default branch.
3. Build settings:
   - Framework preset: **None**
   - Build command: `node scripts/build-site.mjs`
   - Build output directory: `dist-site`
   - Root directory: leave empty
4. Under **Settings → Variables and Secrets** add `SITE_URL` with the final address, for example
   `https://namat.example.com` (https, no path, no trailing slash), `SUPPORT_EMAIL` with the address people write to and
   `PUBLISHER` with the name of who publishes the apps. The build fails and names each one that is missing. **A project
   that already exists needs the two new variables before the next deployment**, otherwise that deployment fails and the
   site stays as it was.
5. Save and deploy. `site/_headers` is picked up automatically (strict CSP, no scripts allowed).

To try it on your own machine, then serve `dist-site/`:

```
SITE_URL=https://namat.example.com SUPPORT_EMAIL=help@example.com PUBLISHER=Example node scripts/build-site.mjs
```

## Put it on a subdomain

1. In the new project open **Custom domains** → **Set up a custom domain**.
2. Type the subdomain you want, for example `www.example.com` or `namat.example.com`.
3. If the domain's DNS is on Cloudflare, accept the record it proposes. Otherwise add a `CNAME` for that name pointing to
   `<project-name>.pages.dev` at your DNS provider.
4. Wait until the status says **Active** (usually a few minutes) and open the address to check.

## Before you share the link

- Open the page and click both **Download** links; they go to the repository's latest release, so they only work once the
  repository is public and a release is published.
- If you add the web app on its own subdomain, add a "Try it in the browser" button to `site/index.html` and
  `site/en/index.html` with that address. Nothing in the page depends on a domain today.
- After the subdomain is active, submit `<SITE_URL>/sitemap.xml` in Google Search Console and Bing Webmaster Tools.
- If you ever change the subdomain, change `SITE_URL` and redeploy.
- Updating the page is just editing files under `site/` and pushing; Pages redeploys on its own.

# Hosting the product page

The `site/` folder is a small static site (Arabic at `/`, English at `/en/`). It has no build step and no JavaScript. It is
separate from the app itself (see [hosting-cloudflare.md](hosting-cloudflare.md)), so it gets its own Cloudflare Pages project.

## Create the project

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**, and pick this repository.
2. Production branch: the default branch.
3. Build settings:
   - Framework preset: **None**
   - Build command: leave empty
   - Build output directory: `site`
4. Save and deploy. `site/_headers` is picked up automatically (strict CSP, no scripts allowed).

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
- Updating the page is just editing files under `site/` and pushing; Pages redeploys on its own.

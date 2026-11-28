# Client demo sites

Each folder here is a static demo website for a prospective client (`letsplaysoccer`, `thesportshubutah`). It shows what their site looks like when it runs on SomosSports.

## Layout of a site

- `index.html`, `styles.css`, `app.js` hold the page.
- `config.js` holds the settings (`window.SITE`): `somosBase`, the button links, and photos. Change settings there, not in `app.js`.
- `og-image.png` is the share image. Render it with `sites/_og/render.sh <name>` from `sites/_og/<name>.html`.
- `_scrape/` has scripts that pull a client's current schedules into `data/*.json`.

## Links into SomosSports

**Link straight to the page.** Don't use `/login?next=...`.

```js
pay: '/payments',          // yes
pay: '/login?next=/payments', // no
```

The web app already handles sign-in. When a signed-out visitor opens a page that needs an account, the app sends them to login and then back to that page (`web/src/routes/+layout.server.ts`). Signed-in visitors go straight through. Public pages (`/signup`, `/join/{code}`, `/l/{slug}`, `/discover`, ...) open for everyone.

## Deploying

Each site is its own Railway service, `<name>-preview`, in the `somossports` project's **production** environment. It is served at `https://preview.<name>.somossports.com`. Deploy from the repo root:

```bash
railway up sites/<name> --path-as-root --detach -e production -s <name>-preview
```

Check that it went out with `railway deployment list -e production -s <name>-preview`, or by fetching the live `config.js`.

A new site needs its own Railway service and a `preview.<name>` custom domain. The canonical/OG URLs in its `index.html` should point at that domain.

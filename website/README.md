# HubMods website

```powershell
npm install
npm run dev      # http://localhost:3210
npm run build    # plain files in out/, for any host
```

| Where | What |
|---|---|
| `content/site.ts` | All texts, links and facts. What is still missing stands at the top |
| `experience/chapters.ts` | The whole story: lengths, camera, light and what the screens show. To change the story, change only this |
| `experience/journey.ts` | Turns the scroll position into camera, light and pictures. It remembers nothing, so scrolling back plays everything backwards |
| `experience/Stage.tsx` | The one canvas. It draws only when something changed, and where a fan of the PC can be seen |
| `experience/materials/air.js` | Halos around the lamps, and the rays of the sun |
| `experience/blur.ts` | Blurs what lies away from the hub |
| `experience/tiles.ts` | Where the 32 tiles are: keys, desktop, panel, and the ways between them |
| `experience/materials/` | How the models, the screens and the tiles are drawn |
| `interface/` | The tabs of the hub, once: as the page that can be touched, and photographed for the 3D |
| `components/` | Navigation, texts, the line of Before / After, Learn more, download, details |
| `try/` | The window of the app, to use on the page: each build copies the real one from `../ui` to `public/try/` and puts a made-up PC (`pc.js`) behind it |
| `lib/` | Scrolling, the tour, light and dark mode, the visitor's device, and what React has to know |
| `workshop/` | Makes the models, textures and pictures |

Tests, after `npm run build`:

```powershell
node tests/journey.mjs             # the camera's way: no jumps, nothing hit, calm while a chapter rests
node tests/use.mjs                 # mouse, keys, line, page on the hub, tour, sheets, download, contrast, sizes; or only some: node tests/use.mjs tour more
node tests/speed.mjs weak          # scrolls through everything and counts pictures: strong, weak or phone, and dark
node tests/cost.mjs weak 1.5        # how long one picture takes in each chapter
node tests/calls.mjs                # how many drawings each picture takes, also with dark
node tests/shots.mjs 1440 900 dark # every chapter as a picture, in tests/shots/; without dark in light mode
node tests/posters.mjs             # new start pictures, after a change of the first view
node tests/pictures.mjs            # new pictures of the hub, after a change in interface/
node tests/try.mjs                 # presses everything in the window of the app that can be tried, on PC and phone
node tests/try.mjs pictures        # new first pictures of it, after a change in ../ui, try/ or interface/
node tests/window.mjs              # new picture of the app's window for the 3D monitor, and its recording
node tests/lower.mjs 1440 dark     # the page below the film as one picture; also sheet.mjs and header.mjs
node tests/stills.mjs              # new pictures for browsers without 3D, after a change of models, light or cameras
node tests/audit.mjs               # looks for accessibility faults
node tests/load.mjs                # how fast the first view is there on slow connections
node tests/serve.mjs               # serves out/ on this PC, for an Android emulator: adb reverse tcp:3211 tcp:3211
```

`out/` is the finished website. Build once more after `posters.mjs`, `pictures.mjs` and `stills.mjs`, so that it gets the new pictures.

## Publishing

The website is made for Cloudflare Pages, free plan, project `hubmods`, address `https://hubmods.pages.dev`.

**By itself:** a push to `main` that changes `website/` or `docs/TERMS.md` puts the website online. `.github/workflows/website.yml` builds it on GitHub's computers, checks it with `publish.mjs`, and uploads it. If a check fails, the website stays as it was. It does not run the tests in `tests/`, which need a graphics card: run them before the push. To start it by hand: Actions > Website > Run workflow.

It needs two secrets in the repository (Settings > Secrets and variables > Actions). Without them it only builds and checks.

| Secret | What it is |
|---|---|
| `CLOUDFLARE_API_TOKEN` | A token from Cloudflare that may only do Account > Cloudflare Pages > Edit, in this one account |
| `CLOUDFLARE_ACCOUNT_ID` | The long number in the address of the Cloudflare dashboard |

**From this PC:**

```powershell
node publish.mjs            # makes out/, checks it and the installer on GitHub, uploads nothing
npx wrangler login          # once: opens the browser, to sign in at Cloudflare
npx wrangler pages project create hubmods --production-branch main   # once, done on 2026-12-26
node publish.mjs upload     # the same, and then puts it online
```

- The download buttons lead to the installer in the release on GitHub, so make the release first: tag `v<version>`, file `HubMods-Setup-<version>.exe`.
- `publish.mjs` stops when the app (`../rust/Cargo.toml`), the page (`download` in `content/site.ts`) and the installer in `../dist/` are not the same version, or when the file on GitHub is another one. After a new version, change `version`, `size`, `url` and the notes in `content/site.ts`.
- If the name `hubmods` is taken, or with a domain of its own, change `address` in `content/site.ts`, and the project name in `publish.mjs`.
- `public/_headers` tells Cloudflare how long browsers may keep each file.
- The page `/terms` shows `../docs/TERMS.md`. Change the text there, then publish again.

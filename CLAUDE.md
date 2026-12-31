# Stash plugins

Four plugins for [Stash](https://github.com/stashapp/stash): Stash UI, PMV Generator, Media Storm and RedTok. Plain JavaScript and Python, no framework and no build step. This file is the guide for everyone who works on them, with or without Claude.

These rules are for contributors. The maintainer's own workflow (testing, commits, versions, releases) takes precedence.

## Working on a change

The devcontainer (`.devcontainer/README.md`) is the easiest way to test, but it is optional. The `dev` commands below only exist in it. Without it, test in a Stash of your own and say in the pull request how.

1. Start from an up-to-date `main` on a new branch. One topic per branch.
2. Look at how the code around it does things, and do it the same way.
3. After changing a `.yml` file, run `dev reload`.
4. Look at the result: `dev shot <page>`, then open the picture in `.devcontainer/out/`. Media, titles and descriptions are blurred on purpose.
5. Run `dev test`. Fix what fails, and never hide a failure.

**Keep the tests up to date in the same change**, in `.devcontainer/browser.cjs`:

- Page added, renamed or removed: update its line in `PAGES`.
- Titles or descriptions shown in a new kind of element: add it to `TEXTS`, so screenshots blur it.
- Backend mode that loads something from the internet: add it to `ONLINE_MODES`.

## Where things are

| Path | What |
|---|---|
| `plugins/stashui/app/js/main.js` | Stash UI: pages (`ROUTES`) and frame |
| `plugins/stashui/app/js/views/` | Stash UI: one file per page or window |
| `plugins/stashui/app/js/api.js`, `ui.js`, `i18n.js` | GraphQL; icons, messages and helpers; translations |
| `plugins/pmvGenerator/app/js/views/pmvgen.js` | PMV Generator |
| `plugins/mediaStorm/mediaStorm.js` | Media Storm |
| `plugins/redtok/web/js/` | RedTok |
| `plugins/*/backend.py`, `rgbackend.py` | Python part of each plugin, called with a `mode` |
| `tools/build.py` | Copies shared files (`SHARED`) and makes the packages |

**Shared files:** edit them in `plugins/stashui`, never the copies in `plugins/pmvGenerator`. Two exceptions: `beats.js` belongs to the PMV Generator and `rgbackend.py` to Media Storm. Then run `python tools/build.py --sync-only` and commit the result. Run it after adding a JavaScript file too.

## Code

- No new dependencies. Python uses only the standard library (`numpy` stays optional) and must also run on Windows and macOS.
- Reuse the helpers in `ui.js` and `api.js` before writing new ones.
- Texts people see are simple English inside `t("…")`. The English text is the key for the translations in `locales/`. A missing translation shows the English text, and the maintainer adds it when releasing. Yours are welcome.
- Everything new that people see needs two looks: the normal one and liquid glass (`html.kb-glass …` rules in `app.css` or `admin.css`). Check both.
- Put `esc()` around names, titles and everything else that comes from Stash or a website before it goes into HTML.
- Comments say why, not what.
- If a feature changes, update its description in the plugin's `README.md`.

## Commits

One line: where, a colon, and what is different for the person using it. Simple words, no `feat:` or `fix:`, no period at the end.

```
Stash UI: Versus follows the "Sound in previews" switch
Player: quick skips add up into one jump
Scene page: a "Generate pHash" button for files that have none
```

If one line is not enough, add a blank line and a few short `- ` points. Claude keeps its `Co-Authored-By` line at the end.

**Versions:** don't change `version:` in the `.yml` files or add to `changelog.js`. The maintainer does that when releasing, with commits like `Stash UI 3.157.0: seamless change from one video to the next`.

## Pull requests

- The title follows the same style as a commit.
- The text says **why**, **what changed**, and **how it was tested**, including what was not tested. Keep it short.
- If something looks different, add screenshots made with `dev shot`.
- Commit, push or open a pull request only when the person you work for asks.

## Never

- Commit real media, adult content, names, email addresses, keys or paths from someone's computer. Examples use the sample library.
- Install or update these plugins inside the test Stash: it overwrites the files in `plugins/`.

# cloudssh website

The launch page for [cloudssh](https://github.com/cloudssh-cli/cloudssh). Plain HTML, CSS and JavaScript modules: no framework, no build step, no third-party requests.

```sh
python3 -m http.server 8000   # then open http://localhost:8000
```

| File | What it is |
|---|---|
| `index.html`, `style.css` | the page |
| `main.js` | scroll position, search box, labels, the jump into the terminal |
| `space.js` | the 3D world (WebGL2, written by hand) |
| `terminal.js` | the simulated app |
| `query.js` | the search language, ported from `internal/query` in the main repo |
| `data.js` | the `cloudssh --demo` accounts, exported from v0.2.0 |
| `flat.js` | a still picture for browsers without WebGL2 |
| `fonts/` | Martian Mono, under the SIL Open Font License |

## Tests

`tests/` opens the page in a headless Chromium at desktop and phone size and uses it the way a visitor would: the 3D scene, search, copy button, terminal and SSH flow, plus reduced motion and no WebGL2. GitHub runs it on every pull request. To run it yourself (Node 20 or newer, and Python 3):

```sh
cd tests && npm ci && npx playwright install chromium && npm test
```

## Publishing

GitHub Pages serves the `main` branch as is: whatever is merged there is live at https://cloudssh-cli.github.io/ a minute or so later. (Settings > Pages > Deploy from a branch > `main`, `/ (root)`.)

## Keeping it true

- The install facts and the "Not there yet" note describe **v0.2.0**. When 0.3.0 is stable, update the note: SSM Session Manager will be in Homebrew then.
- `og:url` and `og:image` in `index.html` assume the site is served at `https://cloudssh-cli.github.io/`. Change both if it lives elsewhere.
- With "reduce motion" on, the page draws still frames and skips the flight.

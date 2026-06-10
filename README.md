# Blockcraft — a Minecraft clone in JavaScript

A Minecraft-style voxel game that runs entirely in the browser. Pure
JavaScript + WebGL2 — **no dependencies, no build step, no server code** —
so you can host it anywhere that serves static files.

## Features

- Infinite procedurally generated terrain (seeded): hills, oceans, beaches,
  snowy stone peaks and forests
- Break and place 9 block types (left / right click, hotbar with 1–9 or
  mouse wheel)
- First-person controls with physics: walking, sprinting, jumping, swimming,
  and a fly mode (`F`)
- Water with underwater fog, distance fog, procedurally generated textures
  (no image assets at all)
- Your block edits are saved automatically to the browser's localStorage
- Shareable worlds: the seed is part of the URL (`?seed=12345`)

## Controls

| Input | Action |
|---|---|
| Mouse | Look around |
| W A S D | Move |
| Space | Jump / swim up |
| Ctrl | Sprint |
| F | Toggle fly mode (Space / Shift = up / down) |
| Left click | Break block |
| Right click | Place block |
| 1–9 / wheel | Select block |
| R | Return to spawn |
| Esc | Menu |

## Play it locally

Just open `index.html` in a browser, or serve the folder:

```bash
# any of these works
python3 -m http.server 8000
npx serve .
```

Then visit http://localhost:8000.

## Host it online (free)

### GitHub Pages (easiest)

1. Push this repository to GitHub (already done if you're reading this there).
2. In the repo, go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick your
   branch (e.g. `main`) and the `/ (root)` folder, then **Save**.
4. After a minute your game is live at
   `https://<your-username>.github.io/<repo-name>/`.

### Other options

- **Netlify / Vercel / Cloudflare Pages** — connect the repo or drag-and-drop
  the folder; no build command needed (it's a static site).
- **itch.io** — zip the folder and upload it as an HTML5 game.

## Project layout

```
index.html        page, HUD and menu
css/style.css     UI styling
js/noise.js       seeded value noise for terrain
js/textures.js    procedural texture atlas (drawn pixel by pixel)
js/world.js       chunks, terrain generation, block data, mesh building
js/player.js      physics, collision, swimming, fly mode
js/main.js        WebGL renderer, input, chunk streaming, save/load
```

## Notes

- Worlds are 64 blocks tall; chunks are 16×16 columns streamed in around the
  player as you explore.
- A different world: add `?seed=<any number>` to the URL, or click
  **New world** in the menu.
- Saves live in your browser (localStorage), keyed to the seed.

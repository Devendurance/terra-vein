# TERRAVEIN

**Dig deep. Glow brighter.** A 2D sandbox adventure in the browser — chop, mine, build by lantern-light, descend from copper into ember-deep caverns, craft ember gear, summon the Umbral Warden, and put it down.

Built with Three.js (2.1 MB vendored, no build step) and a Pixelcore-method art/light pipeline: procedural canvas pixel art, computed per-tile lighting (daylight by depth + torch/emissive pools), parallax planes, fixed-step 60 Hz simulation, seeded world generation.

## Play

Open `index.html` through any static server (e.g. `python3 -m http.server 8765`) — or the GitHub Pages deployment.

- **Move** A/D or ←/→ · **Jump** Space/W/↑ · **Aim** mouse
- **Mine / attack / use** hold LMB · **Place block/torch/bench** hold RMB
- **Hotbar** 1–8 or wheel · **Crafting** Tab · **Heal** H · **Talk** E · **Pause** Esc
- **Mobile** D-pad left, right-thumb aim stick, USE / PLACE / JUMP buttons, tap hotbar
- **Gamepad** left stick/D-pad, A jump, X use, B place, right stick aim, Start pause

**First quest:** chop 10 wood → craft a Workbench (Tab) → place it (slot 8, RMB) → torches & copper gear → shelter before night → mine Ember Crystal → craft the Umbral Idol → build an arena → summon the Warden → free roam.

Progress autosaves to `localStorage`. New World erases the old one (double-click confirm).

## Audio credits & licensing

- **Music** — original loops generated with ElevenLabs Music (`assets/music/menu-day.mp3`, `night.mp3`). *Mixkit stock music is explicitly not licensed for video games, so it was not used for music.*
- **Mixkit SFX** (free license explicitly permits video games): *Game Bonus Reached* (2065) → `mixkit-pickup.mp3`; *Game Experience Level Increased* (2062) → `mixkit-craft.mp3`. Downloaded via Mixkit's own download flow. Attribution appreciated: mixkit.co. See `assets/sfx/CREDITS.md`.
- **ElevenLabs SFX/voice** — `boss-roar.mp3`, `victory.mp3`, `wren-greeting.mp3` generated via ElevenLabs sound/TTS APIs.
- **Synth SFX** — mining/hit/UI/ambient sounds synthesized live with WebAudio (`src/audio.js`).

Not affiliated with Re-Logic. All art is procedural code; no Terraria assets, names, or music are used.

## Tech map

| File | What |
|---|---|
| `index.html` | DOM console UI: loading/press-start, title, HUD, crafting, pause, death/victory, touch controls |
| `src/main.js` | Three.js scene, instanced tile shader (computed light), physics, combat, boss, crafting, saves |
| `src/world.js` | Seeded worldgen (heightmap, caves, ores, ponds, trees), items & recipes |
| `src/art.js` | Procedural atlas/sprites/icons drawn on canvas (albedo only — light is computed) |
| `src/audio.js` | WebAudio synth SFX + ElevenLabs/Mixkit file playback with silent fallback |
| `DECISIONS.md` | Pixelcore frame spec & design pillars |
| `tools/shot.mjs` | Playwright QA: boots the game, drives it on PC + mobile, screenshots every state |

## Hosting (GitHub Pages)

Static site: served from repo root, Three.js vendored at `assets/vendor/`. Deploy workflow: `.github/workflows/pages.yml` (GitHub Actions → Pages artifact). Enable under **Settings → Pages → Source: GitHub Actions** after pushing. Note: GitHub Pages on a *private* repo requires a paid GitHub plan; on free accounts, flip the repo to public (one click, Settings → Danger Zone) and the workflow publishes it.

## Dev

```sh
npm i            # three + playwright-core (dev)
python3 -m http.server 8765
node tools/shot.mjs   # full QA pass (needs the cached Chromium path in the script)
```

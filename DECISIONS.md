# TERRAVEIN — design & frame spec (Pixelcore method, Three.js renderer)

Deliverable game
Anchor none

## The fantasy (one sentence)
You are a Vein-Digger who wakes in a living hollow world: chop, mine, build a lantern-lit
shelter before night, descend past copper into ember-deep caverns, craft ember gear,
summon and defeat the Umbral Warden — then the world is yours to keep building.

FRAME      480x270 internal art logic shown whole-number (Three.js OrthographicCamera, camera snapped to the pixel grid); desktop view ~27x15 tiles, mobile ~15x9. Smallest read: player 1.4 tiles tall (body floor), torch light pool.
OPENING VIEW  Title over the live world (camera slow-pan across spawn valley); first play view: spawn clearing, Wren beside you, trees, hills.
INPUT      Terraria Wiki (terraria.wiki.gg) = genre authority (2D sandbox: generate world, spawn w/ pickaxe/sword/axe, gather, build base, day/night, bosses). Reference video (-nXdtDgpPeE, frames t=00:22/01:08/01:45/02:54) = VFX authority (parallax hills + built bases; underground darkness w/ local light pools, pink magic trails, damage numbers; segmented boss arena; torch-sconce interiors). REA: inspects wiki (Cloudflare-walled in headless: 'Just a moment...', evidence ev_4f1130…) + later inspects this build. Dropped as accidents: Terraria sprites/music/names (all original).

PLANES     P0 sky (gradient + sun/moon + stars, unlit); P1 far hills silhouette (0.25 parallax, haze); P2 mid hills+trees (0.55 parallax); P3 play plane (tiles/entities, key light); P4 near vignette grass fringe (1.25 parallax, sparse). Underground: depth value bands.
SHAPES     Tile masses 16px cells from procedural canvas atlas (dirt/grass/stone/deepstone/sand/log/planks/leaves/copper/ember/brick/bench); trees, ponds, caves (worm tunnels + chambers), lava lakes deep. Edges broken by per-tile variant + grass fringe.
FORMS      Tiles flat-with-relief (top-light edge baked in albedo variants); pitched surface via heightmap silhouette; characters from body plans (player, slime, bat, zombie, eye, Warden golem) acting.
MATERIALS  Albedo-only whole ramp steps from atlas; repeating units: dirt speckle, stone courses, plank boards, leaf clusters. Light computed per tile in shader tint (sky by depth/time + torch/emissive pools); debug views: albedo/light/depth via ?view=.
LIGHT      Key: sun (azimuth following time-of-day, warms at dawn/dusk). Fill: depth ambient (underground falls to near-black). Lamps: placed torches (flicker, real pools landing on tiles), player lantern, ember ore/lava emissive. Air: haze colour by plane/time. Contact: darkness at depth grounds everything.
MOTION     Shared wind: clouds, leaf-fall, torch flame, grass sway, water shimmer sink on one phase driver. Player run/jump (2-frame + squash), slime hop-squash, bat wing sine, boss slam/telegraphs. Fixed-step 60Hz sim, whole-px rendering.
PALETTE    Earth ramps (soil umber→sand), leaf greens, copper, ember orange/cyan crystal accent (rare). Mixed ramps for torch pools (orange intermediate steps pre-mixed in lighting tint to avoid snap bands). <<256 colours.
FORMAT     Deliverable game (single-page, Three.js 0.187.0 vendored, no build step). BANNED: Terraria assets/names/music; Mixkit music (license bans games — SFX only); painted light; sprite-sheet pastes. QA: desktop + mobile screenshots, console-clean booted run, mine/place/craft/spawn-boss state checks via playwright-core.

## Pillars (senior pass over 'Terraria-like')
1. Surface loop in 90 seconds: chop → bench → shelter → first night survived.
2. Depth = progression: dirt → stone/copper → deepstone/ember → boss.
3. Light is the map: darkness you remove with torches IS the progress bar.
4. Boss is a build fight: arena platforms + lanterns matter, not just DPS.
5. Console surface: live-world title background, tactile buttons + hover SFX, press-start audio unlock, pause/settings/death/victory screens, gamepad, autosave.

## See / hear (from the reference)
- See: darkness pools, damage numbers, magic trails, boss telegraphs. - Hear: menu/day warm loop (ElevenLabs original), night tension loop, Mixkit game SFX (licensed), synth mining/UI (responsive), boss sting.

# DYSMANTLE map — save import

Fork of [OGMods/dysmantle-map](https://github.com/OGMods/dysmantle-map) that reads a `profile.save` and marks collected points of interest on the map.

Original map: [ogmods.github.io/dysmantle-map](https://ogmods.github.io/dysmantle-map/)

## Use it

1. Serve the folder (GitHub Pages, or `python -m http.server` locally).
2. Click **Import Save** and pick `profile.save`.
3. Collected markers hide. What is still missing stays on the map, with coordinates.

If `profile.save` is in this folder, a local server auto-imports it.

**Missing** lists uncollected tombs, chests, campfires, and other POIs. Click a row to fly there.

**Save Summary** shows collected counts by type.

Map tiles still load from the original OGMods host, so this repo does not ship the huge tile sets.

## What gets marked

The save stores object IDs (`PUIDs`) that match the map marker IDs. Import uses:

- completed objects (tombs finished, treasures dug, chests opened, bosses looted, …)
- lit campfires, listened radios, wishing wells, fished spots
- Underworld campfires and combat altars

Discovered-but-not-finished things stay missing (for example a tomb you found but did not complete).

Not every map icon exists in the save. Dog houses, some DLC markers, and a few quests may stay visible even if you did them.

Save location on Linux/Steam:

`~/.steam/steam/steamapps/compatdata/846770/pfx/drive_c/users/steamuser/AppData/Roaming/10tons/DYSMANTLE/save/`

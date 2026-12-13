# PokeRogue Gacha Rig

A personal Chrome extension for [PokéRogue](https://pokerogue.net) that picks the egg gacha result before the pull.
Each egg depends only on the random numbers at pull time, so while it's armed the rig tries random streams until an egg
matches your targets, undoing every failed try (egg list, pity, stats). The 10-egg and 25-egg guarantees still hold.

**Targets:** minimum tier, shiny (and variant), shinies you don't own, hidden ability, rare egg move, species you don't
own, perfect IVs, species names, and a time limit per pull. Also works on candy eggs (Use Candies), and has a friendship
gain multiplier.

## Install (Chrome, Edge, Brave, Arc)

1. Download this repo (**Code → Download ZIP**) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick the folder.
3. Reload pokerogue.net. The panel is bottom-left: set targets, arm it, then pull as usual. It's never armed after a reload.

To update: download again, replace the folder, and click ↻ on the extension's card.

## Use at your own risk

The server stores eggs without checking them, but the stats are visible to the devs. A flagged account could cost the
whole save.

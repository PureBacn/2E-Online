# 2E Online

**[Play now at purebacn.github.io/2E-Online](https://purebacn.github.io/2E-Online/)**

Play second-edition fantasy tabletop in the browser. Create characters, host a room, build maps from
ready-made or uploaded art, and run the game as gamemaster. It is a static site, so GitHub Pages can host all of it.

## Put it online

1. In the repository on GitHub, open **Settings > Pages** and set **Source** to **GitHub Actions**.
2. Push to `main`. The workflow runs the tests and publishes `site/`.

The site appears at `https://<your-username>.github.io/2E-Online/`. On a free GitHub plan the repository must be public.

## Run it locally

Needs Node 22 or newer. There is nothing to install.

    npm start      # http://localhost:3000/2E-Online/
    npm test

To try two people on one computer, open the host at `localhost:3000` and the player at `127.0.0.1:3000`.
Browsers keep separate storage for each.

## Maps

- **Save and reuse.** Draw maps from the home page, or use **Save to my maps** in a room. Rooms use a copy, so editing one never changes the other.
- **Layers.** Add cliffs or upper floors above the ground and tunnels below it, up to 12 layers. To connect two, place something from **Ways** (stairs, ladder, trapdoor), select it, and choose where it leads.
- **What players see.** Cliff tops are visible from below. Upper floors and tunnels are sent only to players who are on them.
- **Size.** Paint past an edge, or use the Maps tab, to grow a map up to 500 by 500 squares.
- **Highlight, plan and point.** Anyone can highlight squares, use **Plan** to show a move before making it, and see where others are pointing. None of these reveal hidden creatures or fogged squares.
- **Icons.** Select your token to upload an icon and set its shape and size.
- **Players.** Everyone who joins gets a token at the start square, and tokens follow when the gamemaster moves the group to another map.

## Running the game

In the **Party** tab, the gamemaster can give XP, Hero Points and any item, listed or made up. Everything goes straight onto the player's sheet, even if they are away. **Let players move anywhere** removes the need for stairs between layers.

## How it works

- **No server or accounts.** Characters, maps, rooms and uploads are saved in each person's browser. Use Export for backups and for moving to another device.
- **Rooms run in the host's browser.** Players connect to it directly over WebRTC, so a room is open only while its host has it open. The free public [PeerJS](https://peerjs.com) broker introduces the browsers to each other.
- **The host decides what players receive.** Hidden tokens, fogged squares, creature numbers and secret rolls are never sent to them. The exception is an uploaded background image, which is sent whole.
- Some strict networks block direct connections. Players on them may need another network.

| Path | What it holds |
| --- | --- |
| `site/shared/` | Rules math, dice, game data, starter maps and the room engine |
| `site/sheet.js` | The character sheet, in Build and Play modes |
| `site/room.js`, `site/map.js` | Room interface and map canvas |
| `site/net.js`, `site/store.js` | Connections and saved data |
| `tools/import-srd.mjs` | Rebuilds `srd.js` from open-licensed data |

See [NOTICE.md](NOTICE.md) for licenses. This is an unofficial fan project, not published or endorsed by Paizo.

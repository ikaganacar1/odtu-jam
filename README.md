# Mantar Kapışması 🍄

2–10 player browser game, played on phones in landscape (keyboard works too).

📄 **Oyunun Türkçe özeti: [OYUN.md](OYUN.md)** — kurallar, mantarlar, kontroller, ayarlar.

- Big round map; you only see the area around you. Everyone spawns on their own crate.
- Mushrooms pop up at random places and times (scarce on purpose — stealing pays off).
- You carry **one** mushroom on your back. Bring it to your crate — or deliberately drop it into someone else's.
- Steal from other players' crates, or hit a carrier **3 times** to snatch their mushroom.
- First to have **5** mushrooms in their crate wins (after 3 min: most mushrooms wins).
- Every mushroom has a side effect that hits **whoever picks it up** (ground, crate or snatch):
  Hızlı (speed), Ağır (slow), Ters (reversed controls), Kör (blind), Hayalet (invisible to others), Sarhoş (wobbly walk).
- One action button: pick up / drop / deposit / give / hit / steal, depending on where you stand.
- Screen shake, hit flashes and particles for impact.

All tunables (map size, crate positions, spawn rates, effect durations…) are in `shared/constants.js`.
Effects are applied in `server/game.js` (`tick`) and drawn in `client/main.js`.

---

Built on a browser-based multiplayer game skeleton. Server-authoritative: clients send input, the server simulates and broadcasts state at a fixed tick rate. No game assets or game logic — just the plumbing.

## Run

```bash
npm install
npm run dev        # http://localhost:3000 (restarts on server changes)
```

Run `npm test` for server message validation and round lifecycle regression tests.

Open several browser tabs to test multiplayer. Everyone presses **Ready** → countdown → round starts.

## Deploy (Docker, remote server)

The compose file publishes the game on port **25566** (container listens on 3000).

```bash
git clone https://github.com/ikaganacar1/odtu-jam.git
cd odtu-jam
docker compose up -d --build
```

Play at `http://<server-ip>:25566`. Update after new commits:

```bash
git pull && docker compose up -d --build
```

Logs: `docker compose logs -f` · Stop: `docker compose down`

To use a different public port, change the left side of `"25566:3000"` in `docker-compose.yml`.

## Layout

| Path | What |
| --- | --- |
| `server/index.js` | Express static server + Socket.IO event routing |
| `server/lobby.js` | Players before a round: names, ready state, countdown |
| `server/game.js` | One round: tick loop, input handling, state broadcast, end. **Your game rules go here.** |
| `shared/constants.js` | Constants used by both server and client |
| `client/main.js` | Canvas client: lobby, rendering (no image assets), touch joystick + action button, scoreboard |
| `client/network/socket.js` | Socket.IO wrapper (`network.on/emit`), handles sub-path deploys |

## Socket events

Client → server: `join {name}`, `name:update {name}`, `ready {ready}`, `input {angle, moving}`, `action`

Server → client: `lobby:update {players}`, `lobby:countdown {seconds}`, `lobby:full`, `game:start state`, `game:spectate state`, `game:state state`, `game:event {kind: hit|snatch|steal|deposit|left, ...}`, `game:end {reason, winnerId, winnerName, scores}`

## Config

- `PORT` (default 3000)
- `APP_BASE_PATH` — serve under a sub-path, e.g. `/mygame`, behind a reverse proxy

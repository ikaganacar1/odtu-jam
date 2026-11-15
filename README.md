## MushRush

The separate MushRush game runs at `/mushrush/` on the same host and port. The classic game remains at `/`. Each has its own lobby and match server. See [MushRush setup](mushrush/README.md).

# Mantar Kapışması 🍄

2–10 player browser game, played on phones in landscape (keyboard works too).

📄 **Oyunun Türkçe özeti: [OYUN.md](OYUN.md)** — kurallar, mantarlar, kontroller, ayarlar.

- Big round map with a follow camera, bushes to hide in, mud that slows you, and a central hotspot where mushrooms drop more often (with a countdown).
- **Team mode** by default (pick red/blue/auto in the lobby, shared crates) or free-for-all (2–10). Lobby spectators can watch.
- In team mode at most `2 × win − 1` mushrooms exist at once (13 when 7 wins); after that only stealing moves them.
- You carry **one** mushroom. Bring it to your crate — or deliberately drop it into someone else's.
- Steal from undefended enemy crates (standing on your crate defends it).
- Hit a carrier **3 times** to snatch their mushroom: each hit hooks them toward you, the counter decays 1/s, the victim is stunned.
- Empty-handed **dash**: ram an enemy to stun and knock them back (defenders fly out of their crate); ramming a carrier counts as one tackle hit.
- Lobby admins: names `ika` / `ika1` / `ika2` + the admin password (`ADMIN_PASSWORD`, default `mandalina`) can kick players and move them to/from spectators.
- Admin settings panel (duration, win counts, spawn rate, rot time, dash cooldown, tackle hits) for the next round.
- Ground mushrooms rot after 20 s (configurable). Per-device profile (games, wins, rank tag in the lobby).
- Rejoin: a dropped player gets their spot back within 30 s (per-tab token).
- Mushroom side effects last **while you carry it**: Hızlı (speed), Ağır (slow), Ters (reversed controls), Kör (blind), Hayalet (invisible), Sarhoş (wobbly).
- Last 30 s: mushroom rain. Leader crown, automatic emotes, screen shake, end-of-round awards and stats.
- Auto fullscreen on first tap (Android) and an installable manifest (iOS: Add to Home Screen).

All tunables (map size, crate positions, spawn rates, effect strengths…) are in `shared/constants.js`.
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
| `shared/movement.js` | Shared movement step for the server and local prediction |
| `client/main.js` | Canvas client: lobby, rendering (no image assets), touch joystick + action button, scoreboard |
| `client/network/socket.js` | Socket.IO wrapper (`network.on/emit`), handles sub-path deploys |
| `client/network/motion.js` | Local prediction/reconciliation and remote snapshot interpolation |

## Socket events

Client → server: `join {name, token}`, `name:update {name}`, `ready {ready}`, `mode:set {mode}`, `team:set {team}`, `spectate:set {spectator}`, `admin:login {password}`, `admin:kick {id}`, `admin:spectate {id, spectator}`, `admin:setting {key, value}`, `profile:update {profile}`, `input {angle, moving}`, `action`, `dash`

The current client batches 60 Hz movement commands as `input {roundId, commands: [{seq, angle, moving}], intent: {angle, moving}}` at 20 batches/second, with additional immediate flushes for key changes and actions. The server grants movement time from its own clock and returns `roundId`, `serverTime` and each player's applied `inputSeq` in snapshots. Legacy `{angle, moving}` input remains supported until a socket starts using prediction in that round. Current clients attach `{roundId, inputSeq}` to `action` and `{roundId}` to `dash`. Actions run after their movement sequence; at most one action waits per player, for up to 500 ms. Legacy calls without a payload are accepted.

Our player is predicted locally and reconciled with acknowledged input. Other players use a 100 ms snapshot buffer for both position and player state. Dash uses elapsed server time, independently of the number of walking commands; its last partial step is included. Picking up a mushroom stops a dash. Prediction pauses after 500 ms without a snapshot; input and snapshot histories are bounded. Dash acceptance, hits, scores and items stay authoritative on the server. These techniques reduce ordinary network delay; they cannot hide a seconds-long outage.

Server → client: `lobby:update {players, mode, minPlayers}`, `lobby:countdown {seconds}`, `lobby:full`, `lobby:kicked`, `admin:login {ok}`, `game:start state`, `game:spectate state`, `game:rejoin state`, `game:state state`, `game:event {kind: hit|snatch|steal|deposit|pickup|dashHit|rush|hot|rot|away|back|left, ...}`, `game:end {reason, mode, winnerSide, winnerName, winnerIds, scores, stats, awards}`

## Config

- `PORT` (default 3000)
- `ADMIN_PASSWORD` — lobby admin password (default `mandalina`)
- `APP_BASE_PATH` — serve under a sub-path, e.g. `/mygame`, behind a reverse proxy

# Multiplayer Game Template

Browser-based multiplayer game skeleton. Server-authoritative: clients send input, the server simulates and broadcasts state at a fixed tick rate. No game assets or game logic — just the plumbing.

## Run

```bash
npm install
npm run dev        # http://localhost:3000 (restarts on server changes)
```

Docker: `docker compose up -d --build`

Open several browser tabs to test multiplayer. Everyone presses **Ready** → countdown → round starts.

## Layout

| Path | What |
| --- | --- |
| `server/index.js` | Express static server + Socket.IO event routing |
| `server/lobby.js` | Players before a round: names, ready state, countdown |
| `server/game.js` | One round: tick loop, input handling, state broadcast, end. **Your game rules go here.** |
| `shared/constants.js` | Constants used by both server and client |
| `client/` | Placeholder client (plain canvas, circles). Swap in Phaser/Pixi/etc. |
| `client/network/socket.js` | Socket.IO wrapper (`network.on/emit`), handles sub-path deploys |

## Socket events

Client → server: `join {name}`, `name:update {name}`, `ready {ready}`, `input {angle, moving}`

Server → client: `lobby:update {players}`, `lobby:countdown {seconds}`, `lobby:full`, `game:start state`, `game:spectate state`, `game:state state`, `game:end result`

## Config

- `PORT` (default 3000)
- `APP_BASE_PATH` — serve under a sub-path, e.g. `/mygame`, behind a reverse proxy

# MotionPlay

MotionPlay turns a laptop into a sports console and a phone into a wireless motion controller. Pick a game on the laptop, scan the QR code, and swing the phone like a racket or bat. Nothing is installed on the phone.

Four games, each with its own 3D venue, rules and AI:

| Game | Venue | Match |
| --- | --- | --- |
| Badminton | Indoor arena | Rally scoring to 11, win by 2 (cap 15) |
| Table Tennis | First-person competition hall | To 11, win by 2, serve every 2 points |
| Tennis | Grass centre court | 15/30/40/deuce, first to 3 games |
| Cricket | Floodlit stadium with 11 fielders | 2 overs, 3 wickets; versus swaps innings |

Every game plays **Solo vs CPU** (one phone) or **2 Players** (two phones, one QR code each).

## Architecture

```text
apps/web                    Next.js lobby, game screen (Three.js), phone controller page
  games/engine/rally.ts     Shared badminton/tennis match engine (rules, AI, scoring)
  games/engine/aim.ts       Shot solver: picks a landing spot and solves the launch under each game's physics
  games/engine/three/       Shared 3D toolkit: stage, athletes, crowd, ball trail, effects
  games/<game>/             Per-game physics, match logic and view
  games/runtime/            One lazily loaded runtime per game
apps/server                 Express + Socket.IO room server (two controller seats per room)
packages/shared             Event names, payload types, catalog, constants
packages/controller-engine  Phone motion pipeline: orientation → pose, swing detection
```

```text
phone sensors (60 Hz)
  -> rotation matrix pose (no Euler wrap/gimbal glitches), One-Euro smoothing
  -> swing recognised at its peak (forehand / backhand / smash / flick)
  -> Socket.IO: state (volatile, unbuffered) + gestures (reliable)
  -> server stamps each message with the sender's seat (1 or 2) and relays it
  -> laptop routes it into that player's own input store
  -> fixed 60 Hz simulation: contact → shot aimed at a spot in the court → physics → rules → score
  -> HOST_FEEDBACK → server → only that player's phone vibrates (hit, point, wicket, boundary)
```

Seats are assigned by the server, never claimed by the phone, so Player 2's swings can never be applied to Player 1, and points are always credited to the side that earned them.

## Requirements

- Node.js 20 or newer
- npm 10 or newer
- A laptop and a phone on the same Wi-Fi for real pairing

## Installation

```bash
npm install
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Builds the shared package, then runs the server and the website together |
| `npm run build` | Production build of shared, server, and web |
| `npm run start` | Runs the production server and website |
| `npm run test` | Rules, scoring attribution, motion pipeline, rooms/seats and Socket.IO tests |
| `npx tsx e2e/flow.e2e.ts` (in `apps/web`) | End-to-end: two phones → server → game engine → scoring → haptics, for all four games |
| `node e2e/preview/build.mjs` (in `apps/web`) | Builds `e2e/preview/preview.html#<game>`, a standalone 3D scene preview with scripted players |
| `npm run typecheck` | TypeScript across all packages |
| `npm run lint` | Next.js ESLint plus TypeScript checks |

## Environment

Copy the examples if you want to override the defaults. The app runs locally without either file.

`apps/server/.env.example`

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | Socket and HTTP API port |
| `HOST` | `0.0.0.0` | Bind address. `0.0.0.0` is required for a phone on the LAN |
| `CORS_ORIGIN` | `*` | Use a comma-separated origin list in production |
| `ROOM_TTL_MS` | `900000` | Room lifetime since the last activity |
| `HOST_GRACE_MS` | `60000` | How long a room waits for the laptop to reconnect |
| `CONTROLLER_GRACE_MS` | `15000` | How long a room keeps a phone's seat after a drop |
| `DISCONNECT_GRACE_MS` | `1500` | Delay before a dropped socket gives up its seat |
| `TLS_KEY_PATH` / `TLS_CERT_PATH` | unset | Optional HTTPS for the socket server |

`apps/web/.env.example`

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SOCKET_URL` | Absolute socket origin. Example: `https://play.example.com` |
| `NEXT_PUBLIC_SOCKET_PORT` | Used only when `NEXT_PUBLIC_SOCKET_URL` is empty. Default `4000` |
| `NEXT_PUBLIC_PUBLIC_ORIGIN` | Origin encoded in the QR code. Set this in production. Do not use `localhost` there |

When `NEXT_PUBLIC_PUBLIC_ORIGIN` is empty, a page opened at `http://192.168.1.20:3000` puts that origin in the QR code. A page opened at `localhost` asks the server for a LAN address and encodes that instead, because a phone cannot open the laptop's `localhost`.

## Local development

```bash
npm run dev
```

- Website: `http://localhost:3000`
- Server health: `http://localhost:4000/health`

Open the website, choose **Start game**, and use **Practice with keyboard** to play immediately. Left and right arrows, or A and D, move the near racket. Space pauses. R restarts.

## LAN testing and QR pairing

1. Run `npm run dev`.
2. On the laptop, open the site through the LAN address printed by the server, or stay on localhost and let the lobby rewrite the QR target.
3. Both devices must be on the same Wi-Fi. Guest networks that isolate clients will fail.
4. Allow incoming connections on ports **3000** and **4000** if the operating system asks.
5. Start a game. Scan the QR code with the phone camera.
6. The phone opens `/controller/<roomId>`.
7. When the laptop says **Controller connected**, start the match.

The controller link is also printed under the code. Open it manually on another device if the camera cannot scan.

A second phone that scans the same code is rejected while the first controller is connected or still inside its reconnect window. Refreshing the controller page keeps the same seat through a session token stored in `sessionStorage`. Closing the laptop room, waiting for the room to expire, or scanning an old code shows an explicit error instead of a blank page.

## Motion permissions

Motion is requested from a button tap. It is not assumed.

- iPhone: the page calls `DeviceOrientationEvent.requestPermission()` from that tap. If it is denied, use Settings → Safari → Motion & Orientation Access, or the drag pad.
- The first reading becomes the center. **Set center** captures a new neutral grip.
- Tilt is `currentGamma - baselineGamma`, scaled by the sensitivity slider, smoothed, and clamped to `-1..1`.
- Samples are sent at about 30–60 Hz, with a heartbeat so a still phone does not look disconnected.
- The drag pad stays available. While a finger is down, it overrides motion.

Phone motion sensors require a secure context. `http://192.168.x.x:3000` is not one, so iOS and current Chrome will not provide tilt on a plain LAN URL. The drag pad still plays the full game over HTTP.

For a real motion test on a local network, serve both the website and the socket server over HTTPS with a certificate the phone trusts (for example [mkcert](https://github.com/FiloSottile/mkcert)):

1. Generate a cert that includes the laptop's LAN IP.
2. Set `TLS_KEY_PATH` and `TLS_CERT_PATH` for the server.
3. Run the website with `next dev --experimental-https` and a trusted certificate, or put both behind one HTTPS reverse proxy.
4. Set `NEXT_PUBLIC_PUBLIC_ORIGIN` and `NEXT_PUBLIC_SOCKET_URL` to that HTTPS origin.

`localhost` on the phone is the phone itself, not the laptop.

This repository implements the motion pipeline. It has not been verified here on a physical phone browser. Confirm tilt on a real device before treating motion as done.

## Keyboard practice

Every game also plays on the laptop keyboard (the phone wins while it is sending input).

| | Solo | 2 Players — P1 | 2 Players — P2 |
| --- | --- | --- | --- |
| Move | Arrows / WASD | WASD | Arrows |
| Forehand / backhand | J / K | F / G | , / . |
| Smash (cricket: loft) | L | T | / |
| Drop / flick | U | V | M |
| Serve / bowl / start | Space | Space | Enter |

P pauses, R restarts (solo).

## Deployment

Rooms are in memory. A process restart clears them. Plan for one Node process until a shared store exists.

1. Set `NEXT_PUBLIC_PUBLIC_ORIGIN` to the public site origin, for example `https://play.example.com`.
2. Set `NEXT_PUBLIC_SOCKET_URL` to the public socket origin. If a reverse proxy serves both on one host, this can be the same origin.
3. Set `CORS_ORIGIN` to the website origin.
4. Terminate TLS in front of both processes. Phone motion will not work over plain HTTP on the public internet.
5. Build and start:

```bash
npm run build
npm run start
```

The website listens on port 3000 and the server on port 4000. A proxy can route `/socket.io` and `/health` to the server and everything else to Next.js. Point `NEXT_PUBLIC_SOCKET_URL` at the public origin the browser should use, not an internal port.

Example proxy shape:

```text
https://play.example.com/            -> 127.0.0.1:3000
https://play.example.com/socket.io/  -> 127.0.0.1:4000
https://play.example.com/health      -> 127.0.0.1:4000
https://play.example.com/rooms/      -> 127.0.0.1:4000
https://play.example.com/network     -> 127.0.0.1:4000
```

`GET /health` returns `{ "ok": true }`.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| Lobby says server offline | `npm run dev` is running and port 4000 is free |
| Phone cannot open the QR link | The code must not contain `localhost`. Use the LAN URL and allow ports 3000 and 4000 |
| Phone opens the page but never connects | The socket URL host must be reachable. It follows the page hostname and port 4000 unless `NEXT_PUBLIC_SOCKET_URL` is set |
| Motion button does nothing useful | The page must be HTTPS (or localhost). Use the drag pad on HTTP LAN |
| iPhone never prompts | The prompt only runs from the button tap, and only in Safari on a secure page |
| Second phone is rejected | One controller per room. Close the first controller or wait for it to disconnect |
| Old QR shows an error | The room expired or the laptop closed it. Start a new game |
| Refreshing the laptop resets the score | The simulation runs on the laptop. The controller reconnects; the rally starts again |
| Racket sticks after the phone locks | It should release toward center after about a second without input. If the page is still heartbeating, the last position is intentional |

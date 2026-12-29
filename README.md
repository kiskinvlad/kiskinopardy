# Quiz Board

A Jeopardy-style party quiz for up to 10 players + 1 admin. TypeScript everywhere:
Fastify + Socket.IO + SQLite (built into Node 24) on the server, React + Vite on the client.
English and Ukrainian UI.

## Run it on game night

Requires Node.js 22.5+ (24 recommended).

```powershell
npm install
npm run build
npm start
```

The server prints its addresses, e.g. `http://192.168.1.20:3000`. Phones must be on the same Wi-Fi.

Optional environment variables: `PORT` (default 3000), `ADMIN_PASSWORD` (protects edit mode and
game creation), `DATA_DIR` (default `./data`: SQLite database and uploaded media).

For development with hot reload: `npm run dev` (open the printed Vite URL on port 5173).
`npm run test:e2e` plays a scripted game against a running server to check the rules.

## Devices

| Device | URL | Role |
| --- | --- | --- |
| Laptop on TV/projector | `/host` then `/screen/<code>` | Board, QR code, card zoom, answers, winner |
| Admin's phone | `/control/<code>#token` (QR on the setup page) | Sees answers, Correct / Incorrect, next turn, score fixes |
| Players' phones | `/join/<code>` (QR on the screen) | Name + color, pick cards, green BUZZ button |

## Game rules as implemented

1. Turns go in join order, starting from the player the admin picked (or a random one).
2. The current player taps a card; it zooms on their phone and on the big screen.
3. The admin reads it and presses **Question read — start timer**: the player has N seconds (default 10).
4. Correct → player gets the card's points, the answer is revealed.
5. Incorrect (points subtracted if enabled) or time out (no penalty) → the green BUZZ button opens for
   everyone else for N seconds. First to press answers; wrong → subtract (if enabled) and the buzzer
   reopens for the remaining players. Nobody presses in time → no points, answer revealed.
6. Admin presses **Done — next turn**; the card is closed and the turn passes to the next player.
7. When every card is done (or the admin ends the game) the winner(s) and final scores are shown.

Players who lose connection rejoin automatically (their phone keeps a token).

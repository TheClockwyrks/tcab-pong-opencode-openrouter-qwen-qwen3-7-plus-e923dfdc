# Carom

A neon top-down paddle duel that runs entirely in the browser. Two paddles face each other across a dark field; a ball ricochets between them, off the top and bottom walls, and off a pair of fixed obstacles in the middle of the field. The signature **spin** mechanic lets you curve the ball's flight by moving your paddle at the moment of contact.

## Install

```bash
npm ci
```

## Development

```bash
npm run dev
```

This builds the game and serves it locally. Open your browser to the address shown in the terminal.

## Production Build

```bash
npm run build
```

Outputs a static site to `dist/` with `index.html` at the root. Serve `dist/` with any static file server.

## Controls

| Action | Keys |
|--------|------|
| Menu navigation | `↑`/`↓` or `W`/`S` |
| Confirm / Select | `Enter` or `Space` |
| Back | `Esc` |
| Move paddle (P1) | `W`/`S` or `↑`/`↓` |
| Move paddle (P2, Versus) | `↑`/`↓` |
| Pause | `Esc` or `P` |

## Modes

- **Solo** — Play against the AI opponent.
- **Versus** — Two players share the keyboard.

## How It Works

First to 11 points wins (must lead by 2). The ball curves based on paddle spin — move your paddle as you hit the ball to shape its path around the obstacles. Wall and obstacle bounces preserve speed; only paddle hits change speed (×1.04, capped at 980 px/s).

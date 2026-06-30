// Carom — Neon Paddle Duel
// Single-file TypeScript game implementation

// ─── Constants ──────────────────────────────────────────────────────────────

const W = 1280;
const H = 720;
const FIXED_DT = 1 / 120; // 120 Hz physics

// Colors
const C_BG = '#0b0e14';
const C_P1 = '#3ae7c4';
const C_P2 = '#ff5c8a';
const C_BALL = '#f2f5f7';
const C_OBS = '#ffb454';
const C_NET = '#243044';
const C_TEXT = '#e6edf3';
const C_TEXT2 = '#8a94a6';

// Paddle
const PADDLE_W = 16;
const PADDLE_H = 110;
const PADDLE_SPEED = 720;
const P1_X = 48; // left edge of paddle
const P2_X = 1216;

// Ball
const BALL_R = 11;
const SERVE_SPEED = 520;
const SPEED_MULT = 1.04;
const SPEED_CAP = 980;

// Obstacles
const OBS_W = 20;
const OBS_H = 140;
const OBS_A = { x: 480, y: 150, w: 20, h: 140 }; // x in [480,500], y in [150,290]
const OBS_B = { x: 780, y: 430, w: 20, h: 140 }; // x in [780,800], y in [430,570]

// Spin
const SPIN_FACTOR = 0.85;
const SPIN_CLAMP = 900;
const SPIN_HALF_LIFE = 0.8;

// AI
const AI_SPEED = 400;
const AI_DEADZONE = 18;
const AI_REACT_DELAY = 0.2;

// Win
const WIN_SCORE = 11;
const WIN_LEAD = 2;

// ─── Types ───────────────────────────────────────────────────────────────────

type GameState = 'title' | 'howto' | 'playing' | 'countdown' | 'paused' | 'matchover';
type GameMode = 'solo' | 'versus';

interface Paddle {
  x: number;
  y: number; // center y
  vy: number;
}

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  trail: { x: number; y: number; age: number }[];
}

interface Game {
  state: GameState;
  mode: GameMode;
  p1: Paddle;
  p2: Paddle;
  ball: Ball;
  score1: number;
  score2: number;
  menuIndex: number;
  menuItems: string[];
  countdownTimer: number;
  countdownTarget: number; // 0 = toward p1, 1 = toward p2
  howtoIndex: number;
  matchOverWinner: number;
  muted: boolean;
}

// ─── Audio ───────────────────────────────────────────────────────────────────

let audioCtx: AudioContext | null = null;

function ensureAudio() {
  if (!audioCtx) {
    audioCtx = new AudioContext();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

function playTone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.08) {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(vol, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + dur);
}

function sndPaddle() { playTone(440, 0.06, 'square', 0.06); }
function sndWall() { playTone(220, 0.04, 'triangle', 0.04); }
function sndScore() { playTone(330, 0.15, 'sine', 0.08); setTimeout(() => playTone(440, 0.15, 'sine', 0.08), 100); }
function sndMenu() { playTone(660, 0.03, 'sine', 0.04); }

// ─── Input ───────────────────────────────────────────────────────────────────

const keys: Record<string, boolean> = {};
const justPressed: Record<string, boolean> = {};

window.addEventListener('keydown', (e) => {
  if (!keys[e.code]) {
    justPressed[e.code] = true;
  }
  keys[e.code] = true;
  e.preventDefault();
});

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  e.preventDefault();
});

function consumePress(code: string) {
  if (justPressed[code]) {
    justPressed[code] = false;
    return true;
  }
  return false;
}

function clearJustPressed() {
  for (const k of Object.keys(justPressed)) {
    justPressed[k] = false;
  }
}

// ─── Canvas Setup ────────────────────────────────────────────────────────────

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

function resizeCanvas() {
  const ratio = W / H;
  let cw = window.innerWidth;
  let ch = window.innerHeight;
  if (cw / ch > ratio) {
    cw = ch * ratio;
  } else {
    ch = cw / ratio;
  }
  canvas.width = W;
  canvas.height = H;
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ─── Game Init ───────────────────────────────────────────────────────────────

function createPaddle(x: number): Paddle {
  return { x, y: H / 2, vy: 0 };
}

function createBall(): Ball {
  return { x: W / 2, y: H / 2, vx: 0, vy: 0, spin: 0, trail: [] };
}

function resetMatch(g: Game) {
  g.score1 = 0;
  g.score2 = 0;
  g.p1 = createPaddle(P1_X);
  g.p2 = createPaddle(P2_X);
  g.ball = createBall();
  g.countdownTimer = 1.0;
  g.countdownTarget = 0; // first serve toward p1
}

function createGame(): Game {
  return {
    state: 'title',
    mode: 'solo',
    p1: createPaddle(P1_X),
    p2: createPaddle(P2_X),
    ball: createBall(),
    score1: 0,
    score2: 0,
    menuIndex: 0,
    menuItems: ['SOLO', 'VERSUS', 'HOW TO PLAY'],
    countdownTimer: 1.0,
    countdownTarget: 0,
    howtoIndex: 0,
    matchOverWinner: 0,
    muted: false,
  };
}

const game = createGame();

// ─── Helpers ─────────────────────────────────────────────────────────────────

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function degToRad(d: number) { return d * Math.PI / 180; }

// ─── Serve ───────────────────────────────────────────────────────────────────

function serveBall(g: Game) {
  const angle = (Math.random() * 60 - 30) * Math.PI / 180; // +/-30 deg
  const vy = Math.sin(angle) * SERVE_SPEED * 0.3; // small vertical component
  const dir = g.countdownTarget === 0 ? -1 : 1; // toward the target
  g.ball.x = W / 2;
  g.ball.y = H / 2;
  g.ball.vx = dir * Math.cos(angle) * SERVE_SPEED;
  g.ball.vy = vy;
  g.ball.spin = 0;
  g.ball.trail = [];
}

// ─── Collision ───────────────────────────────────────────────────────────────

function circleRectCollision(
  cx: number, cy: number, cr: number,
  rx: number, ry: number, rw: number, rh: number
): { hit: boolean; nx: number; ny: number; overlap: number } {
  const closestX = clamp(cx, rx, rx + rw);
  const closestY = clamp(cy, ry, ry + rh);
  const dx = cx - closestX;
  const dy = cy - closestY;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist < cr) {
    if (dist === 0) {
      // ball center is inside rect
      return { hit: true, nx: 0, ny: -1, overlap: cr };
    }
    return { hit: true, nx: dx / dist, ny: dy / dist, overlap: cr - dist };
  }
  return { hit: false, nx: 0, ny: 0, overlap: 0 };
}

// ── Physics Step ────────────────────────────────────────────────────────────

function physicsStep(g: Game, dt: number) {
  const ball = g.ball;

  // Apply spin acceleration (perpendicular to velocity)
  if (Math.abs(ball.spin) > 0.1) {
    const speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
    if (speed > 0) {
      // Perpendicular direction
      const px = -ball.vy / speed;
      const py = ball.vx / speed;
      ball.vx += px * ball.spin * dt;
      ball.vy += py * ball.spin * dt;
    }
    // Decay spin
    ball.spin *= Math.pow(0.5, dt / SPIN_HALF_LIFE);
    if (Math.abs(ball.spin) < 0.5) ball.spin = 0;
  }

  // Advance position
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  // Store trail
  ball.trail.push({ x: ball.x, y: ball.y, age: 0 });
  // Age trail points
  for (let i = ball.trail.length - 1; i >= 0; i--) {
    ball.trail[i].age += dt;
    if (ball.trail[i].age > 0.15) {
      ball.trail.splice(i, 1);
    }
  }

  // Top/bottom wall collision
  if (ball.y - BALL_R < 0) {
    ball.y = BALL_R;
    ball.vy = Math.abs(ball.vy);
    if (!g.muted) sndWall();
  }
  if (ball.y + BALL_R > H) {
    ball.y = H - BALL_R;
    ball.vy = -Math.abs(ball.vy);
    if (!g.muted) sndWall();
  }

  // Obstacle collision
  for (const obs of [OBS_A, OBS_B]) {
    const col = circleRectCollision(ball.x, ball.y, BALL_R, obs.x, obs.y, obs.w, obs.h);
    if (col.hit) {
      // Push out
      ball.x += col.nx * col.overlap;
      ball.y += col.ny * col.overlap;
      // Reflect: determine which face was hit
      if (Math.abs(col.nx) > Math.abs(col.ny)) {
        ball.vx = -ball.vx;
      } else {
        ball.vy = -ball.vy;
      }
      if (!g.muted) sndWall();
    }
  }

  // Paddle collision - P1 (left)
  const p1Left = g.p1.x;
  const p1Right = g.p1.x + PADDLE_W;
  const p1Top = g.p1.y - PADDLE_H / 2;
  const p1Bottom = g.p1.y + PADDLE_H / 2;

  const col1 = circleRectCollision(ball.x, ball.y, BALL_R, p1Left, p1Top, PADDLE_W, PADDLE_H);
  if (col1.hit && ball.vx < 0) {
    handlePaddleHit(g, g.p1, 1);
  }

  // Paddle collision - P2 (right)
  const p2Left = g.p2.x;
  const p2Right = g.p2.x + PADDLE_W;
  const p2Top = g.p2.y - PADDLE_H / 2;
  const p2Bottom = g.p2.y + PADDLE_H / 2;

  const col2 = circleRectCollision(ball.x, ball.y, BALL_R, p2Left, p2Top, PADDLE_W, PADDLE_H);
  if (col2.hit && ball.vx > 0) {
    handlePaddleHit(g, g.p2, -1);
  }

  // Goal detection
  if (ball.x < -BALL_R * 2) {
    // P2 scores
    g.score2++;
    if (!g.muted) sndScore();
    checkWin(g);
    if (g.state === 'playing') {
      g.countdownTarget = 0; // serve toward p1 (who was scored on)
      g.countdownTimer = 1.0;
      g.state = 'countdown';
    }
  }
  if (ball.x > W + BALL_R * 2) {
    // P1 scores
    g.score1++;
    if (!g.muted) sndScore();
    checkWin(g);
    if (g.state === 'playing') {
      g.countdownTarget = 1; // serve toward p2
      g.countdownTimer = 1.0;
      g.state = 'countdown';
    }
  }
}

function handlePaddleHit(g: Game, paddle: Paddle, dir: number) {
  const ball = g.ball;
  const offset = clamp((ball.y - paddle.y) / 55, -1, 1);
  const theta = offset * degToRad(55);

  let speed = Math.sqrt(ball.vx * ball.vx + ball.vy * ball.vy);
  speed = Math.min(speed * SPEED_MULT, SPEED_CAP);

  ball.vx = dir * speed * Math.cos(theta);
  ball.vy = speed * Math.sin(theta);

  // Spin from paddle motion
  ball.spin += paddle.vy * SPIN_FACTOR;
  ball.spin = clamp(ball.spin, -SPIN_CLAMP, SPIN_CLAMP);

  // Push ball out of paddle
  if (dir > 0) {
    ball.x = paddle.x + PADDLE_W + BALL_R + 1;
  } else {
    ball.x = paddle.x - BALL_R - 1;
  }

  if (!g.muted) sndPaddle();
}

function checkWin(g: Game) {
  if (g.score1 >= WIN_SCORE && g.score1 - g.score2 >= WIN_LEAD) {
    g.matchOverWinner = 1;
    g.state = 'matchover';
  } else if (g.score2 >= WIN_SCORE && g.score2 - g.score1 >= WIN_LEAD) {
    g.matchOverWinner = 2;
    g.state = 'matchover';
  }
}

// ─── AI ──────────────────────────────────────────────────────────────────────

let aiLastReactTime = 0;
let aiTargetY = H / 2;

function updateAI(g: Game, dt: number) {
  const ball = g.ball;
  const now = performance.now() / 1000;

  if (ball.vx > 0) {
    // Ball moving toward AI
    if (now - aiLastReactTime > AI_REACT_DELAY) {
      aiTargetY = ball.y;
      aiLastReactTime = now;
    }
  } else {
    // Ball moving away, ease back to center
    aiTargetY = H / 2;
  }

  const diff = aiTargetY - g.p2.y;
  if (Math.abs(diff) > AI_DEADZONE) {
    const moveDir = diff > 0 ? 1 : -1;
    g.p2.vy = moveDir * AI_SPEED;
    g.p2.y += g.p2.vy * dt;
  } else {
    g.p2.vy = 0;
  }

  g.p2.y = clamp(g.p2.y, PADDLE_H / 2, H - PADDLE_H / 2);
}

// ─── Paddle Movement ─────────────────────────────────────────────────────────

function updatePaddles(g: Game, dt: number) {
  // Player 1
  g.p1.vy = 0;
  if (keys['KeyW'] || keys['ArrowUp']) {
    g.p1.vy = -PADDLE_SPEED;
  } else if (keys['KeyS'] || keys['ArrowDown']) {
    g.p1.vy = PADDLE_SPEED;
  }
  g.p1.y += g.p1.vy * dt;
  g.p1.y = clamp(g.p1.y, PADDLE_H / 2, H - PADDLE_H / 2);

  // Player 2 (only in versus mode)
  if (g.mode === 'versus') {
    g.p2.vy = 0;
    if (keys['ArrowUp']) {
      g.p2.vy = -PADDLE_SPEED;
    } else if (keys['ArrowDown']) {
      g.p2.vy = PADDLE_SPEED;
    }
    g.p2.y += g.p2.vy * dt;
    g.p2.y = clamp(g.p2.y, PADDLE_H / 2, H - PADDLE_H / 2);
  }
}

// ─── State Updates ───────────────────────────────────────────────────────────

function updateTitle(g: Game) {
  if (consumePress('ArrowUp') || consumePress('KeyW')) {
    g.menuIndex = (g.menuIndex - 1 + g.menuItems.length) % g.menuItems.length;
    if (!g.muted) sndMenu();
  }
  if (consumePress('ArrowDown') || consumePress('KeyS')) {
    g.menuIndex = (g.menuIndex + 1) % g.menuItems.length;
    if (!g.muted) sndMenu();
  }
  if (consumePress('Enter') || consumePress('Space')) {
    ensureAudio();
    const sel = g.menuItems[g.menuIndex];
    if (sel === 'SOLO') {
      g.mode = 'solo';
      resetMatch(g);
      g.state = 'countdown';
    } else if (sel === 'VERSUS') {
      g.mode = 'versus';
      resetMatch(g);
      g.state = 'countdown';
    } else if (sel === 'HOW TO PLAY') {
      g.state = 'howto';
    }
  }
}

function updateHowTo(g: Game) {
  if (consumePress('Escape') || consumePress('Enter') || consumePress('Space')) {
    g.state = 'title';
  }
}

function updatePlaying(g: Game, dt: number) {
  updatePaddles(g, dt);
  if (g.mode === 'solo') {
    updateAI(g, dt);
  }
  physicsStep(g, dt);

  if (consumePress('Escape') || consumePress('KeyP')) {
    g.state = 'paused';
  }
}

function updateCountdown(g: Game, dt: number) {
  updatePaddles(g, dt);
  g.countdownTimer -= dt;
  if (g.countdownTimer <= 0) {
    serveBall(g);
    g.state = 'playing';
  }
}

function updatePaused(g: Game) {
  if (consumePress('Escape') || consumePress('KeyP')) {
    g.state = 'playing';
  }
  if (consumePress('KeyR')) {
    resetMatch(g);
    g.state = 'countdown';
  }
  if (consumePress('KeyQ')) {
    g.state = 'title';
  }
}

function updateMatchOver(g: Game) {
  if (consumePress('ArrowUp') || consumePress('KeyW')) {
    g.menuIndex = 0;
    if (!g.muted) sndMenu();
  }
  if (consumePress('ArrowDown') || consumePress('KeyS')) {
    g.menuIndex = 1;
    if (!g.muted) sndMenu();
  }
  if (consumePress('Enter') || consumePress('Space')) {
    if (g.menuIndex === 0) {
      resetMatch(g);
      g.state = 'countdown';
    } else {
      g.state = 'title';
    }
  }
  if (consumePress('Escape')) {
    g.state = 'title';
  }
}

// ─── Drawing Helpers ─────────────────────────────────────────────────────────

function drawRoundedRect(x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawGlowRect(x: number, y: number, w: number, h: number, r: number, color: string, glowSize = 12) {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = glowSize;
  ctx.fillStyle = color;
  drawRoundedRect(x, y, w, h, r);
  ctx.fill();
  ctx.restore();
}

function drawGlowCircle(x: number, y: number, r: number, color: string, glowSize = 15) {
  ctx.save();
  ctx.shadowColor = color;
  ctx.shadowBlur = glowSize;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ─── Drawing ─────────────────────────────────────────────────────────────────

function drawField() {
  // Background
  ctx.fillStyle = C_BG;
  ctx.fillRect(0, 0, W, H);

  // Center net
  ctx.save();
  ctx.strokeStyle = C_NET;
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 12]);
  ctx.beginPath();
  ctx.moveTo(W / 2, 0);
  ctx.lineTo(W / 2, H);
  ctx.stroke();
  ctx.restore();
}

function drawObstacles() {
  for (const obs of [OBS_A, OBS_B]) {
    drawGlowRect(obs.x, obs.y, obs.w, obs.h, 6, C_OBS, 10);
  }
}

function drawPaddle(p: Paddle, color: string) {
  drawGlowRect(p.x, p.y - PADDLE_H / 2, PADDLE_W, PADDLE_H, 6, color, 12);
}

function drawBallTrail(ball: Ball) {
  if (ball.trail.length < 2) return;

  const trailLen = ball.trail.length;
  for (let i = 0; i < trailLen - 1; i++) {
    const t = ball.trail[i];
    const next = ball.trail[i + 1];
    const progress = 1 - t.age / 0.15; // 1 = newest, 0 = oldest
    if (progress <= 0) continue;

    const alpha = progress * 0.6;
    const width = BALL_R * 2 * progress;

    ctx.save();
    ctx.strokeStyle = `rgba(242, 245, 247, ${alpha})`;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(t.x, t.y);
    ctx.lineTo(next.x, next.y);
    ctx.stroke();
    ctx.restore();
  }
}

function drawBall(ball: Ball) {
  drawBallTrail(ball);
  drawGlowCircle(ball.x, ball.y, BALL_R, C_BALL, 15);
}

function drawHUD(g: Game) {
  // Scores
  ctx.save();
  ctx.font = '76px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT;
  ctx.fillText(String(g.score1).padStart(2, '0'), 520, 100);
  ctx.fillText(String(g.score2).padStart(2, '0'), 760, 100);
  ctx.restore();

  // Mode label
  ctx.save();
  ctx.font = '16px monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = C_TEXT2;
  ctx.letterSpacing = '4px';
  ctx.fillText(g.mode.toUpperCase(), 30, 30);
  ctx.restore();
}

function drawCountdown(g: Game) {
  const num = Math.ceil(g.countdownTimer);
  ctx.save();
  ctx.font = '120px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT;
  ctx.globalAlpha = 0.3 + 0.7 * (g.countdownTimer % 1);
  ctx.fillText(String(num), W / 2, H / 2 + 40);
  ctx.restore();
}

function drawTitle(g: Game) {
  drawField();

  // Dimmed field furniture
  ctx.save();
  ctx.globalAlpha = 0.15;
  drawObstacles();
  drawPaddle(g.p1, C_P1);
  drawPaddle(g.p2, C_P2);
  ctx.restore();

  // Title
  ctx.save();
  ctx.font = 'bold 120px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_P1;
  ctx.shadowColor = C_P1;
  ctx.shadowBlur = 30;
  ctx.fillText('CAROM', W / 2, 220);
  ctx.restore();

  // Tagline
  ctx.save();
  ctx.font = '20px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT2;
  ctx.letterSpacing = '8px';
  ctx.fillText('N E O N   P A D D L E   D U E L', W / 2, 280);
  ctx.restore();

  // Menu items
  const menuY = 400;
  const menuSpacing = 60;
  ctx.save();
  ctx.font = '28px monospace';
  ctx.textAlign = 'center';

  for (let i = 0; i < g.menuItems.length; i++) {
    const y = menuY + i * menuSpacing;
    if (i === g.menuIndex) {
      ctx.fillStyle = C_TEXT;
      ctx.fillText(`▶  ${g.menuItems[i]}  ◀`, W / 2, y);
    } else {
      ctx.fillStyle = C_TEXT2;
      ctx.fillText(g.menuItems[i], W / 2, y);
    }
  }
  ctx.restore();

  // Controls hint
  ctx.save();
  ctx.font = '14px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT2;
  ctx.fillText('▲ ▼ MOVE     ENTER SELECT', W / 2, 620);
  ctx.restore();
}

function drawHowTo(g: Game) {
  drawField();

  ctx.save();
  ctx.font = '36px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT;
  ctx.fillText('HOW TO PLAY', W / 2, 100);
  ctx.restore();

  const lines = [
    'SOLO: W/S or ↑/↓ to move your paddle (left)',
    'VERSUS: P1 uses W/S, P2 uses ↑/↓',
    '',
    'The ball curves based on paddle spin!',
    'Move your paddle as you hit the ball',
    'to curve its path around obstacles.',
    '',
    'Obstacles bounce the ball like walls.',
    'First to 11 points wins (lead by 2).',
    '',
    'ESC or P to pause during a match.',
  ];

  ctx.save();
  ctx.font = '18px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], W / 2, 180 + i * 36);
  }
  ctx.restore();

  ctx.save();
  ctx.font = '16px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT2;
  ctx.fillText('Press ESC or ENTER to return', W / 2, 620);
  ctx.restore();
}

function drawPaused(g: Game) {
  // Draw field frozen behind
  drawField();
  drawObstacles();
  drawPaddle(g.p1, C_P1);
  drawPaddle(g.p2, C_P2);
  drawBall(g.ball);
  drawHUD(g);

  // Overlay
  ctx.save();
  ctx.fillStyle = 'rgba(11, 14, 20, 0.7)';
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  ctx.save();
  ctx.font = '48px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT;
  ctx.fillText('PAUSED', W / 2, 280);
  ctx.restore();

  ctx.save();
  ctx.font = '20px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT2;
  ctx.fillText('ESC/P: Resume    R: Restart    Q: Quit to Menu', W / 2, 360);
  ctx.restore();
}

function drawMatchOver(g: Game) {
  drawField();

  // Dimmed field furniture
  ctx.save();
  ctx.globalAlpha = 0.15;
  drawObstacles();
  drawPaddle(g.p1, C_P1);
  drawPaddle(g.p2, C_P2);
  ctx.restore();

  // Panel
  const panelW = 560;
  const panelH = 360;
  const panelX = (W - panelW) / 2;
  const panelY = (H - panelH) / 2;

  ctx.save();
  ctx.fillStyle = '#111827';
  drawRoundedRect(panelX, panelY, panelW, panelH, 16);
  ctx.fill();
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1;
  drawRoundedRect(panelX, panelY, panelW, panelH, 16);
  ctx.stroke();
  ctx.restore();

  // Match over label
  ctx.save();
  ctx.font = '18px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT2;
  ctx.letterSpacing = '6px';
  ctx.fillText('M A T C H   O V E R', W / 2, panelY + 60);
  ctx.restore();

  // Winner
  const winnerColor = g.matchOverWinner === 1 ? C_P1 : C_P2;
  const winnerText = g.matchOverWinner === 1 ? 'PLAYER ONE' : 'PLAYER TWO';
  ctx.save();
  ctx.font = 'bold 48px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = winnerColor;
  ctx.fillText(winnerText, W / 2, panelY + 130);
  ctx.fillText('WINS', W / 2, panelY + 185);
  ctx.restore();

  // Score
  ctx.save();
  ctx.font = '42px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = C_TEXT;
  ctx.fillText(`${g.score1}  —  ${g.score2}`, W / 2, panelY + 250);
  ctx.restore();

  // Menu
  ctx.save();
  ctx.font = '24px monospace';
  ctx.textAlign = 'center';
  if (g.menuIndex === 0) {
    ctx.fillStyle = C_TEXT;
    ctx.fillText('▶  PLAY AGAIN  ', W / 2, panelY + 310);
  } else {
    ctx.fillStyle = C_TEXT2;
    ctx.fillText('PLAY AGAIN', W / 2, panelY + 310);
  }
  if (g.menuIndex === 1) {
    ctx.fillStyle = C_TEXT;
    ctx.fillText('▶  MENU  ◀', W / 2, panelY + 350);
  } else {
    ctx.fillStyle = C_TEXT2;
    ctx.fillText('MENU', W / 2, panelY + 350);
  }
  ctx.restore();
}

function drawPlaying(g: Game) {
  drawField();
  drawObstacles();
  drawPaddle(g.p1, C_P1);
  drawPaddle(g.p2, C_P2);
  drawBall(g.ball);
  drawHUD(g);
}

// ─── Main Loop ───────────────────────────────────────────────────────────────

let lastTime = 0;
let accumulator = 0;

function gameLoop(timestamp: number) {
  const frameTime = Math.min((timestamp - lastTime) / 1000, 0.1);
  lastTime = timestamp;

  // Fixed timestep physics
  accumulator += frameTime;
  while (accumulator >= FIXED_DT) {
    accumulator -= FIXED_DT;

    switch (game.state) {
      case 'title':
        updateTitle(game);
        break;
      case 'howto':
        updateHowTo(game);
        break;
      case 'playing':
        updatePlaying(game, FIXED_DT);
        break;
      case 'countdown':
        updateCountdown(game, FIXED_DT);
        break;
      case 'paused':
        updatePaused(game);
        break;
      case 'matchover':
        updateMatchOver(game);
        break;
    }
  }

  // Render
  switch (game.state) {
    case 'title':
      drawTitle(game);
      break;
    case 'howto':
      drawHowTo(game);
      break;
    case 'playing':
      drawPlaying(game);
      break;
    case 'countdown':
      drawPlaying(game);
      drawCountdown(game);
      break;
    case 'paused':
      drawPaused(game);
      break;
    case 'matchover':
      drawMatchOver(game);
      break;
  }

  clearJustPressed();
  requestAnimationFrame(gameLoop);
}

requestAnimationFrame((ts) => {
  lastTime = ts;
  gameLoop(ts);
});

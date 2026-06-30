import { chromium } from 'playwright';
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';

const DIST_DIR = path.join(__dirname, 'dist');
const PORT = 8769;

function startServer(): Promise<http.Server> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let filePath = path.join(DIST_DIR, req.url === '/' ? 'index.html' : req.url!);
      const ext = path.extname(filePath);
      const contentTypes: Record<string, string> = {
        '.html': 'text/html',
        '.js': 'application/javascript',
      };
      fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': contentTypes[ext] || 'text/plain' });
        res.end(data);
      });
    });
    server.listen(PORT, () => resolve(server));
  });
}

function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

async function checkMatchOver(page: any): Promise<boolean> {
  try {
    return await page.evaluate(() => {
      const canvas = document.querySelector('canvas') as HTMLCanvasElement;
      if (!canvas) return false;
      const ctx = canvas.getContext('2d')!;
      // Check for white "MATCH OVER" text (#e6edf3) at the top of the panel
      // The text is around y=230-260, centered
      const matchOverTextChecks = [
        [560, 240], [640, 240], [720, 240],
        [560, 250], [640, 250], [720, 250],
      ];
      let whitePixels = 0;
      for (const [x, y] of matchOverTextChecks) {
        const data = ctx.getImageData(x, y, 8, 8).data;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i+1], b = data[i+2];
          // White text #e6edf3: r~230, g~237, b~243
          if (r > 200 && g > 200 && b > 200 && Math.abs(r - g) < 20 && Math.abs(g - b) < 20) {
            whitePixels++;
            break;
          }
        }
      }
      return whitePixels >= 4;
    });
  } catch {
    return false;
  }
}

async function main() {
  const server = await startServer();
  console.log(`Server on port ${PORT}`);

  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: '/tmp/carom-video/', size: { width: 1280, height: 720 } },
  });
  const page = await context.newPage();

  page.on('console', (msg) => { if (msg.type() === 'error') console.error('Console error:', msg.text()); });
  page.on('pageerror', (err) => console.error('Page error:', err.message));

  await page.goto(`http://localhost:${PORT}/`);
  await sleep(500);

  // 1. Title screenshot
  await page.screenshot({ path: 'proof/title.png' });
  console.log('proof/title.png');

  // 2. Start solo
  await page.keyboard.press('Enter');
  await sleep(1500);

  // 3. Play rally
  for (let i = 0; i < 100; i++) {
    if (i % 8 === 0) {
      const dir = Math.random() > 0.5 ? 'KeyW' : 'KeyS';
      await page.keyboard.down(dir);
      await sleep(50);
      await page.keyboard.up(dir);
    }
    await sleep(30);
  }

  // Gameplay screenshot
  await page.screenshot({ path: 'proof/gameplay.png' });
  console.log('proof/gameplay.png');

  // 4. Play until match over (max 60 seconds)
  let matchOver = false;
  const startTime = Date.now();
  while (!matchOver && Date.now() - startTime < 60000) {
    for (let i = 0; i < 100; i++) {
      if (i % 6 === 0) {
        const dir = Math.random() > 0.5 ? 'KeyW' : 'KeyS';
        await page.keyboard.down(dir);
        await sleep(30);
        await page.keyboard.up(dir);
      }
      await sleep(20);
    }
    matchOver = await checkMatchOver(page);
    if (matchOver) { console.log('Match over!'); break; }
  }

  await sleep(500);
  await page.screenshot({ path: 'proof/game-over.png' });
  console.log('proof/game-over.png');

  // Close context to finalize video
  await context.close();
  await browser.close();
  server.close();

  // Find and process video
  const videoDir = '/tmp/carom-video/';
  const files = fs.readdirSync(videoDir).filter(f => f.endsWith('.webm'));
  if (files.length > 0) {
    const src = path.join(videoDir, files[0]);
    try {
      const { execSync } = require('child_process');
      execSync(`ffmpeg -y -i "${src}" -c:v libx264 -pix_fmt yuv420p proof/rally.mp4`, { stdio: 'pipe' });
      console.log('proof/rally.mp4');
    } catch {
      fs.copyFileSync(src, 'proof/rally.mp4');
      console.log('proof/rally.mp4 (copy)');
    }
  }

  console.log('Done!');
}

main().catch((err) => { console.error(err); process.exit(1); });

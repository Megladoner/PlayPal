import {
  drawBirdTrail,
  drawFpsCounter,
  drawHitboxOverlay,
  drawWeatherEffects,
  drawFeathers,
  type FlappyEffectsState,
} from './flappyEffects';
import { drawGroundDepth, drawPipeShading, drawSkyExtras } from './flappyScenery';
import { DEFAULT_SETTINGS, type FlappySettings, type PipeStyle } from './flappySettings';
import {
  GROUND_Y,
  LAND_HEIGHT,
  PIPE_HEIGHT,
  PIPE_WIDTH,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type BirdColor,
  type FlappyState,
  type MedalTier,
  type SkyTheme,
} from './flappyTypes';

export interface AtlasRegion {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FlappyAssets {
  atlasImage: HTMLImageElement | null;
  atlasRegions: Map<string, AtlasRegion>;
  goldPipeDown: HTMLCanvasElement | null;
  goldPipeUp: HTMLCanvasElement | null;
  birds: Record<BirdColor, Array<HTMLImageElement | null>>;
  numbers: Array<HTMLImageElement | null>;
  pipeGreen: HTMLImageElement | null;
  backgroundFallback: HTMLImageElement | null;
  foregroundFallback: HTMLImageElement | null;
  fontsLoaded: boolean;
  ready: boolean;
}

const BASE_PATH = '/flappy';

function loadImage(src: string, syncDecode = false): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = syncDecode ? 'sync' : 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function parseAtlasTxt(text: string, atlasW: number, atlasH: number): Map<string, AtlasRegion> {
  const map = new Map<string, AtlasRegion>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 7) continue;
    const [name, wStr, hStr, uStr, vStr] = parts;
    const w = Number.parseInt(wStr, 10);
    const h = Number.parseInt(hStr, 10);
    const u = Number.parseFloat(uStr);
    const v = Number.parseFloat(vStr);
    if (!Number.isFinite(w) || !Number.isFinite(h) || !Number.isFinite(u) || !Number.isFinite(v)) {
      continue;
    }
    map.set(name, {
      name,
      x: Math.round(u * atlasW),
      y: Math.round(v * atlasH),
      w,
      h,
    });
  }
  return map;
}

function buildGoldPipeCanvas(
  atlasImage: HTMLImageElement,
  region: AtlasRegion,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = region.w;
    canvas.height = region.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(atlasImage, region.x, region.y, region.w, region.h, 0, 0, region.w, region.h);
    const imgData = ctx.getImageData(0, 0, region.w, region.h);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      // Preserve dark outlines while re-tinting green shades to crisp golden brass
      if (r < 95 && g < 95 && b < 95) continue;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      data[i] = Math.min(255, Math.round(lum * 255 * 1.18 + 28));
      data[i + 1] = Math.min(255, Math.round(lum * 224 + 14));
      data[i + 2] = Math.min(255, Math.round(lum * 95));
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  } catch {
    return null;
  }
}

async function loadFlappyFonts(): Promise<boolean> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  try {
    const [boldFont, regularFont] = await Promise.all([
      new FontFace('FlappyBold', `url(${BASE_PATH}/flappy_bold.otf)`).load(),
      new FontFace('FlappyFont', `url(${BASE_PATH}/flappy_font.otf)`).load(),
    ]);
    document.fonts.add(boldFont);
    document.fonts.add(regularFont);
    return true;
  } catch {
    return false;
  }
}

export function createEmptyAssets(): FlappyAssets {
  return {
    atlasImage: null,
    atlasRegions: new Map(),
    goldPipeDown: null,
    goldPipeUp: null,
    birds: {
      yellow: [null, null, null],
      blue: [null, null, null],
      red: [null, null, null],
    },
    numbers: Array.from({ length: 10 }, () => null),
    pipeGreen: null,
    backgroundFallback: null,
    foregroundFallback: null,
    fontsLoaded: false,
    ready: false,
  };
}

let cachedPromise: Promise<FlappyAssets> | null = null;
let cachedAssets: FlappyAssets | null = null;

export function getCachedFlappyAssets(): FlappyAssets | null {
  return cachedAssets;
}

export function loadFlappyAssets(): Promise<FlappyAssets> {
  if (cachedAssets) return Promise.resolve(cachedAssets);
  if (cachedPromise) return cachedPromise;

  cachedPromise = (async () => {
    const assets = createEmptyAssets();

    // Load secondary sprites & fonts in parallel so core atlas never blocks on them
    const secondaryPromise = Promise.all([
      loadImage(`${BASE_PATH}/pipe-green.png`),
      loadImage(`${BASE_PATH}/background.png`),
      loadImage(`${BASE_PATH}/foreground.png`),
      loadFlappyFonts(),
      loadImage(`${BASE_PATH}/yellowbird-upflap.png`),
      loadImage(`${BASE_PATH}/yellowbird-midflap.png`),
      loadImage(`${BASE_PATH}/yellowbird-downflap.png`),
      loadImage(`${BASE_PATH}/bluebird-upflap.png`),
      loadImage(`${BASE_PATH}/bluebird-midflap.png`),
      loadImage(`${BASE_PATH}/bluebird-downflap.png`),
      loadImage(`${BASE_PATH}/redbird-upflap.png`),
      loadImage(`${BASE_PATH}/redbird-midflap.png`),
      loadImage(`${BASE_PATH}/redbird-downflap.png`),
      ...Array.from({ length: 10 }, (_, i) => loadImage(`${BASE_PATH}/number_${i}.png`)),
    ]).then(([pipeGreen, backgroundFallback, foregroundFallback, fontsLoaded, ...rest]) => {
      assets.pipeGreen = pipeGreen;
      assets.backgroundFallback = backgroundFallback;
      assets.foregroundFallback = foregroundFallback;
      assets.fontsLoaded = fontsLoaded;
      assets.birds = {
        yellow: [rest[0], rest[1], rest[2]],
        blue: [rest[3], rest[4], rest[5]],
        red: [rest[6], rest[7], rest[8]],
      };
      assets.numbers = rest.slice(9, 19);
    });

    const [atlasImage, atlasTxt] = await Promise.all([
      loadImage(`${BASE_PATH}/atlas.png`, true),
      fetch(`${BASE_PATH}/atlas.txt`)
        .then((res) => (res.ok ? res.text() : ''))
        .catch(() => ''),
    ]);

    assets.atlasImage = atlasImage;
    if (atlasImage && atlasTxt) {
      assets.atlasRegions = parseAtlasTxt(
        atlasTxt,
        atlasImage.naturalWidth || 1024,
        atlasImage.naturalHeight || 1024,
      );
      const downRegion = assets.atlasRegions.get('pipe_down');
      const upRegion = assets.atlasRegions.get('pipe_up');
      if (downRegion) assets.goldPipeDown = buildGoldPipeCanvas(atlasImage, downRegion);
      if (upRegion) assets.goldPipeUp = buildGoldPipeCanvas(atlasImage, upRegion);
    } else {
      // Wait for fallback images/fonts if the atlas failed to load
      await secondaryPromise;
    }

    assets.ready = true;
    cachedAssets = assets;
    return assets;
  })();

  return cachedPromise;
}

export function drawAtlasRegion(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  name: string,
  dx: number,
  dy: number,
  dw?: number,
  dh?: number,
): boolean {
  const img = assets.atlasImage;
  const r = assets.atlasRegions.get(name);
  if (!img || !r) return false;
  ctx.drawImage(
    img,
    r.x,
    r.y,
    r.w,
    r.h,
    Math.round(dx),
    Math.round(dy),
    Math.round(dw ?? r.w),
    Math.round(dh ?? r.h),
  );
  return true;
}

function drawFallbackSky(ctx: CanvasRenderingContext2D, skyTheme: SkyTheme): void {
  const isNight = skyTheme === 'night';
  const grad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
  if (isNight) {
    grad.addColorStop(0, '#04374a');
    grad.addColorStop(1, '#0d687d');
  } else {
    grad.addColorStop(0, '#4ec0ca');
    grad.addColorStop(1, '#71d6dc');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, WORLD_WIDTH, GROUND_Y);
}

export function drawBackground(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  skyTheme: SkyTheme,
): void {
  const regionName = skyTheme === 'night' ? 'bg_night' : 'bg_day';
  if (drawAtlasRegion(ctx, assets, regionName, 0, 0, WORLD_WIDTH, WORLD_HEIGHT)) {
    return;
  }
  if (skyTheme === 'day' && assets.backgroundFallback) {
    ctx.drawImage(assets.backgroundFallback, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    return;
  }
  drawFallbackSky(ctx, skyTheme);
}

export function drawGround(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  groundX: number,
): void {
  const offset = -((Math.floor(groundX) % 24) + 24);
  if (drawAtlasRegion(ctx, assets, 'land', offset, GROUND_Y, 336, LAND_HEIGHT)) {
    if (offset + 336 < WORLD_WIDTH + 16) {
      drawAtlasRegion(ctx, assets, 'land', offset + 336, GROUND_Y, 336, LAND_HEIGHT);
    }
    return;
  }

  ctx.fillStyle = '#ded895';
  ctx.fillRect(0, GROUND_Y, WORLD_WIDTH, LAND_HEIGHT);
  ctx.fillStyle = '#543847';
  ctx.fillRect(0, GROUND_Y, WORLD_WIDTH, 2);
  ctx.fillStyle = '#73bf2e';
  ctx.fillRect(0, GROUND_Y + 2, WORLD_WIDTH, 14);
}

function drawFallbackPipe(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  isTop: boolean,
  pipeStyle: PipeStyle,
): void {
  const palette =
    pipeStyle === 'red'
      ? ['#9b2c2c', '#f56565', '#c53030', '#742a2a']
      : pipeStyle === 'gold'
        ? ['#a16207', '#fde047', '#eab308', '#713f12']
        : ['#558c22', '#9ce659', '#73bf2e', '#4c7a1e'];

  const grad = ctx.createLinearGradient(x, 0, x + PIPE_WIDTH, 0);
  grad.addColorStop(0, palette[0]);
  grad.addColorStop(0.22, palette[1]);
  grad.addColorStop(0.55, palette[2]);
  grad.addColorStop(1, palette[3]);

  ctx.fillStyle = grad;
  ctx.fillRect(x + 2, y, PIPE_WIDTH - 4, PIPE_HEIGHT);
  ctx.strokeStyle = '#2d3b1b';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 2, y, PIPE_WIDTH - 4, PIPE_HEIGHT);

  const capY = isTop ? y + PIPE_HEIGHT - 26 : y;
  ctx.fillStyle = grad;
  ctx.fillRect(x, capY, PIPE_WIDTH, 26);
  ctx.strokeRect(x, capY, PIPE_WIDTH, 26);
}

export function drawPipePair(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  x: number,
  gapTop: number,
  gapSize: number,
  pipeStyle: PipeStyle,
): void {
  const px = Math.round(x);
  const topPipeY = Math.round(gapTop - PIPE_HEIGHT);
  const bottomPipeY = Math.round(gapTop + gapSize);

  if (pipeStyle === 'gold' && assets.goldPipeDown && assets.goldPipeUp) {
    ctx.drawImage(assets.goldPipeDown, px, topPipeY, PIPE_WIDTH, PIPE_HEIGHT);
    ctx.drawImage(assets.goldPipeUp, px, bottomPipeY, PIPE_WIDTH, PIPE_HEIGHT);
    return;
  }

  const downName = pipeStyle === 'red' ? 'pipe2_down' : 'pipe_down';
  const upName = pipeStyle === 'red' ? 'pipe2_up' : 'pipe_up';
  const drewTop = drawAtlasRegion(ctx, assets, downName, px, topPipeY, PIPE_WIDTH, PIPE_HEIGHT);
  const drewBottom = drawAtlasRegion(ctx, assets, upName, px, bottomPipeY, PIPE_WIDTH, PIPE_HEIGHT);
  if (drewTop && drewBottom) return;

  drawFallbackPipe(ctx, px, topPipeY, true, pipeStyle);
  drawFallbackPipe(ctx, px, bottomPipeY, false, pipeStyle);
}

function drawFallbackBird(
  ctx: CanvasRenderingContext2D,
  color: BirdColor,
  wingFrame: 0 | 1 | 2,
): void {
  const bodyMap: Record<BirdColor, string> = {
    yellow: '#f8d238',
    blue: '#4bb8f0',
    red: '#eb5244',
  };
  const wingOffset = wingFrame === 0 ? -4 : wingFrame === 2 ? 4 : 0;

  ctx.strokeStyle = '#332418';
  ctx.lineWidth = 2;
  ctx.fillStyle = bodyMap[color];
  ctx.beginPath();
  ctx.ellipse(0, 0, 15, 11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fff5d1';
  ctx.beginPath();
  ctx.ellipse(-5, 1 + wingOffset * 0.5, 7, 4.5, wingOffset * 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(7, -4, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#111111';
  ctx.beginPath();
  ctx.arc(8.5, -4, 1.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f26f21';
  ctx.beginPath();
  ctx.ellipse(12, 3, 6, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

export function drawBird(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  color: BirdColor,
  x: number,
  y: number,
  rotation: number,
  wingFrame: 0 | 1 | 2,
  scale = 1,
): void {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.rotate(rotation);
  if (scale !== 1) {
    ctx.scale(scale, scale);
  }

  const sprite = assets.birds[color][wingFrame];
  if (sprite) {
    ctx.drawImage(sprite, -17, -12, 34, 24);
    ctx.restore();
    return;
  }

  const atlasRow = color === 'yellow' ? 0 : color === 'blue' ? 1 : 2;
  if (drawAtlasRegion(ctx, assets, `bird${atlasRow}_${wingFrame}`, -24, -24, 48, 48)) {
    ctx.restore();
    return;
  }

  drawFallbackBird(ctx, color, wingFrame);
  ctx.restore();
}

export function drawBigScore(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  score: number,
  centerX: number,
  topY: number,
): void {
  const str = String(Math.max(0, Math.floor(score)));
  const spacing = 2;

  const digitImgs = str.split('').map((ch) => ({
    img: assets.numbers[Number.parseInt(ch, 10)] ?? null,
  }));

  if (digitImgs.every((item) => item.img !== null)) {
    const totalW =
      digitImgs.reduce((sum, item) => sum + (item.img!.naturalWidth || 24), 0) +
      spacing * (digitImgs.length - 1);
    let cursorX = Math.round(centerX - totalW / 2);
    for (const item of digitImgs) {
      const img = item.img!;
      const w = img.naturalWidth || 24;
      const h = img.naturalHeight || 36;
      ctx.drawImage(img, cursorX, topY, w, h);
      cursorX += w + spacing;
    }
    return;
  }

  ctx.save();
  ctx.font = `700 36px ${assets.fontsLoaded ? 'FlappyBold, ' : ''}"Fredoka", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#332418';
  ctx.strokeText(str, centerX, topY);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(str, centerX, topY);
  ctx.restore();
}

function drawSmallRightAlignedScore(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  score: number,
  rightX: number,
  topY: number,
): void {
  const str = String(Math.max(0, Math.floor(score)));
  const spacing = 1;
  const digitW = 12;
  const digitH = 16;

  if (assets.atlasImage && assets.atlasRegions.has('number_score_00')) {
    const totalW = str.length * digitW + Math.max(0, str.length - 1) * spacing;
    let cursorX = Math.round(rightX - totalW);
    for (const ch of str) {
      drawAtlasRegion(ctx, assets, `number_score_0${ch}`, cursorX, topY, digitW, digitH);
      cursorX += digitW + spacing;
    }
    return;
  }

  ctx.save();
  ctx.font = `700 18px ${assets.fontsLoaded ? 'FlappyBold, ' : ''}"Fredoka", sans-serif`;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#332418';
  ctx.strokeText(str, rightX, topY);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(str, rightX, topY);
  ctx.restore();
}

function drawMedal(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  medal: MedalTier,
  x: number,
  y: number,
  elapsed: number,
): void {
  if (medal === 'none') return;
  // Verified from atlas.png RGB: medals_0=platinum, medals_1=gold, medals_2=silver, medals_3=bronze
  const atlasKey =
    medal === 'platinum'
      ? 'medals_0'
      : medal === 'gold'
        ? 'medals_1'
        : medal === 'silver'
          ? 'medals_2'
          : 'medals_3';

  if (!drawAtlasRegion(ctx, assets, atlasKey, x, y, 44, 44)) {
    const fill =
      medal === 'platinum'
        ? '#eceae8'
        : medal === 'gold'
          ? '#f4dc4f'
          : medal === 'silver'
            ? '#d5d0cf'
            : '#e89d3c';
    ctx.save();
    ctx.fillStyle = fill;
    ctx.strokeStyle = '#6f4e2a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x + 22, y + 22, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  const blinkIdx = Math.floor(elapsed * 6) % 8;
  if (blinkIdx < 3) {
    const bx = x + (Math.floor(elapsed * 2) % 2 === 0 ? 6 : 28);
    const by = y + (Math.floor(elapsed * 3) % 2 === 0 ? 8 : 26);
    drawAtlasRegion(ctx, assets, `blink_0${blinkIdx}`, bx, by, 10, 10);
  }
}

function drawCustomPill(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.save();
  ctx.fillStyle = '#f59e0b';
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(cx - 26, cy - 8, 52, 16, 4);
  ctx.fill();
  ctx.stroke();
  ctx.font = '700 8px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CUSTOM', cx, cy + 0.5);
  ctx.restore();
}

export function drawReadyOverlay(ctx: CanvasRenderingContext2D, assets: FlappyAssets): void {
  if (!drawAtlasRegion(ctx, assets, 'text_ready', Math.round((WORLD_WIDTH - 196) / 2), 92, 196, 62)) {
    ctx.save();
    ctx.font = `700 32px ${assets.fontsLoaded ? 'FlappyBold, ' : ''}"Fredoka", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#332418';
    ctx.strokeText('Get Ready!', WORLD_WIDTH / 2, 122);
    ctx.fillStyle = '#fca048';
    ctx.fillText('Get Ready!', WORLD_WIDTH / 2, 122);
    ctx.restore();
  }

  drawAtlasRegion(ctx, assets, 'tutorial', Math.round((WORLD_WIDTH - 114) / 2), 208, 114, 98);
}

export function drawGameOverOverlay(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  state: FlappyState,
): void {
  const titleAlpha = Math.min(1, state.deathTime / 0.22);
  ctx.save();
  ctx.globalAlpha = titleAlpha;
  const titleX = Math.round((WORLD_WIDTH - 204) / 2);
  const titleY = 92;
  if (!drawAtlasRegion(ctx, assets, 'text_game_over', titleX, titleY, 204, 54)) {
    ctx.font = `700 34px ${assets.fontsLoaded ? 'FlappyBold, ' : ''}"Fredoka", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#332418';
    ctx.strokeText('Game Over', WORLD_WIDTH / 2, titleY + 26);
    ctx.fillStyle = '#fca048';
    ctx.fillText('Game Over', WORLD_WIDTH / 2, titleY + 26);
  }
  ctx.restore();

  if (state.cardProgress <= 0) return;

  const eased = 1 - (1 - state.cardProgress) ** 3;
  const targetY = 166;
  const panelY = Math.round(WORLD_HEIGHT + (targetY - WORLD_HEIGHT) * eased);
  const panelX = Math.round((WORLD_WIDTH - 238) / 2);

  if (!drawAtlasRegion(ctx, assets, 'score_panel', panelX, panelY, 238, 126)) {
    ctx.save();
    ctx.fillStyle = '#ded895';
    ctx.strokeStyle = '#543847';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(panelX, panelY, 238, 126, 8);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (state.isFairRun) {
    drawMedal(ctx, assets, state.medal, panelX + 32, panelY + 46, state.elapsed);
  } else {
    drawCustomPill(ctx, panelX + 54, panelY + 68);
  }

  drawSmallRightAlignedScore(ctx, assets, state.score, panelX + 212, panelY + 36);
  drawSmallRightAlignedScore(
    ctx,
    assets,
    state.isFairRun ? state.bestScore : state.bestCustomScore,
    panelX + 212,
    panelY + 80,
  );

  if (state.isFairRun && state.isNewBest) {
    if (!drawAtlasRegion(ctx, assets, 'new', panelX + 144, panelY + 61, 32, 14)) {
      ctx.save();
      ctx.fillStyle = '#e53935';
      ctx.fillRect(panelX + 144, panelY + 61, 32, 14);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('NEW', panelX + 160, panelY + 68);
      ctx.restore();
    }
  }
}

export function renderFlappyFrame(
  ctx: CanvasRenderingContext2D,
  assets: FlappyAssets,
  state: FlappyState,
  wingFrame: 0 | 1 | 2,
  settings: FlappySettings = DEFAULT_SETTINGS,
  effects?: FlappyEffectsState,
  online?: { underBird?: (ctx: CanvasRenderingContext2D) => void; hideBird?: boolean; crowded?: boolean },
): void {
  ctx.imageSmoothingEnabled = false;
  ctx.save();

  ctx.beginPath();
  ctx.rect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  ctx.clip();

  // Solid base fill prevents any sub-pixel/shake background bleed along frame edges
  ctx.fillStyle = state.skyTheme === 'night' ? '#008793' : '#4ec0ca';
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // Do not flash procedural fallback shapes while sprite assets are still loading
  if (!assets.ready) {
    ctx.restore();
    return;
  }

  // Flip the rendered game world vertically in Upside Down mode (HUD stays upright)
  ctx.save();
  if (settings.upsideDown) {
    ctx.translate(0, WORLD_HEIGHT);
    ctx.scale(1, -1);
  }

  // Subtle horizontal/rotation camera wave in Drunk mode
  const drunkX =
    settings.drunkMode && state.phase !== 'paused'
      ? Math.sin(state.elapsed * 2.1) * 6
      : 0;
  const drunkRot =
    settings.drunkMode && state.phase !== 'paused'
      ? Math.sin(state.elapsed * 1.45) * 0.035
      : 0;

  if (drunkX !== 0 || drunkRot !== 0) {
    ctx.translate(WORLD_WIDTH / 2 + drunkX, WORLD_HEIGHT / 2);
    ctx.rotate(drunkRot);
    ctx.scale(1.06, 1.06);
    ctx.translate(-WORLD_WIDTH / 2, -WORLD_HEIGHT / 2);
  }

  const fancy = settings.graphicsQuality !== 'classic';
  const night = effects?.skyBlend ?? (state.skyTheme === 'night' ? 1 : 0);
  if (night > 0 && night < 1) {
    drawBackground(ctx, assets, 'day');
    ctx.save();
    ctx.globalAlpha = night;
    drawBackground(ctx, assets, 'night');
    ctx.restore();
  } else {
    drawBackground(ctx, assets, state.skyTheme);
  }
  if (fancy) {
    drawSkyExtras(ctx, settings.graphicsQuality, night, state.elapsed, Boolean(online?.crowded));
  }

  // Impact shake shifts only gameplay layers so sky edges stay rock solid
  const impact = state.shakeTime > 0 ? 4 * (state.shakeTime / 0.22) : 0;
  const thunder = state.phase !== 'paused' && effects && effects.quake > 0 ? 3 * (effects.quake / 0.18) : 0;
  const strength = settings.screenShake ? Math.max(impact, thunder) : 0;
  const shakeX = strength ? Math.round((Math.random() * 2 - 1) * strength) : 0;
  const shakeY = strength ? Math.round((Math.random() * 2 - 1) * strength) : 0;

  ctx.save();
  if (shakeX !== 0 || shakeY !== 0) {
    ctx.translate(shakeX, shakeY);
  }

  for (const pipe of state.pipes) {
    drawPipePair(ctx, assets, pipe.x, pipe.gapTop, pipe.gapSize, settings.pipeStyle);
    if (fancy) drawPipeShading(ctx, pipe.x, pipe.gapTop, pipe.gapSize);
  }

  drawGround(ctx, assets, state.groundX);
  if (fancy) drawGroundDepth(ctx);

  if (effects) {
    drawBirdTrail(ctx, effects, state);
  }

  online?.underBird?.(ctx);

  if (!online?.hideBird) {
    drawBird(
      ctx,
      assets,
      state.birdColor,
      state.birdX,
      state.birdY,
      state.birdRotation,
      wingFrame,
      state.birdScale,
    );
    if (effects && fancy && !online?.crowded) drawFeathers(ctx, effects);
  }

  if (settings.showHitboxes) {
    drawHitboxOverlay(ctx, state);
  }

  ctx.restore();
  ctx.restore(); // end upside-down / drunk world transform

  if (effects) {
    drawWeatherEffects(ctx, effects);
  }

  if (state.phase === 'ready') {
    drawReadyOverlay(ctx, assets);
  } else if (state.phase === 'playing' || state.phase === 'paused') {
    drawBigScore(ctx, assets, state.score, WORLD_WIDTH / 2, 46);
  } else if (state.phase === 'gameover' && !online) {
    drawGameOverOverlay(ctx, assets, state);
  }

  if (settings.showFps && effects) {
    drawFpsCounter(ctx, effects.fps);
  }

  if (state.flashAlpha > 0.01) {
    ctx.fillStyle = `rgba(255, 255, 255, ${state.flashAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  }

  ctx.restore();
}

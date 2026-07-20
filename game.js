// Neon Snake — v2 (day 2): типы еды, комбо, скины, препятствия

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// --- Yandex Games SDK ---
let ysdk = null;
let sdkReady = false;
let lastFullscreenAdAt = 0;

if (typeof YaGames !== 'undefined') {
  YaGames.init().then(sdk => {
    ysdk = sdk;
    sdkReady = true;
    // Требование Yandex Games 2.14 — автоопределение языка через SDK
    try {
      const lang = sdk.environment?.i18n?.lang || 'ru';
      // Игра пока только на русском — фиксируем факт запроса языка
      // Для многоязычной версии здесь загрузятся переводы под lang.
      window.__gameLang = lang;
    } catch(e) { window.__gameLang = 'ru'; }
    try { sdk.features.LoadingAPI?.ready(); } catch(e) {}
  }).catch(e => console.warn('YaGames init failed', e));
}

function showFullscreenAdIfNeeded() {
  if (!sdkReady || !ysdk) return;
  const now = Date.now();
  // Не чаще 1 раз в 60 сек (Yandex требование)
  if (now - lastFullscreenAdAt < 60000) return;
  ysdk.adv.showFullscreenAdv({
    callbacks: {
      onClose: () => { lastFullscreenAdAt = Date.now(); },
      onError: (e) => console.warn('fullscreen ad error', e),
    }
  });
}

function showRewardedContinue(onReward) {
  if (!sdkReady || !ysdk) { onReward(false); return; }
  let rewarded = false;
  ysdk.adv.showRewardedVideo({
    callbacks: {
      onRewarded: () => { rewarded = true; },
      onClose: () => { onReward(rewarded); },
      onError: (e) => { console.warn('rewarded error', e); onReward(false); },
    }
  });
}

const CELL = 24;
const COLS = canvas.width / CELL;
const ROWS = canvas.height / CELL;
const BASE_TICK = 110;

// --- типы еды ---
// weight = вероятность спавна (условная)
const FOOD_TYPES = {
  DOT:   { color: '#ff2bd6', glow: '#ff2bd6', score: 1, weight: 60, radius: 0.42, label: '' },
  STAR:  { color: '#ffd700', glow: '#ffd700', score: 5, weight: 8,  radius: 0.55, label: '★' },
  BOMB:  { color: '#ff2a2a', glow: '#ff5a5a', score: 0, weight: 12, radius: 0.48, label: '✕', special: 'bomb' },
  BOLT:  { color: '#00e5ff', glow: '#00e5ff', score: 2, weight: 10, radius: 0.48, label: '⚡', special: 'speed' },
  SNAIL: { color: '#39ff14', glow: '#39ff14', score: 2, weight: 10, radius: 0.48, label: '~',  special: 'slow' },
};
const TYPE_KEYS = Object.keys(FOOD_TYPES);

// --- скины (визуальный лут за очки) ---
const SKINS = [
  { name: 'RAINBOW', from: 0,    hueShift: 8,  headGlow: 22 },
  { name: 'FIRE',    from: 30,   hueShift: 0,  headGlow: 26, tint: 15 },   // оранжево-красный
  { name: 'ICE',     from: 100,  hueShift: 0,  headGlow: 26, tint: 195 },  // голубой
  { name: 'GOLD',    from: 250,  hueShift: 0,  headGlow: 30, tint: 48 },   // жёлтый
];

// --- состояние ---
const state = {
  snake: [],
  dir: { x: 1, y: 0 },
  nextDir: { x: 1, y: 0 },
  dirQueue: [],    // очередь направлений (для быстрых серий свайпов)
  foods: [],       // до 3 еды одновременно
  walls: [],
  score: 0,
  best: parseInt(localStorage.getItem('neon-snake-best') || '0', 10),
  running: false,
  lastTick: 0,
  tickMs: BASE_TICK,
  tickBoostUntil: 0,   // до этого timestamp скорость иная
  hue: 180,
  comboCount: 0,
  comboMult: 1,
  comboUntil: 0,
  toasts: [],
  particles: [],
  wallsSpawned: 0,
  skinIdx: 0,
};

// --- UI ---
const $score = document.getElementById('score');
const $best = document.getElementById('best');
const $finalScore = document.getElementById('final-score');
const $finalBest = document.getElementById('final-best');
const $menu = document.getElementById('menu');
const $gameover = document.getElementById('gameover');
$best.textContent = state.best;

// --- игра ---

function reset() {
  state.snake = [{ x: 8, y: 10 }, { x: 7, y: 10 }, { x: 6, y: 10 }];
  state.continueUsed = false;
  state.dir = { x: 1, y: 0 };
  state.nextDir = { x: 1, y: 0 };
  state.dirQueue = [];
  state.foods = [];
  state.walls = [];
  state.wallsSpawned = 0;
  state.score = 0;
  state.hue = 180;
  state.comboCount = 0;
  state.comboMult = 1;
  state.comboUntil = 0;
  state.tickMs = BASE_TICK;
  state.tickBoostUntil = 0;
  state.toasts = [];
  state.particles = [];
  state.skinIdx = 0;
  // 3 еды сразу
  for (let i = 0; i < 3; i++) spawnFood();
  updateHud();
}

function occupied(x, y) {
  if (state.snake.some(s => s.x === x && s.y === y)) return true;
  if (state.foods.some(f => f.x === x && f.y === y)) return true;
  if (state.walls.some(w => w.x === x && w.y === y)) return true;
  return false;
}

function pickFoodType() {
  const total = TYPE_KEYS.reduce((s, k) => s + FOOD_TYPES[k].weight, 0);
  let r = Math.random() * total;
  for (const k of TYPE_KEYS) {
    r -= FOOD_TYPES[k].weight;
    if (r <= 0) return k;
  }
  return 'DOT';
}

function spawnFood() {
  for (let tries = 0; tries < 100; tries++) {
    const x = Math.floor(Math.random() * COLS);
    const y = Math.floor(Math.random() * ROWS);
    if (!occupied(x, y)) {
      state.foods.push({ x, y, type: pickFoodType(), born: performance.now() });
      return;
    }
  }
}

function spawnWall() {
  for (let tries = 0; tries < 200; tries++) {
    const x = Math.floor(Math.random() * COLS);
    const y = Math.floor(Math.random() * ROWS);
    // не в голове/шее/еде и не в сторонах где сразу столкнётся
    if (occupied(x, y)) continue;
    const head = state.snake[0];
    if (Math.hypot(x - head.x, y - head.y) < 3) continue;
    state.walls.push({ x, y, born: performance.now() });
    state.wallsSpawned++;
    addToast('WALL +1', '#ff2bd6');
    return;
  }
}

function updateHud() {
  $score.textContent = state.score;
  $best.textContent = state.best;
}

function addToast(text, color) {
  state.toasts.push({ text, color, born: performance.now(), life: 1200 });
}

function addParticles(x, y, color, count = 12) {
  const cx = x * CELL + CELL / 2;
  const cy = y * CELL + CELL / 2;
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = 1 + Math.random() * 3;
    state.particles.push({
      x: cx, y: cy,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      color, life: 500 + Math.random() * 400, born: performance.now(),
    });
  }
}

function currentTickMs() {
  const now = performance.now();
  if (now < state.tickBoostUntil) return state.tickMs;
  state.tickMs = BASE_TICK;
  return BASE_TICK;
}

function applySkinByScore() {
  let idx = 0;
  for (let i = 0; i < SKINS.length; i++) {
    if (state.score >= SKINS[i].from) idx = i;
  }
  if (idx !== state.skinIdx) {
    state.skinIdx = idx;
    addToast(`SKIN: ${SKINS[idx].name}`, '#00e5ff');
  }
}

function eatFood(food) {
  const t = FOOD_TYPES[food.type];
  const now = performance.now();

  if (food.type === 'BOMB') {
    // штраф: убрать 3 сегмента (game over если <=1)
    for (let i = 0; i < 3 && state.snake.length > 1; i++) state.snake.pop();
    state.comboCount = 0;
    state.comboMult = 1;
    state.comboUntil = 0;
    addToast('BOMB -3', '#ff2a2a');
    addParticles(food.x, food.y, '#ff2a2a', 20);
    if (state.snake.length <= 1) return gameOver();
    return true; // еду убираем но змейка НЕ растёт
  }

  // комбо (только для не-бомб)
  state.comboCount++;
  if (now < state.comboUntil) {
    if (state.comboCount >= 10) state.comboMult = 3;
    else if (state.comboCount >= 5) state.comboMult = 2;
  } else {
    state.comboMult = 1;
    if (state.comboCount >= 5) state.comboMult = 2;
    if (state.comboCount >= 10) state.comboMult = 3;
  }
  state.comboUntil = now + 10000;

  const gained = t.score * state.comboMult;
  state.score += gained;
  state.hue = (state.hue + 25) % 360;

  if (state.comboMult > 1) addToast(`COMBO x${state.comboMult}  +${gained}`, '#ffd700');
  else if (food.type !== 'DOT') addToast(`+${gained}`, t.color);

  addParticles(food.x, food.y, t.color, 14);

  if (t.special === 'speed') {
    state.tickMs = 65;
    state.tickBoostUntil = now + 5000;
    addToast('SPEED ⚡', '#00e5ff');
  }
  if (t.special === 'slow') {
    state.tickMs = 180;
    state.tickBoostUntil = now + 5000;
    addToast('SLOW ~', '#39ff14');
  }

  if (state.score > state.best) {
    state.best = state.score;
    localStorage.setItem('neon-snake-best', String(state.best));
  }
  applySkinByScore();

  // добавить стену каждые 30 очков
  if (Math.floor(state.score / 30) > state.wallsSpawned) spawnWall();

  updateHud();
  return false; // еду убираем, змейка растёт
}

function tick() {
  // если в очереди есть направления — берём первое
  if (state.dirQueue.length > 0) {
    state.nextDir = state.dirQueue.shift();
  }
  state.dir = state.nextDir;
  const head = state.snake[0];
  const nx = head.x + state.dir.x;
  const ny = head.y + state.dir.y;

  if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) return gameOver();
  if (state.snake.some(s => s.x === nx && s.y === ny)) return gameOver();
  if (state.walls.some(w => w.x === nx && w.y === ny)) return gameOver();

  state.snake.unshift({ x: nx, y: ny });

  const foodIdx = state.foods.findIndex(f => f.x === nx && f.y === ny);
  if (foodIdx >= 0) {
    const food = state.foods[foodIdx];
    state.foods.splice(foodIdx, 1);
    const skipGrow = eatFood(food);
    if (skipGrow) state.snake.pop(); // бомба: без роста
    spawnFood();
  } else {
    state.snake.pop();
  }

  // сброс комбо по таймауту
  if (performance.now() > state.comboUntil) {
    state.comboMult = 1;
    state.comboCount = 0;
  }
}

function gameOver() {
  state.running = false;
  $finalScore.textContent = state.score;
  $finalBest.textContent = state.best;
  $gameover.classList.remove('hidden');
  // Кнопка «Продолжить за рекламу» — только если SDK готов и есть очки
  const $cont = document.getElementById('btn-continue');
  if ($cont && sdkReady && state.score > 0 && !state.continueUsed) {
    $cont.classList.remove('hidden');
  } else if ($cont) {
    $cont.classList.add('hidden');
  }
}

// --- рендер ---

function drawGrid() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#05010a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= COLS; x++) {
    ctx.beginPath(); ctx.moveTo(x * CELL, 0); ctx.lineTo(x * CELL, canvas.height); ctx.stroke();
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.beginPath(); ctx.moveTo(0, y * CELL); ctx.lineTo(canvas.width, y * CELL); ctx.stroke();
  }
}

function drawWalls() {
  state.walls.forEach(w => {
    const x = w.x * CELL, y = w.y * CELL;
    ctx.save();
    ctx.shadowColor = '#ff2bd6';
    ctx.shadowBlur = 14;
    ctx.fillStyle = 'rgba(255, 43, 214, 0.85)';
    roundRect(ctx, x + 2, y + 2, CELL - 4, CELL - 4, 4);
    ctx.fill();
    ctx.restore();
  });
}

function drawFoods() {
  const now = performance.now();
  state.foods.forEach(f => {
    const t = FOOD_TYPES[f.type];
    const cx = f.x * CELL + CELL / 2;
    const cy = f.y * CELL + CELL / 2;
    const pulse = 0.7 + 0.3 * Math.sin((now + f.born) / 200);
    const r = CELL * t.radius * pulse;

    ctx.save();
    ctx.shadowColor = t.glow;
    ctx.shadowBlur = 22;
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // белое ядро
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.35, 0, Math.PI * 2);
    ctx.fill();

    // лейбл (★, ⚡, ~, ✕)
    if (t.label) {
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 12;
      ctx.shadowColor = t.glow;
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 14px Orbitron, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.label, cx, cy + 1);
    }
    ctx.restore();
  });
}

function drawSnake() {
  const skin = SKINS[state.skinIdx];
  state.snake.forEach((seg, i) => {
    const cx = seg.x * CELL + CELL / 2;
    const cy = seg.y * CELL + CELL / 2;
    let hue;
    if (skin.tint !== undefined) {
      hue = (skin.tint + i * 3) % 360;
    } else {
      hue = (state.hue + i * skin.hueShift) % 360;
    }
    const color = `hsl(${hue}, 100%, 60%)`;
    const glow = `hsl(${hue}, 100%, 70%)`;

    ctx.save();
    ctx.shadowColor = glow;
    ctx.shadowBlur = i === 0 ? skin.headGlow : 14;
    ctx.fillStyle = color;
    const size = CELL - 4;
    roundRect(ctx, cx - size / 2, cy - size / 2, size, size, 6);
    ctx.fill();
    if (i === 0) {
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  });
}

function drawParticles() {
  const now = performance.now();
  state.particles = state.particles.filter(p => now - p.born < p.life);
  state.particles.forEach(p => {
    const age = (now - p.born) / p.life;
    const alpha = 1 - age;
    p.x += p.vx; p.y += p.vy;
    p.vx *= 0.94; p.vy *= 0.94;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 8;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });
}

function drawToasts() {
  const now = performance.now();
  state.toasts = state.toasts.filter(t => now - t.born < t.life);
  state.toasts.forEach((t, i) => {
    const age = (now - t.born) / t.life;
    const alpha = 1 - age;
    const y = 60 + age * -30 + i * 22;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = t.color;
    ctx.shadowBlur = 10;
    ctx.fillStyle = t.color;
    ctx.font = 'bold 16px Orbitron, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(t.text, canvas.width / 2, y);
    ctx.restore();
  });
}

function drawComboBar() {
  const now = performance.now();
  if (state.comboMult <= 1 || now >= state.comboUntil) return;
  const left = (state.comboUntil - now) / 10000;
  const w = canvas.width - 40;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 215, 0, 0.15)';
  ctx.fillRect(20, canvas.height - 12, w, 6);
  ctx.shadowColor = '#ffd700';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#ffd700';
  ctx.fillRect(20, canvas.height - 12, w * left, 6);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function render() {
  drawGrid();
  drawWalls();
  drawFoods();
  drawSnake();
  drawParticles();
  drawComboBar();
  drawToasts();
}

// --- главный цикл ---

function loop(now) {
  if (!state.running) return;
  if (!state.lastTick) state.lastTick = now;
  const t = currentTickMs();
  if (now - state.lastTick >= t) {
    tick();
    state.lastTick = now;
  }
  render();
  requestAnimationFrame(loop);
}

function start() {
  // Fullscreen реклама между попытками (не в первый запуск — сохранено в lastFullscreenAdAt)
  showFullscreenAdIfNeeded();
  reset();
  state.running = true;
  state.lastTick = 0;
  $menu.classList.add('hidden');
  $gameover.classList.add('hidden');
  requestAnimationFrame(loop);
}

// --- управление ---

const KEY_MAP = {
  ArrowUp: { x: 0, y: -1 }, w: { x: 0, y: -1 }, W: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 }, s: { x: 0, y: 1 }, S: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 }, a: { x: -1, y: 0 }, A: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 }, d: { x: 1, y: 0 }, D: { x: 1, y: 0 },
};

// setDir: добавляет направление в очередь (макс 2), с проверкой на разворот
// относительно ПОСЛЕДНЕГО направления в цепочке (dir + очередь), а не только текущего.
function setDir(nd) {
  // последнее известное направление (что применится дальше)
  let last = state.dir;
  if (state.dirQueue.length > 0) last = state.dirQueue[state.dirQueue.length - 1];
  else last = state.nextDir;
  // запрет разворота на 180°
  if (nd.x === -last.x && nd.y === -last.y) return;
  // не дублируем то же направление
  if (nd.x === last.x && nd.y === last.y) return;
  // если игра не идёт — нет смысла копить очередь
  if (!state.running) return;
  // если очередь пуста и до тика ещё далеко — обновляем nextDir (быстро применится)
  if (state.dirQueue.length === 0) {
    state.nextDir = nd;
    return;
  }
  // копим в очередь (максимум 2 — чтобы змейка не улетала своим ходом)
  if (state.dirQueue.length < 2) state.dirQueue.push(nd);
}

window.addEventListener('keydown', (e) => {
  const nd = KEY_MAP[e.key];
  if (nd) { e.preventDefault(); setDir(nd); }
});

// свайпы по ВСЕМУ экрану, а не только по canvas
let touchStart = null;
document.addEventListener('touchstart', (e) => {
  // не мешаем нажатиям на кнопки/оверлеи
  if (e.target.closest('button')) return;
  const t = e.changedTouches[0];
  touchStart = { x: t.clientX, y: t.clientY, t: performance.now() };
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  // блокируем pull-to-refresh и скролл на всём экране пока идёт игра
  if (state.running) e.preventDefault();
}, { passive: false });

document.addEventListener('touchend', (e) => {
  if (!touchStart) return;
  if (e.target.closest('button')) { touchStart = null; return; }
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStart.x;
  const dy = t.clientY - touchStart.y;
  const THRESHOLD = 18;
  if (Math.abs(dx) < THRESHOLD && Math.abs(dy) < THRESHOLD) { touchStart = null; return; }
  if (Math.abs(dx) > Math.abs(dy)) setDir({ x: dx > 0 ? 1 : -1, y: 0 });
  else setDir({ x: 0, y: dy > 0 ? 1 : -1 });
  touchStart = null;
}, { passive: true });

document.getElementById('btn-start').addEventListener('click', start);
document.getElementById('btn-restart').addEventListener('click', start);

// Продолжить после game over за просмотр rewarded video —
// респавним в свободном месте с безопасным направлением.
function respawnAfterContinue() {
  // 1. Выбираем длину: минимум 3, вычитаем 5 сегментов
  const newLen = Math.max(3, state.snake.length - 5);

  // 2. Находим безопасную клетку — центр или рядом с ним
  const cx = Math.floor(COLS / 2);
  const cy = Math.floor(ROWS / 2);

  // Функция: есть ли препятствие в клетке (стены, еда трогать не надо)
  const blocked = (x, y) => state.walls.some(w => w.x === x && w.y === y);

  // Ищем свободное место в порядке: центр, потом по спирали наружу
  let head = null;
  const tried = new Set();
  for (let r = 0; r < Math.max(COLS, ROWS); r++) {
    for (let dy = -r; dy <= r && !head; dy++) {
      for (let dx = -r; dx <= r && !head; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx, y = cy + dy;
        if (x < 1 || x >= COLS - 1 || y < 1 || y >= ROWS - 1) continue;
        const key = `${x},${y}`;
        if (tried.has(key)) continue;
        tried.add(key);
        if (blocked(x, y)) continue;
        // Проверяем что можно вытянуть тело в одном из 4 направлений
        for (const [dir, tailDx, tailDy] of [
          [{x:1,y:0}, -1, 0],   // движемся вправо, хвост влево
          [{x:-1,y:0}, 1, 0],   // движемся влево, хвост вправо
          [{x:0,y:1}, 0, -1],   // движемся вниз, хвост вверх
          [{x:0,y:-1}, 0, 1],   // движемся вверх, хвост вниз
        ]) {
          let ok = true;
          const segs = [{x, y}];
          for (let i = 1; i < newLen; i++) {
            const sx = x + tailDx * i, sy = y + tailDy * i;
            if (sx < 0 || sx >= COLS || sy < 0 || sy >= ROWS || blocked(sx, sy)) { ok = false; break; }
            segs.push({x: sx, y: sy});
          }
          // Также проверяем что перед головой нет стены на 2 клетки вперёд
          const front1 = {x: x + dir.x, y: y + dir.y};
          const front2 = {x: x + dir.x * 2, y: y + dir.y * 2};
          if (front1.x < 0 || front1.x >= COLS || front1.y < 0 || front1.y >= ROWS) ok = false;
          if (ok && (blocked(front1.x, front1.y) || blocked(front2.x, front2.y))) ok = false;
          if (ok) {
            head = { segs, dir };
            break;
          }
        }
      }
    }
    if (head) break;
  }

  // Fallback: если ничего не нашли — просто в центр, направление вправо, без стен
  if (!head) {
    state.walls = []; // сносим стены как крайняя мера
    head = {
      segs: Array.from({length: newLen}, (_, i) => ({x: cx - i, y: cy})),
      dir: {x: 1, y: 0}
    };
  }

  state.snake = head.segs;
  state.dir = head.dir;
  state.nextDir = head.dir;
  state.dirQueue = [];
  state.comboCount = 0;
  state.comboMult = 1;
  state.comboUntil = 0;
  state.tickMs = BASE_TICK;
  state.tickBoostUntil = 0;
  state.continueUsed = true;
  addToast('CONTINUE!', '#39ff14');
}

document.getElementById('btn-continue').addEventListener('click', () => {
  showRewardedContinue((rewarded) => {
    if (!rewarded) return;
    respawnAfterContinue();
    state.running = true;
    state.lastTick = 0;
    $gameover.classList.add('hidden');
    document.getElementById('btn-continue').classList.add('hidden');
    requestAnimationFrame(loop);
  });
});

reset();
render();

// Neon Snake — базовая механика + неоновый визуал

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const CELL = 24;                     // размер клетки
const COLS = canvas.width / CELL;    // 20
const ROWS = canvas.height / CELL;   // 20
const TICK_MS = 110;                 // скорость (мс между шагами)

// Состояние игры
const state = {
  snake: [],
  dir: { x: 1, y: 0 },
  nextDir: { x: 1, y: 0 },
  food: null,
  score: 0,
  best: parseInt(localStorage.getItem('neon-snake-best') || '0', 10),
  running: false,
  lastTick: 0,
  hue: 180, // начальный оттенок радужной змейки
};

// UI
const $score = document.getElementById('score');
const $best = document.getElementById('best');
const $finalScore = document.getElementById('final-score');
const $finalBest = document.getElementById('final-best');
const $menu = document.getElementById('menu');
const $gameover = document.getElementById('gameover');

$best.textContent = state.best;

// --- игра ---

function reset() {
  state.snake = [
    { x: 8, y: 10 },
    { x: 7, y: 10 },
    { x: 6, y: 10 },
  ];
  state.dir = { x: 1, y: 0 };
  state.nextDir = { x: 1, y: 0 };
  state.score = 0;
  state.hue = 180;
  spawnFood();
  updateHud();
}

function spawnFood() {
  while (true) {
    const x = Math.floor(Math.random() * COLS);
    const y = Math.floor(Math.random() * ROWS);
    if (!state.snake.some(s => s.x === x && s.y === y)) {
      state.food = { x, y };
      return;
    }
  }
}

function updateHud() {
  $score.textContent = state.score;
  $best.textContent = state.best;
}

function tick() {
  state.dir = state.nextDir;
  const head = state.snake[0];
  const nx = head.x + state.dir.x;
  const ny = head.y + state.dir.y;

  // выход за границы
  if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) {
    return gameOver();
  }
  // столкновение с телом
  if (state.snake.some(s => s.x === nx && s.y === ny)) {
    return gameOver();
  }

  const newHead = { x: nx, y: ny };
  state.snake.unshift(newHead);

  // еда съедена?
  if (nx === state.food.x && ny === state.food.y) {
    state.score += 1;
    state.hue = (state.hue + 25) % 360;
    if (state.score > state.best) {
      state.best = state.score;
      localStorage.setItem('neon-snake-best', String(state.best));
    }
    updateHud();
    spawnFood();
  } else {
    state.snake.pop();
  }
}

function gameOver() {
  state.running = false;
  $finalScore.textContent = state.score;
  $finalBest.textContent = state.best;
  $gameover.classList.remove('hidden');
}

// --- рендер ---

function drawGrid() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#05010a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= COLS; x++) {
    ctx.beginPath();
    ctx.moveTo(x * CELL, 0);
    ctx.lineTo(x * CELL, canvas.height);
    ctx.stroke();
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.beginPath();
    ctx.moveTo(0, y * CELL);
    ctx.lineTo(canvas.width, y * CELL);
    ctx.stroke();
  }
}

function drawFood() {
  const f = state.food;
  const cx = f.x * CELL + CELL / 2;
  const cy = f.y * CELL + CELL / 2;
  // пульсация: 0..1 по синусу
  const pulse = 0.7 + 0.3 * Math.sin(performance.now() / 200);
  const r = (CELL / 2 - 4) * pulse;

  ctx.save();
  ctx.shadowColor = '#ff2bd6';
  ctx.shadowBlur = 20;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.shadowBlur = 40;
  ctx.fillStyle = '#ff2bd6';
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSnake() {
  state.snake.forEach((seg, i) => {
    const cx = seg.x * CELL + CELL / 2;
    const cy = seg.y * CELL + CELL / 2;
    // радужная змейка: каждый сегмент своего оттенка
    const hue = (state.hue + i * 8) % 360;
    const color = `hsl(${hue}, 100%, 60%)`;
    const glow = `hsl(${hue}, 100%, 70%)`;

    ctx.save();
    ctx.shadowColor = glow;
    ctx.shadowBlur = i === 0 ? 22 : 14;
    ctx.fillStyle = color;
    const size = CELL - 4;
    const r = 6; // скруглённые углы
    roundRect(ctx, cx - size / 2, cy - size / 2, size, size, r);
    ctx.fill();

    // светящееся ядро головы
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
  drawFood();
  drawSnake();
}

// --- главный цикл ---

function loop(now) {
  if (!state.running) return;
  if (!state.lastTick) state.lastTick = now;
  if (now - state.lastTick >= TICK_MS) {
    tick();
    state.lastTick = now;
  }
  render();
  requestAnimationFrame(loop);
}

function start() {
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

function setDir(nd) {
  // запретить разворот на 180°
  if (nd.x === -state.dir.x && nd.y === -state.dir.y) return;
  state.nextDir = nd;
}

window.addEventListener('keydown', (e) => {
  const nd = KEY_MAP[e.key];
  if (nd) {
    e.preventDefault();
    setDir(nd);
  }
});

// свайпы для мобильных
let touchStart = null;
canvas.addEventListener('touchstart', (e) => {
  const t = e.changedTouches[0];
  touchStart = { x: t.clientX, y: t.clientY };
}, { passive: true });
canvas.addEventListener('touchend', (e) => {
  if (!touchStart) return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStart.x;
  const dy = t.clientY - touchStart.y;
  if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return;
  if (Math.abs(dx) > Math.abs(dy)) {
    setDir({ x: dx > 0 ? 1 : -1, y: 0 });
  } else {
    setDir({ x: 0, y: dy > 0 ? 1 : -1 });
  }
  touchStart = null;
}, { passive: true });

document.getElementById('btn-start').addEventListener('click', start);
document.getElementById('btn-restart').addEventListener('click', start);

// нарисовать начальный кадр (за меню)
reset();
render();

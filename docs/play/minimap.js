// 지도 오버레이: 현재 맵의 미니맵과 주인공 위치 점을 띄운다. 창을 끌어 옮기고 모서리로 크기를 바꾼다.
// 위치는 엔진 api.getLocation() 이 있으면 그 값을 쓰고, 없는 옛 엔진에서는 wasm 힙(HEAPU32)에서 [map_id, position_x, position_y] 연속 3워드(=rpg::SaveLocation 꼴)를
// 스캔해 읽는다. 실행마다 주소가 바뀌고, 같은 꼴이 NPC·정적 데이터에도 많으므로:
//   1) 힌트(expect: 세이브·새 게임의 시작 위치)가 있으면 그 값과 같은 꼴부터 찾는다
//   2) 후보가 여럿이면 방향키와 함께 움직이는 쪽(주인공)을 가린다. NPC는 키가 없어도 제멋대로 움직인다
//   3) 힌트가 없으면(타이틀에서 바로 시작) 전체 스캔으로 2) 만으로 가린다
// 가린 인덱스는 맵 크기 범위를 벗어날 때만 다시 스캔한다. 타이틀 화면에선 구조체가 해제돼 garbage 가
// 읽히니 범위 검사로만 가려진다. 키보드는 가로채지 않는다 — 방향키는 눌림만 읽고, Esc 는 게임 그림과 겹칠 때만 닫는다.

const CELL = 3;          // 미니맵 칸 하나의 그림 크기(px)
const TICK = 200;        // 위치 읽기 간격(ms)
const LOCK_SCORE = 4;    // 이 만큼 방향과 함께 움직인 후보만 주인공으로 믿는다
const GRACE_TICKS = 15;  // 게임이 맵을 읽을 때까지 기다리는 동안(이 횟수 전엔) 힌트를 버리지 않는다
const DIR = { ArrowUp: 8, ArrowDown: 2, ArrowLeft: 4, ArrowRight: 6 };  // RM2K 방향 번호
const STORE = "lostsaga-minimap";
const EDGE = 4;          // .stage 가장자리에서 띄우는 거리(px)
const INSET = 8;         // 저장한 자리가 없을 때 게임 화면 왼쪽 위에서 띄우는 거리(px)
const RATIO = 0.6;       // 기본 한도: 게임 화면 너비·높이의 60%
const SIZE_MIN = 80;     // 크기 손잡이로 줄일 수 있는 맵 긴 변의 최소(px)
const SIZE_MAX = 1200;   // 크기 손잡이로 늘릴 수 있는 맵 긴 변의 최대(px)
const NEAR = 12;         // 이 칸 안에서 가장 가까운 장소는 이름을 먼저 적는다
const LABEL_H = 12;      // 장소 이름 한 줄 높이(px)
const LABEL_GAP = 4;     // 장소 표시와 이름 사이(px)
let host = null, screenEl = null, box = null, mapEl = null, cvs = null, dot = null, nameEl = null, sizeEl = null, ctx = null;
let placesEl = null, labelKey = "";  // 장소 이름 층, 마지막으로 놓은 상태(맵·크기·가까운 곳)
let chart = { portrait: {}, landscape: {} };  // { portrait: {x, y, s}, landscape: {x, y, s} }
let drag = null, resize = null;  // 끄는 중·크기 바꾸는 중인 포인터
let player = null;       // EasyRPG 플레이어 모듈 (setPlayer 로 나중에 넣는다)
let data = null;         // minimap.json { "<맵id>": {n, w, h, d, p?: [[x, y, 이름, 종류]]}, start: [map, x, y] }
let loadingData = false;
let idx = -1;            // 캐시한 힙 인덱스 (주인공의 map_id 칸)
let hint = null;         // 시작 위치 힌트 [map, x, y]
let hintMiss = 0;
let ticks = 0;           // locate 를 돈 횟수 — 게임이 맵을 읽기 전엔 힌트를 버리지 않게 유예를 준다
let heldDir = 0;         // 지금 눌린 방향키
let scores = null;       // 후보 가리기 점수 (후보 인덱스 → 점수)
let prev = new Map();    // 후보 인덱스 → 지난 칸 [x, y]
let shown = { map: 0, x: 0, y: 0 };
let timer = 0;
let open = false;

// 방향은 pad.js 와 같이 지금 화면 방향(matchMedia)으로 나눈다
const orient = () => (matchMedia("(orientation: portrait)").matches ? "portrait" : "landscape");
const inRange = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

function readStore() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE));
    if (!v || typeof v !== "object" || Array.isArray(v)) return { portrait: {}, landscape: {} };
    return v;
  } catch {
    return { portrait: {}, landscape: {} };
  }
}
// 저장한 방향 칸을 검사한다: 숫자·범위가 맞는 값만 쓴다
function saved(o) {
  const e = chart?.[o];
  if (!e || typeof e !== "object" || Array.isArray(e)) return { x: null, y: null, s: null };
  return {
    x: inRange(e.x, 0, 1) ? e.x : null,
    y: inRange(e.y, 0, 1) ? e.y : null,
    s: inRange(e.s, SIZE_MIN, SIZE_MAX) ? e.s : null,
  };
}
// 지금 자리를 비율(x,y)과 크기 한도(s)로 이 방향 칸에 저장한다. s 를 안 주면 저장해 둔 s 를 남긴다
function save(sValue) {
  if (!host || !box) return;
  const sr = host.getBoundingClientRect(), br = box.getBoundingClientRect();
  const rangeX = host.clientWidth - box.offsetWidth - EDGE * 2;
  const rangeY = host.clientHeight - box.offsetHeight - EDGE * 2;
  const x = rangeX > 0 ? Math.min(1, Math.max(0, (br.left - sr.left - EDGE) / rangeX)) : 0;
  const y = rangeY > 0 ? Math.min(1, Math.max(0, (br.top - sr.top - EDGE) / rangeY)) : 0;
  const o = orient();
  const prev = saved(o);
  const e = { x, y };
  const s = sValue === undefined ? prev.s : inRange(sValue, SIZE_MIN, SIZE_MAX) ? sValue : null;
  if (s !== null) e.s = s;
  chart = { ...(chart && typeof chart === "object" ? chart : {}), [o]: e };
  try {
    localStorage.setItem(STORE, JSON.stringify(chart));
  } catch {}
}

// 크기와 자리를 정한다. 창 열기·맵/이름 바뀜·stage/screen 크기 바뀜·끄는 중에 부른다
function place() {
  if (!host || !box?.offsetWidth) return;  // 닫혔거나 전투 중이라 숨었으면 잴 수 없다
  const stageW = host.clientWidth, stageH = host.clientHeight;
  if (!stageW || !stageH) return;
  const d = data?.[shown.map];
  if (d) {
    const imgW = d.w * CELL, imgH = d.h * CELL;
    const longSide = Math.max(imgW, imgH);
    const o = saved(orient());
    const sLimit = resize ? resize.s : o.s;
    const sw = screenEl?.clientWidth || stageW, sh = screenEl?.clientHeight || stageH;
    let scale = sLimit !== null ? sLimit / longSide : Math.min(sw * RATIO / imgW, sh * RATIO / imgH);
    scale = Math.min(1, scale);
    const chromeH = 8 + 10 + 2 + 4 + (nameEl.offsetHeight || 16);  // 위·아래 여백 + 테두리 + 줄 간격 + 이름 줄
    let availW = stageW - EDGE * 2 - 22;  // 좌우 여백 + 테두리
    let availH = stageH - EDGE * 2 - chromeH;
    if (resize) {
      availW = stageW - resize.left - EDGE - 22;  // 크기를 바꾸는 동안 왼쪽 위 자리는 그대로 둔다
      availH = stageH - resize.top - EDGE - chromeH;
    }
    if (availW > 0) scale = Math.min(scale, availW / imgW);
    if (availH > 0) scale = Math.min(scale, availH / imgH);
    const w = Math.max(0, imgW * scale), h = Math.max(0, imgH * scale);
    mapEl.style.width = `${w}px`;
    mapEl.style.height = `${h}px`;
    nameEl.style.maxWidth = `${Math.max(w, 150)}px`;
    mapEl.classList.toggle("shrunk", scale < 1);
    drawPlaces(d, w, h);
    sizeEl.hidden = longSide <= SIZE_MIN;
  }
  const bw = box.offsetWidth, bh = box.offsetHeight;
  const maxX = Math.max(EDGE, stageW - bw - EDGE);
  const maxY = Math.max(EDGE, stageH - bh - EDGE);
  let left, top;
  if (drag) {
    left = Math.min(maxX, Math.max(EDGE, drag.x));
    top = Math.min(maxY, Math.max(EDGE, drag.y));
  } else if (resize) {
    left = Math.min(maxX, Math.max(EDGE, resize.left));
    top = Math.min(maxY, Math.max(EDGE, resize.top));
  } else {
    const o = saved(orient());
    if (o.x !== null && o.y !== null) {
      const rangeX = Math.max(0, stageW - bw - EDGE * 2);
      const rangeY = Math.max(0, stageH - bh - EDGE * 2);
      left = EDGE + o.x * rangeX;
      top = EDGE + o.y * rangeY;
    } else {
      const sr = host.getBoundingClientRect(), gr = screenEl.getBoundingClientRect();
      left = gr.left - sr.left + INSET;
      top = gr.top - sr.top + INSET;
    }
    left = Math.min(maxX, Math.max(EDGE, left));
    top = Math.min(maxY, Math.max(EDGE, top));
  }
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
}

// Esc 로 닫을지: 지도 창이 실제 게임 그림(canvas 안 가운데 4:3)과 겹칠 때만 닫는다
function overGame() {
  if (!box || box.hidden || !screenEl) return false;
  const c = screenEl.querySelector("canvas");
  if (!c) return false;
  const r = c.getBoundingClientRect();
  if (!r.width || !r.height) return false;
  const w = Math.min(r.width, r.height * 4 / 3), h = w * 3 / 4;
  const l = r.left + (r.width - w) / 2, t = r.top + (r.height - h) / 2;
  const b = box.getBoundingClientRect();
  return b.right > l && b.left < l + w && b.bottom > t && b.top < t + h;
}

function mount(stage, screen) {
  host = stage;
  screenEl = screen;
  chart = readStore();
  box = document.createElement("div");
  box.className = "minimap";
  box.hidden = true;
  box.innerHTML = `<button type="button" class="minimap-close" aria-label="지도 닫기">✕</button>
    <span class="minimap-name"></span>
    <span class="minimap-map"><canvas class="minimap-cvs"></canvas><span class="minimap-places"></span><i class="minimap-dot"></i></span>
    <i class="minimap-size" aria-hidden="true"></i>`;
  host.append(box);
  nameEl = box.querySelector(".minimap-name");
  dot = box.querySelector(".minimap-dot");
  mapEl = box.querySelector(".minimap-map");
  cvs = box.querySelector(".minimap-cvs");
  placesEl = box.querySelector(".minimap-places");
  sizeEl = box.querySelector(".minimap-size");
  ctx = cvs.getContext("2d");
  box.querySelector(".minimap-close").onclick = () => {
    hide();
    screenEl?.querySelector("canvas")?.focus();  // 닫기 버튼에 남은 포커스로 스페이스가 게임에 가지 않게
  };
  // 창을 끌거나 모서리로 크기를 바꾼다. 주 버튼·첫 포인터만, 닫기 버튼은 뺀다
  box.addEventListener("mousedown", (e) => e.preventDefault());  // 캔버스 포커스를 잃지 않게
  box.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.isPrimary === false || drag || resize) return;
    if (e.target.closest(".minimap-close")) return;
    const br = box.getBoundingClientRect();
    if (e.target.closest(".minimap-size")) {
      const d = data?.[shown.map];
      if (!d) return;
      const imgW = d.w * CELL, imgH = d.h * CELL, longSide = Math.max(imgW, imgH);
      const w = mapEl.offsetWidth, h = mapEl.offsetHeight;
      if (longSide <= SIZE_MIN || !w || !h) return;
      const sr = host.getBoundingClientRect();
      const startS = Math.max(w, h);
      resize = {
        id: e.pointerId, startX: e.clientX, startY: e.clientY, left: br.left - sr.left, top: br.top - sr.top,
        w, h, longSide, startS, s: startS, moved: false,
      };
    } else {
      const sr = host.getBoundingClientRect();
      drag = { id: e.pointerId, offX: e.clientX - br.left, offY: e.clientY - br.top,
        x: br.left - sr.left, y: br.top - sr.top, moved: false };
      box.classList.add("dragging");
    }
    try { box.setPointerCapture(e.pointerId); } catch {}
  });
  window.addEventListener("pointermove", (e) => {
    if (drag && e.pointerId === drag.id) {
      const sr = host.getBoundingClientRect();
      const x = e.clientX - sr.left - drag.offX, y = e.clientY - sr.top - drag.offY;
      if (x !== drag.x || y !== drag.y) drag.moved = true;
      drag.x = x;
      drag.y = y;
      place();
    } else if (resize && e.pointerId === resize.id) {
      const dx = e.clientX - resize.startX, dy = e.clientY - resize.startY;
      if (dx || dy) resize.moved = true;
      const denom = resize.w * resize.w + resize.h * resize.h;
      const factor = 1 + (dx * resize.w + dy * resize.h) / denom;
      const hi = Math.min(SIZE_MAX, resize.longSide);
      const s = Math.round(Math.min(hi, Math.max(SIZE_MIN, resize.startS * factor)));
      if (s !== resize.s) resize.s = s;
      place();
    }
  });
  const end = (e, cancelled) => {
    if (drag && e.pointerId === drag.id) {
      const d = drag;
      drag = null;
      box.classList.remove("dragging");
      try { box.releasePointerCapture(e.pointerId); } catch {}
      if (d.moved && !cancelled) save();
      place();
    } else if (resize && e.pointerId === resize.id) {
      const r = resize;
      resize = null;
      try { box.releasePointerCapture(e.pointerId); } catch {}
      if (r.moved && !cancelled) save(r.s);
      place();
    }
  };
  window.addEventListener("pointerup", (e) => end(e, false));
  window.addEventListener("pointercancel", (e) => end(e, true));
  // 방향키 눌림은 게임 입력을 건드리지 않고 읽어서 주인공 가리기에 쓴다
  for (const type of ["keydown", "keyup"]) {
    document.addEventListener(type, (e) => {
      const d = DIR[e.key];
      if (d === undefined) return;
      heldDir = type === "keydown" ? d : 0;
    });
  }
  // Esc 는 게임 그림과 겹칠 때만 닫는다 (게임 메뉴 키라 화면 밖에 둔 지도는 열어 둔다)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open && overGame()) hide();
  });
  new ResizeObserver(place).observe(host);
  if (screenEl) new ResizeObserver(place).observe(screenEl);
}

function setPlayer(p) { player = p; }

// 주인공의 시작 위치를 알려 준다 (세이브에서 불러올 때: 런처가 세이브의 위치를 넣는다)
function expect(map, x, y) { hint = [map, x, y]; hintMiss = 0; idx = -1; }
// 새 게임 시작 위치는 minimap.json 에 같이 들어 있다 (build.py 가 lmt 트리에서 뽑아 둔다)
async function expectStart() {
  await ensureData();
  if (data?.start) expect(data.start[0], data.start[1], data.start[2]);
}

// 지도 데이터는 처음 열 때 한 번만 받는다.
async function ensureData() {
  if (data || loadingData) return;
  loadingData = true;
  try {
    data = await fetch("minimap.json").then((r) => r.json());
  } catch (e) {
    console.warn("[minimap] minimap.json 받기 실패", e);
  }
  loadingData = false;
}

const inMap = (m, x, y) => data[m] && x < data[m].w && y < data[m].h;
// Game_Character 인스턴스 안의 꼴만 남긴다: i-2 칸(자기 구조체를 가리키는 포인터)이 힙 안 값인지 본다 —
// 맵 트리·적 그룹 표 같은 정적 데이터에도 같은 꼴이 잔뜩 있다.
const looksLive = (H, i) => { const p = H[i - 2]; return p > H.length && p < H.length * 4; };

function scan(H, want) {
  const out = [];
  for (let i = 2; i < H.length - 2; i++) {
    const m = H[i], x = H[i + 1], y = H[i + 2];
    if (!inMap(m, x, y) || !looksLive(H, i)) continue;
    if (want && (m !== want[0] || x !== want[1] || y !== want[2])) continue;
    out.push(i);
  }
  return out;
}

function locate() {
  if (!data) return;
  // 자체 빌드 엔진은 주인공 위치를 바로 알려 준다 (player/README.md). 옛 엔진만 힙을 뒤진다
  const api = player?.api;
  if (typeof api?.getLocation === "function") {
    const loc = api.getLocation();
    if (!loc) return;  // 타이틀·로고 화면
    const [m, x, y] = loc.split(",").map(Number);
    if (inMap(m, x, y)) set(m, x, y);
    return;
  }
  const H = player?.HEAPU32;
  if (!H) return;
  ticks++;
  // 캐시한 인덱스가 아직 맵 크기 안의 값이면 스캔 없이 쓴다
  if (idx >= 0 && idx + 3 < H.length && inMap(H[idx], H[idx + 1], H[idx + 2])) {
    set(H[idx], H[idx + 1], H[idx + 2]);
    return;
  }
  idx = -1;
  // 힌트와 같은 꼴을 먼저 본다. 게임이 맵을 읽기 전엔 힌트를 버리지 않고, 충분히 지났어도
  // 계속 못 찾으면(시작 뒤 이미 걷기 시작했으면) 힌트를 버리고 전체 스캔으로 간다
  let list = hint ? scan(H, hint) : [];
  if (hint) {
    if (list.length) hintMiss = 0;
    else if (ticks > GRACE_TICKS && ++hintMiss > 3) { hint = null; list = []; }
    else { showHint(); return; }  // 맵을 아직 못 읽었거나 옮기기 전 — 힌트 자리를 임시로 보여 준다
  }
  if (!list.length) list = scan(H, null);
  if (!list.length) return;  // 못 찾으면(타이틀 화면 등) 그대로 둔다
  if (list.length === 1) { lock(H, list[0]); return; }
  // 여럿이면 주인공을 가린다: 누른 방향으로 움직이거나 방향을 돌리면 점수를 얻고, 키가 없는데 움직이면(NPC) 잃는다
  scores ??= new Map();
  let best = -1, bestScore = 0;
  for (const i of list) {
    const x = H[i + 1], y = H[i + 2], p = prev.get(i);
    let s = scores.get(i) ?? 0;
    if (p) {
      const dx = x - p[0], dy = y - p[1], moved = dx !== 0 || dy !== 0;
      const dirv = H[i + 3] <= 8 ? H[i + 3] : 0;
      if (heldDir && (dirv === heldDir || (dx === (heldDir === 6) - (heldDir === 4) && dy === (heldDir === 2) - (heldDir === 8)))) s += 2;
      else if (!heldDir && moved) s -= 1;
    }
    scores.set(i, s);
    prev.set(i, [x, y]);
    if (s > bestScore) { bestScore = s; best = i; }
  }
  if (best >= 0 && bestScore >= LOCK_SCORE) { lock(H, best); return; }
  // 아직 가리지 못했으면 점수가 양수인 후보만 임시로 보여 준다 — 정적 데이터는 안 보인다
  if (bestScore > 0) set(H[best], H[best + 1], H[best + 2]);
}

// 힌트 자리를 임시로 보여 준다 (힙에서 아직 못 찾았을 때)
function showHint() {
  if (hint) set(hint[0], hint[1], hint[2]);
}

function lock(H, i) {
  idx = i;
  scores = null;
  prev.clear();
  hint = null;
  set(H[idx], H[idx + 1], H[idx + 2]);
}

function set(map, x, y) {
  if (shown.map === map && shown.x === x && shown.y === y) return;
  if (shown.map !== map) drawMap(map);
  shown = { map, x, y };
  const d = data[map];
  if (!d) return;
  dot.style.left = `${(x + 0.5) / d.w * 100}%`;
  dot.style.top = `${(y + 0.5) / d.h * 100}%`;
  nameEl.textContent = `${d.n} (${x}, ${y})`;
  place();  // 이름 폭으로 창 폭이 달라질 수 있다
}

// 맵이 바뀔 때만 미니맵 전체를 다시 그린다. 걸을 수 있는 칸은 밝게, 벽은 어둡게.
function drawMap(map) {
  const d = data[map];
  if (!d) return;
  const bits = atob(d.d);
  cvs.width = d.w * CELL;
  cvs.height = d.h * CELL;
  for (let y = 0; y < d.h; y++) {
    for (let x = 0; x < d.w; x++) {
      const i = y * d.w + x;
      const on = (bits.charCodeAt(i >> 3) >> (i & 7)) & 1;
      ctx.fillStyle = on ? "#c8cdd6" : "#2c313c";
      ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
    }
  }
}

// 장소 표시와 이름을 놓는다. 이름끼리 겹치면 뒤의 것은 표시만 남고, 창을 키우면 더 나온다.
// 놓는 순서: 가장 가까운 곳 → 나가는 길·건물 → 상점. 종류 0 건물, 1 나가는 길, 2 상점 (스튜디오 places.py)
function drawPlaces(d, w, h) {
  const list = d.p ?? [];
  let near = -1, best = NEAR;
  list.forEach(([x, y], i) => {
    const far = Math.hypot(x - shown.x, y - shown.y);
    if (far <= best) { best = far; near = i; }
  });
  const key = `${shown.map}|${Math.round(w)}|${Math.round(h)}|${near}`;
  if (key === labelKey) return;
  labelKey = key;
  const order = list.map((_, i) => i).sort((a, b) => (b === near) - (a === near) || (list[a][3] === 2) - (list[b][3] === 2) || a - b);
  const nodes = [], used = [];
  const at = (x, y) => [(x + 0.5) / d.w * w, (y + 0.5) / d.h * h];
  const dots = [...list, [shown.x, shown.y]].map(([x, y]) => at(x, y));
  for (const i of order) {
    const [, , name, kind] = list[i];
    const [x, y] = dots[i];
    const cls = ["", " exit", " shop"][kind] + (i === near ? " near" : "");
    const mark = document.createElement("i");
    mark.className = `minimap-mark${cls}`;
    mark.style.left = `${x}px`;
    mark.style.top = `${y}px`;
    nodes.push(mark);
    const tw = textWidth(name), cx = Math.min(w - tw, Math.max(0, x - tw / 2)), cy = y - LABEL_H / 2;
    const free = [[cx, y - LABEL_GAP - LABEL_H], [cx, y + LABEL_GAP], [x + LABEL_GAP, cy], [x - LABEL_GAP - tw, cy]].filter(([l, t]) =>
      l >= 0 && t >= 0 && l + tw <= w && t + LABEL_H <= h
      && !used.some((u) => l < u[0] + u[2] + 2 && u[0] < l + tw + 2 && t < u[1] + LABEL_H && u[1] < t + LABEL_H));
    // 다른 표시와 주인공 점을 안 가리는 자리부터
    const covers = ([l, t]) => dots.filter(([mx, my]) => mx > l - 2 && mx < l + tw + 2 && my > t - 1 && my < t + LABEL_H + 1).length;
    const spot = free.sort((a, b) => covers(a) - covers(b))[0];
    if (!spot) continue;
    used.push([...spot, tw]);
    const el = document.createElement("span");
    el.className = `minimap-label${cls}`;
    el.textContent = name;
    el.style.left = `${spot[0]}px`;
    el.style.top = `${spot[1]}px`;
    nodes.push(el);
  }
  placesEl.replaceChildren(...nodes);
}
const widths = new Map();
let measure = null;
function textWidth(name) {
  if (!widths.has(name)) {
    measure ??= document.createElement("canvas").getContext("2d");
    measure.font = `600 10px ${getComputedStyle(box).fontFamily}`;
    widths.set(name, Math.ceil(measure.measureText(name).width) + 2);
  }
  return widths.get(name);
}

function show() {
  if (!box) return;
  open = true;
  box.hidden = false;
  place();
  ensureData().then(() => { locate(); place(); });
  clearInterval(timer);
  timer = setInterval(locate, TICK);
  onchange?.(true);
}
function hide() {
  open = false;
  if (box) box.hidden = true;
  clearInterval(timer);
  onchange?.(false);
}
function toggle() { open ? hide() : show(); }

let onchange = null;  // 버튼 aria-pressed 를 맞추려고 app.js 가 넣는다
export const Minimap = {
  mount, setPlayer, expect, expectStart, show, hide, toggle,
  set onchange(fn) { onchange = fn; },
  get open() { return open; },
};

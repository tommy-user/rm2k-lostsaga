// 지도 오버레이: 게임 화면 위에 현재 맵의 미니맵과 주인공 위치 점을 띄운다.
// 위치는 엔진 api.getLocation() 이 있으면 그 값을 쓰고, 없는 옛 엔진에서는 wasm 힙(HEAPU32)에서 [map_id, position_x, position_y] 연속 3워드(=rpg::SaveLocation 꼴)를
// 스캔해 읽는다. 실행마다 주소가 바뀌고, 같은 꼴이 NPC·정적 데이터에도 많으므로:
//   1) 힌트(expect: 세이브·새 게임의 시작 위치)가 있으면 그 값과 같은 꼴부터 찾는다
//   2) 후보가 여럿이면 방향키와 함께 움직이는 쪽(주인공)을 가린다. NPC는 키가 없어도 제멋대로 움직인다
//   3) 힌트가 없으면(타이틀에서 바로 시작) 전체 스캔으로 2) 만으로 가린다
// 가린 인덱스는 맵 크기 범위를 벗어날 때만 다시 스캔한다. 타이틀 화면에선 구조체가 해제돼 garbage 가
// 읽히니 범위 검사로만 가려진다. 키보드는 가로채지 않는다 — 방향키는 눌림만 읽고, Esc 닫기만 본다.

const CELL = 3;          // 미니맵 칸 하나의 그림 크기(px)
const TICK = 200;        // 위치 읽기 간격(ms)
const LOCK_SCORE = 4;    // 이 만큼 방향과 함께 움직인 후보만 주인공으로 믿는다
const GRACE_TICKS = 15;  // 게임이 맵을 읽을 때까지 기다리는 동안(이 횟수 전엔) 힌트를 버리지 않는다
const DIR = { ArrowUp: 8, ArrowDown: 2, ArrowLeft: 4, ArrowRight: 6 };  // RM2K 방향 번호
let host = null, box = null, cvs = null, dot = null, nameEl = null, ctx = null;
let player = null;       // EasyRPG 플레이어 모듈 (setPlayer 로 나중에 넣는다)
let data = null;         // minimap.json { "<맵id>": {n, w, h, d}, start: [map, x, y] }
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

function mount(h) {
  host = h;
  box = document.createElement("div");
  box.className = "minimap";
  box.hidden = true;
  box.innerHTML = `<button type="button" class="minimap-close" aria-label="지도 닫기">✕</button>
    <span class="minimap-name"></span>
    <span class="minimap-map"><canvas class="minimap-cvs"></canvas><i class="minimap-dot"></i></span>`;
  host.append(box);
  nameEl = box.querySelector(".minimap-name");
  dot = box.querySelector(".minimap-dot");
  cvs = box.querySelector(".minimap-cvs");
  ctx = cvs.getContext("2d");
  box.querySelector(".minimap-close").onclick = () => {
    hide();
    host.querySelector("canvas")?.focus();  // 닫기 버튼에 남은 포커스로 스페이스가 게임에 가지 않게
  };
  // 방향키 눌림은 게임 입력을 건드리지 않고 읽어서 주인공 가리기에 쓴다
  for (const type of ["keydown", "keyup"]) {
    document.addEventListener(type, (e) => {
      const d = DIR[e.key];
      if (d === undefined) return;
      heldDir = type === "keydown" ? d : 0;
    });
  }
  // Esc 로 닫는다. 게임(취소 키)에는 그대로 두고 여기서만 같이 닫는다.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && open) hide();
  });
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

function show() {
  if (!box) return;
  open = true;
  box.hidden = false;
  ensureData().then(locate);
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

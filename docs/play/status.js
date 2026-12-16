// 상태창 (운영 지시 #689): 게임 화면 위에 파티와 적의 HP·MP, 공격·방어·정신·민첩, 상태이상, 걸린 효과를 띄운다.
// 엔진(player/ 의 런처용 빌드)이 읽기 전용으로 내주는 api.getStatus()·api.readVars() 만 읽는다. 게임 상태는 바꾸지 않는다.
// - P 키·상태 버튼·옵션으로 켜고 끈다. 표시 여부와 표시 방식은 기기에 저장한다.
// - 능력치는 지금 실제 값. 옆의 ↑↓ 는 효과 전보다 늘거나 준 만큼: 엔진 증감(상태·전투 중 기술) + 걸린 효과(effects.json) 수치.
// - 효과 이름은 나의 정보 "효과" 탭과 같은 조건으로 지금 걸린 것만, 남은 시간은 실제로 세는 변수가 있는 것만 보인다.
// - 타이틀·게임 오버·다른 게임 화면으로 가거나 페이지를 숨기면 지난 내용을 지운다. 숨은(아직 안 나온) 적과 쓰러진 적은 보이지 않는다.
import { drawFace, clearArt } from "./look.js";

const TICK = 300;
const STORE = "lostsaga-status-field";
const MODE_STORE = "lostsaga-status-mode";
const TARGET_STORE = "lostsaga-status-targets";
const STATS = [["atk", "batk", "공격", 2], ["def", "bdef", "방어", 3], ["spi", "bspi", "정신", 4], ["agi", "bagi", "민첩", 5]];
// 새 게임의 시작 파티(시스템 party [22] 오프닝맨). 안내·오프닝·직업 고르기 동안만 있고 직업 맵(177 등)에서 빠진다.
// 파티가 이 사람뿐이면 아직 게임 전이라 상태창을 비운다
const OPENING_ACTOR = 22;
const LIVE_SCENES = new Set(["Map", "Menu", "Battle", "Shop", "Name", "Item", "Skill", "Equip", "Status", "Order", "ActorTarget", "Load", "Save", "Debug", "Teleport", "Settings"]);

let host = null, root = null, partyBox = null, foeBox = null;
let player = null, data = null, timer = 0, lastSig = "", hiddenPage = false;
let inBattle = false, visible = readSetting(STORE) === "1", alive = false;
let mode = readSetting(MODE_STORE) === "detail" ? "detail" : "compact";
const storedTargets = readSetting(TARGET_STORE);
const targets = {
  party: storedTargets !== "foe" && storedTargets !== "none",
  foe: storedTargets !== "party" && storedTargets !== "none",
};
let reqIds = "", reqKey = "";
const faces = new Map();  // 얼굴 칸 <img> 재사용 (키 → img)

function readSetting(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function saveSetting(key, value) {
  try { localStorage.setItem(key, value); } catch {}
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function mount(screen) {
  host = screen;
  root = el("div", "sov");
  root.hidden = true;
  partyBox = el("section", "sov-hud sov-party");
  foeBox = el("section", "sov-hud sov-foes");
  partyBox.setAttribute("aria-label", "아군 상태");
  foeBox.setAttribute("aria-label", "적 상태");
  root.append(partyBox, foeBox);
  host.append(root);
  new ResizeObserver(place).observe(host);
  window.addEventListener("resize", place);
  document.addEventListener("visibilitychange", () => {
    hiddenPage = document.hidden;
    if (hiddenPage) clear();
    else tick();
  });
  fetch("effects.json").then((r) => (r.ok ? r.json() : null)).then((j) => { data = j; reqKey = ""; }).catch(() => {});
}

function setPlayer(p) {
  player = p;
  clearInterval(timer);
  if (!p?.api?.getStatus) return;  // 상태를 읽을 수 없는 엔진이면 버튼만 남고 아무것도 띄우지 않는다
  timer = setInterval(tick, TICK);
}

// 실제 4:3 게임 화면에 맞춘다. 전투 중엔 하단 1/3을 비워 명령창을 가리지 않는다.
function place() {
  if (!root || root.hidden) return;
  const width = host.clientWidth, height = host.clientHeight;
  if (!width || !height) return;
  const w = Math.min(width, height * 4 / 3), h = w * 3 / 4;
  const pad = w * 0.016;
  const style = root.style;
  style.left = `${(width - w) / 2}px`;
  style.top = `${(height - h) / 2}px`;
  style.width = `${w}px`;
  style.height = `${h}px`;
  style.setProperty("--sov-battle-max", `${Math.max(0, h * 2 / 3 - pad * 2)}px`);
  for (const box of [partyBox, foeBox]) {
    const scroll = box.clientHeight > 0 && box.scrollHeight > box.clientHeight;
    box.toggleAttribute("data-scroll", scroll);
    if (scroll) box.tabIndex = 0;
    else box.removeAttribute("tabindex");
  }
}

function clear() {
  lastSig = "";
  alive = false;
  inBattle = false;
  partyBox.replaceChildren();
  foeBox.replaceChildren();
  apply();
}

function apply() {
  const show = alive && visible && !hiddenPage;
  const play = document.querySelector("#play");
  play?.classList.toggle("sov-battle", alive && inBattle);
  root.hidden = !show;
  root.dataset.mode = mode;
  root.dataset.scene = inBattle ? "battle" : "field";
  partyBox.hidden = !targets.party;
  foeBox.hidden = !inBattle || !targets.foe;
  for (const b of document.querySelectorAll('[data-act="status"]')) b.setAttribute("aria-pressed", String(show));
  if (show) place();
}

function setVisible(on) {
  if (on && !targets.party && !targets.foe) {
    targets.party = targets.foe = true;
    saveSetting(TARGET_STORE, "both");
  }
  visible = on;
  saveSetting(STORE, on ? "1" : "0");
  apply();
  lastSig = "";
  tick();
}

function toggle() { setVisible(!visible); }

function setTargets(party, foe) {
  targets.party = party;
  targets.foe = foe;
  saveSetting(TARGET_STORE, party ? (foe ? "both" : "party") : (foe ? "foe" : "none"));
  setVisible(visible && (party || foe));
}

function setMode(next) {
  if ((next !== "compact" && next !== "detail") || next === mode) return;
  mode = next;
  saveSetting(MODE_STORE, mode);
  partyBox.scrollTop = 0;
  foeBox.scrollTop = 0;
  lastSig = "";
  apply();
  tick();
}

// effects.json 의 조건에 쓰는 스위치·변수 번호 (내 캐릭터의 세트 코드 칸은 그때그때 더한다)
function request(main) {
  const key = String(main);
  if (data && reqKey === key) return reqIds;
  const ids = new Set();
  for (const e of data?.effects ?? []) {
    for (const c of e.cond) {
      if (c.s) ids.add(`s${c.s}`);
      if (c.v) ids.add(`v${c.v[0]}`);
      if (c.vge) ids.add(`v${c.vge[0]}`);
    }
    for (const [, kind, n] of e.time ?? []) if (kind === "v") ids.add(`v${n}`);
  }
  const pos = data?.setPos?.[main];
  if (pos) for (const e of data.effects) for (const c of e.cond) if (c.set) ids.add(`v${pos + c.set[0]}`);
  reqKey = key;
  reqIds = [...ids].join(",");
  return reqIds;
}

function readVars(ids) {
  const out = new Map();
  if (!ids) return out;
  const vals = String(player.api.readVars(ids)).split(",");
  ids.split(",").forEach((id, i) => out.set(id, Number(vals[i]) || 0));
  return out;
}

function mainActor(party) {
  const ids = new Set(party.map((a) => a.id));
  for (const a of data?.main ?? []) if (ids.has(a)) return a;
  return 1;  // CE 97 도 아무도 없으면 1
}

function active(e, main, party, V) {
  return e.cond.every((c) => {
    if (c.s) return V.get(`s${c.s}`) === 1;
    if (c.main) return c.main.includes(main);
    if (c.v) return V.get(`v${c.v[0]}`) === c.v[1];
    if (c.vge) return V.get(`v${c.vge[0]}`) >= c.vge[1];
    if (c.equip) return party.some((a) => a.equip?.includes(c.equip));
    if (c.wear) return c.wear[1].includes(main) && !!party.find((a) => a.id === main)?.equip?.includes(c.wear[0]);
    if (c.set) {
      const pos = data.setPos[main];
      const code = pos ? V.get(`v${pos + c.set[0]}`) ?? 0 : 0;
      return Math.floor(code / c.set[1]) % 3 === c.set[2];
    }
    return false;
  });
}

function remain(e, V) {
  if (!e.time) return null;
  let t = 0;
  for (const [op, kind, n] of e.time) {
    const x = kind === "v" ? V.get(`v${n}`) ?? 0 : n;
    t = op === "set" ? x : t - x;
  }
  return t > 0 ? t : null;
}

function tick() {
  if (!player?.api?.getStatus || hiddenPage) return;
  let s;
  try {
    s = JSON.parse(player.api.getStatus());
  } catch {
    return;
  }
  const live = LIVE_SCENES.has(s.scene) && s.party.some((a) => a.id !== OPENING_ACTOR);
  if (!live) {
    if (alive || inBattle) clear();
    return;
  }
  const battle = Boolean(s.battle);
  if (battle !== inBattle || !alive) {
    if (battle !== inBattle) {
      partyBox.scrollTop = 0;
      foeBox.scrollTop = 0;
    }
    inBattle = battle;
    alive = true;
    lastSig = "";
    faces.clear();
    apply();
  }
  if (!visible) return;
  const detailed = mode === "detail";
  const main = detailed ? mainActor(s.party) : null;
  const V = detailed && data ? readVars(request(main)) : new Map();
  const on = detailed ? (data?.effects ?? []).filter((e) => active(e, main, s.party, V)) : [];
  const sig = JSON.stringify([s, on.map((e) => [e.name, remain(e, V)])]);
  if (sig === lastSig) return;
  lastSig = sig;
  const partyOffset = partyBox.scrollTop;
  const foeOffset = foeBox.scrollTop;
  render(s, main, on, V);
  partyBox.scrollTop = partyOffset;
  foeBox.scrollTop = foeOffset;
  place();  // 인원·효과 줄이 바뀌면 높이도 바뀐다
}

// 게임 글자의 $A…$z 는 ExFont 그림 자리라 웹 글자로는 지운다 ($c중독 → 중독)
const plain = (s) => String(s ?? "").replace(/\$[A-Za-z]/g, "").trim();

function fmt(sec) {
  const m = Math.floor(sec / 60), r = sec % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function faceImg(key, draw) {
  let img = faces.get(key);
  if (!img) {
    img = el("img", "sov-face");
    img.alt = "";
    clearArt(img);
    draw(img);
    faces.set(key, img);
  }
  return img;
}

function stateChip(states, dead, showNormal) {
  const list = [...states].sort((a, b) => b.pri - a.pri).map((x) => plain(x.name)).filter(Boolean);
  if (!list.length && !dead && !showNormal) return null;
  const chip = el("span", "sov-state", list.length ? list.slice(0, 2).join("·") : dead ? "전투불능" : "정상");
  if (!list.length && !dead) chip.dataset.normal = "";
  if (list.length > 2) chip.title = list.join(" · ");
  return chip;
}

function vital(label, cur, max, pct) {
  const v = el("div", `sov-vital${label === "MP" ? " mp" : ""}`);
  const meter = el("div", "sov-meter");
  const bar = el("span");
  const ratio = max > 0 ? Math.max(0, Math.min(1, cur / max)) : 0;
  bar.style.width = `${ratio * 100}%`;
  meter.append(bar);
  const p = cur > 0 ? Math.max(1, Math.round(ratio * 100)) : 0;
  v.append(el("span", "sov-label", label), meter, el("span", "sov-num", pct ? `${p}%` : `${cur} / ${max}`));
  return v;
}

function stats(b, extra) {
  const dl = el("dl", "sov-stats");
  for (const [k, bk, label, idx] of STATS) {
    const d = b[k] - b[bk] + (extra[idx] ?? 0);
    const cell = el("div");
    const dd = el("dd", "", String(b[k]));
    if (d) {
      cell.dataset.change = d > 0 ? "up" : "down";
      const c = el("span", `sov-change ${cell.dataset.change}`, d > 0 ? `↑${d}` : `↓${-d}`);
      c.setAttribute("aria-label", `효과 전보다 ${Math.abs(d)} ${d > 0 ? "높음" : "낮음"}`);
      dd.append(c);
    }
    cell.append(el("dt", "", label), dd);
    dl.append(cell);
  }
  return dl;
}

function effectsLine(list, V) {
  if (!list.length) return null;
  const p = el("p", "sov-effects");
  p.append(el("span", "sov-effect-label", "효과"));
  const seen = new Set();
  for (const e of list) {
    if (seen.has(e.name)) continue;
    seen.add(e.name);
    const s = el("span", "sov-effect", e.name);
    s.title = e.desc;
    const t = remain(e, V);
    if (t) {
      const time = el("time", "", fmt(t));
      time.setAttribute("datetime", `PT${t}S`);
      s.append(time);
    }
    p.append(s);
  }
  return p;
}

function head(title, count) {
  const h = el("div", "sov-head");
  h.append(el("h2", "", title), el("span", "sov-count", count));
  return h;
}

function nameLine(name, conditions, dead, level = null) {
  const row = el("div", "sov-name");
  row.append(el("strong", "", name));
  const state = stateChip(conditions, dead, level !== null);
  if (level !== null || state) {
    const meta = el("span", "sov-meta");
    if (level !== null) meta.append(el("span", "sov-level", `Lv. ${level}`));
    if (state) meta.append(state);
    row.append(meta);
  }
  return row;
}

function compactNumbers(a) {
  const dl = el("dl", "sov-numbers");
  for (const [label, value] of [["HP", a.hp], ["MP", a.sp], ...STATS.map(([key, , name]) => [name, a[key]])]) {
    const cell = el("div");
    cell.append(el("dt", "", label), el("dd", "", String(value)));
    dl.append(cell);
  }
  return dl;
}

function render(s, main, on, V) {
  const party = s.party;
  const ul = el("ul", "sov-list");
  for (const a of party) {
    const li = el("li", "sov-unit");
    if (a.dead) li.dataset.dead = "";
    const detailed = mode === "detail";
    const nm = nameLine(plain(a.name), a.states, a.dead, detailed ? a.level : null);
    if (detailed) {
      const mine = on.filter((e) => e.all || a.id === main);
      const extra = {};
      for (const e of mine) for (const [k, n] of Object.entries(e.stats)) extra[k] = (extra[k] ?? 0) + n;
      const id = el("div", "sov-id");
      id.append(faceImg(`a${a.id}:${a.face}:${a.faceIndex}`, (img) => drawFace(img, { face: a.face, faceIndex: a.faceIndex })));
      const col = el("div");
      col.append(nm);
      if (plain(a.cls)) col.append(el("div", "sov-class", plain(a.cls)));
      id.append(col);
      const vit = el("div", "sov-vitals");
      vit.append(vital("HP", a.hp, a.mhp), vital("MP", a.sp, a.msp));
      li.append(id, vit, stats(a, extra));
      const fx = effectsLine(mine, V);
      if (fx) li.append(fx);
    } else {
      li.append(nm, compactNumbers(a));
    }
    ul.append(li);
  }
  partyBox.replaceChildren(head(inBattle ? "아군 상태" : "파티 상태", `${party.length}명`), ul);

  if (!inBattle) { foeBox.replaceChildren(); return; }
  // 이름이 같은 적은 A·B… (숨은 적·쓰러진 적까지 차례에 넣어, 하나가 쓰러져도 글자가 바뀌지 않게)
  const same = new Map();
  for (const e of s.enemies) same.set(e.name, (same.get(e.name) ?? 0) + 1);
  const seen = new Map();
  const foes = [];
  for (const e of s.enemies) {
    const n = seen.get(e.name) ?? 0;
    seen.set(e.name, n + 1);
    const label = same.get(e.name) > 1 ? `${plain(e.name)} ${String.fromCharCode(65 + n)}` : plain(e.name);
    if (!e.hidden && !e.dead) foes.push([e, label]);
  }
  const fl = el("ul", "sov-list");
  for (const [e, label] of foes) {
    const li = el("li", "sov-unit");
    const nm = nameLine(label, e.states, false);
    const vit = el("div", "sov-vitals");
    vit.append(vital("HP", e.hp, e.mhp, true));
    li.append(nm, vit);
    fl.append(li);
  }
  // 다 쓰러지면(전투 끝 연출 중) 빈 상자를 남기지 않는다 — 비운 칸은 CSS(.sov-hud:empty)가 숨긴다
  if (!foes.length) { foeBox.replaceChildren(); return; }
  foeBox.replaceChildren(head("적 상태", `${foes.length}마리`), fl);
}

export const Status = {
  mount, setPlayer, toggle, setVisible, setMode, setTargets,
  get visible() { return visible; },
  get mode() { return mode; },
  get party() { return targets.party; },
  get foe() { return targets.foe; },
};

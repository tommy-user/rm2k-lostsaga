// RPG Maker 2000 세이브(.lsd) 에서 요약에 필요한 값만 읽는다.
// 서버(Edge Function)의 lsd.ts 와 같은 내용이다. 한쪽을 고치면 다른 쪽도 고친다.

function ber(b, i) {
  let v = 0;
  for (;;) {
    if (i >= b.length) throw new Error("truncated");
    const c = b[i++];
    v = v * 128 + (c & 0x7f);
    if (!(c & 0x80)) return [v, i];
  }
}

function chunks(b) {
  const out = new Map();
  let i = 0;
  while (i < b.length) {
    let id, sz;
    [id, i] = ber(b, i);
    if (id === 0) break;
    [sz, i] = ber(b, i);
    out.set(id, b.subarray(i, i + sz));
    i += sz;
  }
  return out;
}

function array(b) {
  const out = new Map();
  let [n, i] = ber(b, 0);
  for (; n > 0; n--) {
    let idx;
    [idx, i] = ber(b, i);
    const st = i;
    for (;;) {  // 원소: id 0 이 나올 때까지 청크
      let id, sz;
      [id, i] = ber(b, i);
      if (id === 0) break;
      [sz, i] = ber(b, i);
      i += sz;
    }
    out.set(idx, chunks(b.subarray(st, i)));
  }
  return out;
}

const int = (d, k, dflt = 0) => (d?.has(k) ? ber(d.get(k), 0)[0] : dflt);

const cp949 = new TextDecoder("euc-kr");

// 액터의 이름·그림 칸이 "\x01" 이거나 없으면 DB 값 그대로다 (런처가 actors.json 으로 채운다).
const str = (d, k) => {
  const b = d?.get(k);
  return b && !(b.length === 1 && b[0] === 1) ? cp949.decode(b) : null;
};

// 랭킹에 쓰는 게임 안 값. 런처 lsd.js 와 app.js 의 STAGES 도 같은 번호를 쓴다.
// 직업 스위치: 승급할 때마다 앞 단계 스위치를 끄고 다음 단계 스위치를 켠다.
// [직업, 진X(기본), 2차X(1차 승급 뒤), 마스터X(2차 승급 뒤), X선택(마스터 승급 뒤)]
const CLASSES = [
  ["warrior", 33, 21, 121, 734], ["cleric", 34, 22, 122, 738], ["priest", 35, 23, 123, 737],
  ["necro", 36, 24, 124, 740], ["anti", 37, 25, 125, 741], ["tamer", 38, 26, 126, 739],
  ["fighter", 39, 27, 127, 745], ["thief", 40, 28, 128, 736], ["ninja", 59, 29, 129, 735],
  ["wizard", 60, 30, 130, 742], ["elf", 132, 133, 134, 744], ["lord", 135, 136, 137, 743],
];
const MONSTER = [959, 960];  // 진몬스터선택, 몬스터선택. 몬스터는 진화가 따로라 마스터(748)만 본다.
const MASTER = 748;
const MONSTER_LAST = 2120;  // 몬스터 마지막 진화 (초대 환산 레벨에서 2차와 같게 본다, 운영 지시 #1030)
// 모험 단계: 이 스위치 가운데 가장 뒤의 것이 켜진 번째 (1부터). 이야기 순서다.
export const STAGES = [367, 672, 732, 748, 1811, 1543, 1815, 1930, 1938, 1943, 2050, 2058, 2060, 2063];
const VAR_BREAKTHROUGH = 44;  // 무한의 스크롤 돌파 횟수
const VAR_WAVE = 1056;        // 무한 웨이브 최고 기록
const VAR_WAVE_TIME = 1057;   // 그 기록에 걸린 시간(초)
const VAR_KRAKEN_BEST = 1555;  // 크라켄 레이드 최고 기록(초)
const VAR_KRAKEN_KILLS = 1556; // 크라켄 처치 횟수
const VAR_MADNESS_BEST = 2208;  // 꿈의 심연 최고 기록(초, 0 = 아직 못 깸)
const VAR_MADNESS_KILLS = 2209; // 꿈의 심연 처치 횟수
const SW_MADNESS_PURE = 4415;   // 유혹을 하나도 받지 않고 깬 적이 있다
const VAR_MADNESS_ENG = 2226;   // 각인 16개의 단계 2226–2241 (0 없음, 1–3)
const VAR_DUDAEL_BEST = 3087;   // 두다엘 최고 기록(초, 0 = 아직 못 잡음)
const VAR_DUDAEL_KILLS = 3088;  // 두다엘 처치 횟수
const VAR_URD_BEST = [3347, 3349, 3351];   // 우르드의 샘 노멀·하드·베리하드 최고 기록(초, 0 = 아직 못 잡음)
const VAR_URD_KILLS = [3348, 3350, 3352];  // 우르드의 샘 난이도별 처치 횟수
const VAR_KRAKEN_HARD_BEST = [3713, 3715];   // 크라켄 하드·베리하드 최고 기록(초, 0 = 아직 못 잡음). 노멀은 1555·1556 그대로
const VAR_KRAKEN_HARD_KILLS = [3714, 3716];  // 크라켄 하드·베리하드 처치 횟수
const VAR_MADNESS_HARD_BEST = [10502, 10504];   // 꿈의 심연 하드·베리하드 최고 기록(초, 0 = 아직 못 깸). 노멀은 2208·2209 그대로
const VAR_MADNESS_HARD_KILLS = [10503, 10505];  // 꿈의 심연 하드·베리하드 처치 횟수
const VAR_DUDAEL_HARD_BEST = [15553, 15555];   // 두다엘 하드·베리하드 최고 기록(초, 0 = 아직 못 깸). 노멀은 3087·3088 그대로
const VAR_DUDAEL_HARD_KILLS = [15554, 15556];  // 두다엘 하드·베리하드 처치 횟수
const VAR_TALOS_BEST = [15877, 15878, 15879];   // 탈로스의 배양실(다섯 번째 레이드) 노멀·하드·베리하드 최고 기록(초, 0 = 아직 못 깸)
const VAR_TALOS_KILLS = [15880, 15881, 15882];  // 탈로스의 배양실 난이도별 처치 횟수

export function parseLsd(b) {
  let [n, i] = ber(b, 0);
  if (new TextDecoder().decode(b.subarray(i, i + n)) !== "LcfSaveData") throw new Error("not a save");
  i += n;
  const top = new Map();
  while (i < b.length) {
    let id, sz;
    [id, i] = ber(b, i);
    [sz, i] = ber(b, i);
    top.set(id, b.subarray(i, i + sz));
    i += sz;
  }
  const title = chunks(top.get(0x64) ?? new Uint8Array());  // 세이브 목록에 보이는 이름·레벨
  const sys = chunks(top.get(0x65) ?? new Uint8Array());
  const loc = chunks(top.get(0x68) ?? new Uint8Array());
  const inv = chunks(top.get(0x6d) ?? new Uint8Array());
  const acts = array(top.get(0x6c) ?? new Uint8Array([0]));

  const party = [];
  const pb = inv.get(2);
  if (pb) for (let k = 0; k + 1 < pb.length && party.length < int(inv, 1); k += 2) party.push(pb[k] | (pb[k + 1] << 8));
  const leader = party[0] ?? 0;
  const a = acts.get(leader);
  const level = int(a, 0x1f, int(title, 0x0c, 1));

  const sw = sys.get(0x20) ?? new Uint8Array();
  const on = (n) => n <= sw.length && sw[n - 1] !== 0;
  const vars = sys.get(0x22) ?? new Uint8Array();
  const v = (n) => (n * 4 <= vars.length ? new DataView(vars.buffer, vars.byteOffset + (n - 1) * 4, 4).getInt32(0, true) : 0);
  const sprite = str(a, 0x0b), face = str(a, 0x15);
  const eq = a?.get(0x3d);
  let job = "", promotion = 0;
  for (const [key, ...steps] of CLASSES) {
    steps.forEach((n, i) => { if (on(n)) { job = key; promotion = Math.max(promotion, i); } });
  }
  if (!job && MONSTER.some(on)) {
    job = "monster";
    promotion = on(MASTER) ? 3 : 0;
  }
  let stage = 0;
  const eng = Array.from({ length: 16 }, (_, k) => v(VAR_MADNESS_ENG + k));
  STAGES.forEach((s, i) => { if (on(s)) stage = i + 1; });

  return {
    leader_actor: leader,
    leader_name: title.has(0x0b) ? cp949.decode(title.get(0x0b)) : "",
    level,
    map_id: int(loc, 0x0b),
    position_x: int(loc, 0x0c),
    position_y: int(loc, 0x0d),
    save_count: int(sys, 0x83),
    frame_count: int(sys, 0x0b),
    gold: int(inv, 0x15),
    party,
    leader: {
      actor: leader, level, name: str(a, 0x01), title: str(a, 0x02),
      sprite, sprite_index: sprite === null ? null : int(a, 0x0c),
      face, face_index: face === null ? null : int(a, 0x16),
      equips: eq ? Array.from({ length: Math.floor(eq.length / 2) }, (_, k) => eq[2 * k] | (eq[2 * k + 1] << 8)) : [],
    },
    job, promotion,
    evolved: job === "monster" && on(MONSTER_LAST),
    breakthrough: Math.max(0, v(VAR_BREAKTHROUGH)),
    stage,
    wave: Math.max(0, v(VAR_WAVE)),
    wave_time: Math.max(0, v(VAR_WAVE_TIME)),
    kraken_best: Math.max(0, v(VAR_KRAKEN_BEST)),
    kraken_kills: Math.max(0, v(VAR_KRAKEN_KILLS)),
    madness_best: Math.max(0, v(VAR_MADNESS_BEST)),
    madness_kills: Math.max(0, v(VAR_MADNESS_KILLS)),
    madness_pure: on(SW_MADNESS_PURE),
    madness_eng: eng.filter((x) => x >= 1).length,
    madness_eng3: eng.filter((x) => x >= 3).length,
    dudael_best: Math.max(0, v(VAR_DUDAEL_BEST)),
    dudael_kills: Math.max(0, v(VAR_DUDAEL_KILLS)),
    urd_best: VAR_URD_BEST.map((n) => Math.max(0, v(n))),
    urd_kills: VAR_URD_KILLS.map((n) => Math.max(0, v(n))),
    kraken_hard_best: VAR_KRAKEN_HARD_BEST.map((n) => Math.max(0, v(n))),
    kraken_hard_kills: VAR_KRAKEN_HARD_KILLS.map((n) => Math.max(0, v(n))),
    madness_hard_best: VAR_MADNESS_HARD_BEST.map((n) => Math.max(0, v(n))),
    madness_hard_kills: VAR_MADNESS_HARD_KILLS.map((n) => Math.max(0, v(n))),
    dudael_hard_best: VAR_DUDAEL_HARD_BEST.map((n) => Math.max(0, v(n))),
    dudael_hard_kills: VAR_DUDAEL_HARD_KILLS.map((n) => Math.max(0, v(n))),
    talos_best: VAR_TALOS_BEST.map((n) => Math.max(0, v(n))),
    talos_kills: VAR_TALOS_KILLS.map((n) => Math.max(0, v(n))),
  };
}

// ---- 이름 바꾸기 (런처 전용) ----
// 파티 첫 액터의 이름과 불러오기 목록에 보이는 이름을 바꾸고, 저장 횟수를 1 올린다.
// 저장 횟수를 올려 "한 번 더 저장한 세이브" 로 만들어야 서버의 계보(직전 세이브 → 다음 세이브)가 이어진다.

// 게임에서 쓸 수 있는 이름: 한글 완성형·영문·숫자·띄어쓰기와 게임 글자표에 있는 기호. 게임 창에 맞게 6자까지.
export const NAME_MAX = 6;
export const NAME_CHARS = /^[가-힣A-Za-z0-9 ·☆~]$/u;
export const nameNormal = (s) => s.normalize("NFC").trim().replace(/\s+/g, " ");

let cp949Table;
function cp949Encode(s) {
  if (!cp949Table) {
    cp949Table = new Map();
    const dec = new TextDecoder("euc-kr");
    for (let a = 0x81; a <= 0xfe; a++) {
      for (let b = 0x41; b <= 0xfe; b++) {
        const c = dec.decode(new Uint8Array([a, b]));
        if (c.length === 1 && c !== "�" && !cp949Table.has(c)) cp949Table.set(c, [a, b]);
      }
    }
  }
  const out = [];
  for (const c of s) {
    if (c.charCodeAt(0) < 0x80) out.push(c.charCodeAt(0));
    else if (cp949Table.has(c)) out.push(...cp949Table.get(c));
    else throw new Error(`cp949: ${c}`);
  }
  return new Uint8Array(out);
}

function berBytes(v) {
  const out = [v & 0x7f];
  for (v = Math.floor(v / 128); v > 0; v = Math.floor(v / 128)) out.unshift((v & 0x7f) | 0x80);
  return out;
}

// 구조체: [id, 내용] 목록과 끝의 0 (있으면)
function readStruct(b) {
  const list = [];
  let i = 0, end = false;
  while (i < b.length) {
    let id, sz;
    [id, i] = ber(b, i);
    if (id === 0) { end = true; break; }
    [sz, i] = ber(b, i);
    list.push([id, b.subarray(i, i + sz)]);
    i += sz;
  }
  return { list, end };
}

function writeStruct({ list, end }) {
  const parts = [];
  for (const [id, data] of [...list].sort((x, y) => x[0] - y[0])) parts.push(berBytes(id), berBytes(data.length), data);
  if (end) parts.push([0]);
  return concat(parts);
}

function concat(parts) {
  const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function setField(st, id, data) {
  const f = st.list.find(([k]) => k === id);
  if (f) f[1] = data;
  else st.list.push([id, data]);
}

export function renameLeader(b, name) {
  let [n, i] = ber(b, 0);
  const head = b.subarray(0, i + n);
  i += n;
  const top = [];
  while (i < b.length) {
    let id, sz;
    [id, i] = ber(b, i);
    [sz, i] = ber(b, i);
    top.push([id, b.subarray(i, i + sz)]);
    i += sz;
  }
  const get = (id) => top.find(([k]) => k === id);
  const raw = cp949Encode(name);

  const inv = chunks(get(0x6d)?.[1] ?? new Uint8Array());
  const pb = inv.get(2);
  const leader = pb && pb.length >= 2 ? pb[0] | (pb[1] << 8) : 0;
  if (!leader) throw new Error("no party");

  // 액터 목록: 개수, 그다음 (번호, 구조체) 반복
  const acts = get(0x6c);
  let [count, j] = ber(acts[1], 0);
  const elems = [];
  for (let k = 0; k < count; k++) {
    let idx;
    [idx, j] = ber(acts[1], j);
    const st = j;
    for (;;) {
      let id, sz;
      [id, j] = ber(acts[1], j);
      if (id === 0) break;
      [sz, j] = ber(acts[1], j);
      j += sz;
    }
    elems.push([idx, readStruct(acts[1].subarray(st, j))]);
  }
  const me = elems.find(([idx]) => idx === leader);
  if (!me) throw new Error("no leader");
  setField(me[1], 0x01, raw);
  acts[1] = concat([berBytes(count), ...elems.flatMap(([idx, s]) => [berBytes(idx), writeStruct(s)])]);

  const title = get(0x64);
  if (title) {
    const st = readStruct(title[1]);
    setField(st, 0x0b, raw);
    title[1] = writeStruct(st);
  }
  const sys = get(0x65);
  const st = readStruct(sys[1]);
  const sc = st.list.find(([k]) => k === 0x83);
  setField(st, 0x83, new Uint8Array(berBytes((sc ? ber(sc[1], 0)[0] : 0) + 1)));
  sys[1] = writeStruct(st);

  return concat([head, ...top.flatMap(([id, data]) => [berBytes(id), berBytes(data.length), data])]);
}

// EasyRPG 는 병렬 공통 이벤트의 명령 목록·실행 위치를 세이브(0x72)에 통째로 넣고, 불러올 때 게임 데이터 대신 그것을 돌린다.
// 그러면 이벤트를 고쳐도 옛 세이브에는 옛 동작이 남는다. 원작(RPG_RT)처럼 비운 상태로 바꿔서 돌려준다 (이미 비었으면 같은 배열).
// 플레이어에 넘기는 사본에만 쓴다. 기기 저장소·클라우드의 세이브 바이트는 건드리지 않는다.
const EMPTY_CE_STATE = Uint8Array.of(1, 4, 1, 1, 0, 0, 0);
// 낮·밤은 몇 분짜리 시간표라 비우면 불러올 때마다 그 단계가 처음부터 다시 시작한다.
// 병렬 공통 이벤트는 본문을 부르는 한 줄짜리로 바뀌어 낮(68)·밤(2135)을 부르는 3628·3834 를 남긴다.
const KEEP_CE = new Set([3628, 3834]);

export function clearParallelCE(b) {
  let [n, i] = ber(b, 0);
  i += n;
  const top = [];
  let changed = false;
  while (i < b.length) {
    let id, sz;
    [id, i] = ber(b, i);
    [sz, i] = ber(b, i);
    let data = b.subarray(i, i + sz);
    i += sz;
    if (id === 0x72) {
      const out = [];
      let [count, j] = ber(data, 0);
      for (let k = 0; k < count; k++) {
        let idx;
        [idx, j] = ber(data, j);
        const st = j;
        for (;;) {  // 원소는 id 0 이 나올 때까지 청크
          let cid, csz;
          [cid, j] = ber(data, j);
          if (cid === 0) break;
          [csz, j] = ber(data, j);
          j += csz;
        }
        const cur = data.subarray(st, j);
        if (KEEP_CE.has(idx)) {
          out.push(berBytes(idx), cur);
          continue;
        }
        if (cur.length !== EMPTY_CE_STATE.length || cur.some((v, x) => v !== EMPTY_CE_STATE[x])) changed = true;
        out.push(berBytes(idx), EMPTY_CE_STATE);
      }
      if (changed) data = concat([berBytes(count), ...out]);
    }
    top.push([id, data]);
  }
  if (!changed) return b;
  return concat([b.subarray(0, ber(b, 0)[1] + n), ...top.flatMap(([id, data]) => [berBytes(id), berBytes(data.length), data])]);
}

// ---- 변수 쓰기 (런처 전용) ----
// 시스템(0x65)의 변수 개수(0x21)·변수 배열(0x22, int32 LE)에서 n 번 변수를 value 로 바꾼다. 배열이 짧으면 0 으로 늘린다.
// 다른 청크는 바이트 그대로 둔다. 바뀔 것이 없으면 같은 배열을 돌려준다.
export const VAR_TODAY = 2668;  // 오늘 날짜 (한국 시간 YYMMDD, 0 = 모름)

export function setVariable(b, n, value) {
  let [len, i] = ber(b, 0);
  const head = b.subarray(0, i + len);
  i += len;
  const top = [];
  while (i < b.length) {
    let id, sz;
    [id, i] = ber(b, i);
    [sz, i] = ber(b, i);
    top.push([id, b.subarray(i, i + sz)]);
    i += sz;
  }
  const sys = top.find(([id]) => id === 0x65);
  if (!sys) throw new Error("no system");
  const st = readStruct(sys[1]);
  const vars = st.list.find(([id]) => id === 0x22)?.[1] ?? new Uint8Array();
  const count = Math.floor(vars.length / 4);
  if (n < 1) throw new Error(`variable ${n}`);
  if (n > count && value === 0) return b;
  if (n <= count && new DataView(vars.buffer, vars.byteOffset + (n - 1) * 4, 4).getInt32(0, true) === value) return b;
  const out = new Uint8Array(Math.max(count, n) * 4);
  out.set(vars.subarray(0, count * 4));
  new DataView(out.buffer).setInt32((n - 1) * 4, value, true);
  // 필드 순서는 그대로 두고, 없던 필드만 번호 순 자리에 넣는다.
  for (const [id, data] of [[0x21, new Uint8Array(berBytes(out.length / 4))], [0x22, out]]) {
    const f = st.list.find(([k]) => k === id);
    if (f) f[1] = data;
    else {
      const at = st.list.findIndex(([k]) => k > id);
      st.list.splice(at < 0 ? st.list.length : at, 0, [id, data]);
    }
  }
  const parts = st.list.flatMap(([id, data]) => [berBytes(id), berBytes(data.length), data]);
  if (st.end) parts.push([0]);
  sys[1] = concat(parts);
  return concat([head, ...top.flatMap(([id, data]) => [berBytes(id), berBytes(data.length), data])]);
}

// PC판용으로 내보낼 세이브: 오늘 날짜 변수를 0 으로 둔다.
export const forPc = (b) => {
  b = setVariable(b, VAR_TODAY, 0);
  try {
    b = writeInvites(b);  // 서버 유저 한 칸만 (운영 지시 #427)
  } catch (e) {
    console.warn("[pc] 초대 칸 정리 실패", e);
  }
  return b;
};

// ---- 유저 동료 초대 (스튜디오 docs/party-invite.md «세이브 약속») ----
// 읽기(inviteOf)는 서버 lsd.ts 와 같은 내용이다. 한쪽을 고치면 다른 쪽도 고친다.
export const INVITE = {
  BODY: 4071,       // 칸 k(0~2) 의 쓰인 몸체 액터 번호 (262–267, 0 = 빈 칸)
  ID: 4074,         // 서버 초대 번호
  LEVEL: 4077,      // 고정 레벨
  ACTOR: 4080,      // 원래 주인공 액터 번호
  PROMO: 4083,      // 승급 단계
  FIGHTS: 4086,     // 함께 싸운 합 (게임이 씀)
  TURN: 4089,       // 쓰기 차례 (런처가 칸을 쓸 때마다 +1)
  CELLS: 3,         // 세이브에 있는 칸 수 (게임 데이터 약속)
  OPEN: 1,          // 쓰는 칸 수. 운영 지시 #427 로 서버 유저는 한 명만 — 나머지 칸은 런처가 비운다
  ID_MAX: 9999999,
  BODY_ACTOR: 262,  // 한손 262+k, 쌍수 265+k
  HERO_MAX: 75,     // 직업 주인공 액터 1–75
  MONSTER: 95,      // 몬스터 주인공 액터 (운영 지시 #985 부터 초대할 수 있다)
};

const sint = (d, k) => {
  const x = int(d, k);
  return x >= 2 ** 31 ? x - 2 ** 32 : x;  // 음수도 BER 부호 없는 32비트로 저장된다
};
const u16s = (b) => (b ? Array.from({ length: Math.floor(b.length / 2) }, (_, k) => b[2 * k] | (b[2 * k + 1] << 8)) : []);

function topOf(b) {
  let [n, i] = ber(b, 0);
  i += n;
  const top = new Map();
  while (i < b.length) {
    let id, sz;
    [id, i] = ber(b, i);
    [sz, i] = ber(b, i);
    top.set(id, b.subarray(i, i + sz));
    i += sz;
  }
  return top;
}

const varsOf = (sys) => {
  const vars = sys.get(0x22) ?? new Uint8Array();
  return (k) => (k * 4 <= vars.length ? new DataView(vars.buffer, vars.byteOffset + (k - 1) * 4, 4).getInt32(0, true) : 0);
};

// 세이브의 초대 칸 3개 [{body, id, level, actor, promo, fights, turn}]
export function inviteCells(b) {
  const v = varsOf(chunks(topOf(b).get(0x65) ?? new Uint8Array()));
  return Array.from({ length: INVITE.CELLS }, (_, k) => ({
    body: v(INVITE.BODY + k), id: v(INVITE.ID + k), level: v(INVITE.LEVEL + k), actor: v(INVITE.ACTOR + k),
    promo: v(INVITE.PROMO + k), fights: v(INVITE.FIGHTS + k), turn: v(INVITE.TURN + k),
  }));
}

// 저장 때 서버로 보낼 값: 이 세이브 주인공의 초대 카드(없으면 null)와 초대 칸의 함께 싸운 횟수.
export function inviteOf(b) {
  const s = parseLsd(b);
  const top = topOf(b);
  const used = inviteCells(b).filter((c) => c.id >= 1 && c.id <= INVITE.ID_MAX)
    .map((c) => ({ id: c.id, fights: Math.min(1_000_000, Math.max(0, c.fights)) }));
  let card = null;
  const a = array(top.get(0x6c) ?? new Uint8Array([0])).get(s.leader_actor);
  if (((s.leader_actor >= 1 && s.leader_actor <= INVITE.HERO_MAX) || s.leader_actor === INVITE.MONSTER) && s.job && a) {
    const eq = u16s(a.get(0x3d));
    card = {
      v: 1, actor: s.leader_actor, level: s.level, name: s.leader.name, title: s.leader.title,
      job: s.job, promotion: s.promotion, evolved: s.evolved,
      sprite: s.leader.sprite, sprite_index: s.leader.sprite_index, face: s.leader.face, face_index: s.leader.face_index,
      mods: [0x21, 0x22, 0x29, 0x2a, 0x2b, 0x2c].map((k) => sint(a, k)),
      skills: u16s(a.get(0x34)),
      equips: Array.from({ length: 5 }, (_, k) => eq[k] ?? 0),
    };
  }
  return { card, used };
}

// 게임 글자표(CP949)에 없는 글자는 뺀다 (닉네임에는 이모지 같은 것이 들어갈 수 있다).
function cp949Lenient(s) {
  let out = "";
  for (const c of s) {
    try { cp949Encode(c); out += c; } catch { /* 뺀다 */ }
  }
  return cp949Encode(out);
}

const berInt = (v) => Uint8Array.from(berBytes(v < 0 ? v + 2 ** 32 : v));
const le16 = (list) => Uint8Array.from(list.flatMap((x) => [x & 0xff, (x >> 8) & 0xff]));

// 초대 한 칸의 몸체 액터 구조체. 엔진이 쓰는 모양(SaveActor)과 같다: 이름 0x01 칭호 0x02 걷기 0x0B·0x0C 얼굴 0x15·0x16 레벨 0x1F 경험치 0x20
// 보정 0x21 0x22 0x29–0x2C 기술 0x33·0x34 장비 0x3D 현재 HP·MP 0x47·0x48 상태 0x51·0x52 (비움).
function bodyStruct(inv, statusLen) {
  const [hp, sp, atk, def, spi, agi] = inv.mods;
  const list = [
    [0x01, cp949Lenient(inv.name)],
    ...(inv.title ? [[0x02, cp949Lenient(inv.title)]] : []),
    ...(inv.sprite ? [[0x0b, cp949Lenient(inv.sprite)], [0x0c, berInt(inv.spriteIndex)]] : []),
    ...(inv.face ? [[0x15, cp949Lenient(inv.face)], [0x16, berInt(inv.faceIndex)]] : []),
    [0x1f, berInt(inv.level)],
    [0x20, berInt(0)],
    [0x21, berInt(hp)], [0x22, berInt(sp)],
    [0x29, berInt(atk)], [0x2a, berInt(def)], [0x2b, berInt(spi)], [0x2c, berInt(agi)],
    [0x33, berInt(inv.skills.length)], [0x34, le16(inv.skills)],
    [0x3d, le16(Array.from({ length: 5 }, (_, k) => inv.equips[k] ?? 0))],
    // 몸체 곡선은 모두 1 이고 장비는 최대 HP·MP 를 바꾸지 않으므로 최대 = 1 + 보정
    [0x47, berInt(Math.max(1, 1 + hp))], [0x48, berInt(Math.max(0, 1 + sp))],
  ];
  if (statusLen > 0) list.push([0x51, berInt(statusLen)], [0x52, new Uint8Array(statusLen * 2)]);
  return { list, end: true };
}

// 엔진(EasyRPG)은 세이브 액터 배열을 «위치»로 읽는다 (원소의 번호는 무시하고 i 번째 원소 = 액터 i+1).
// 그래서 몸체 액터(262–267)까지 1..267 이 연속으로 이미 들어 있는 세이브에만 쓸 수 있다.
// 그 전 세이브(액터가 더 적음)에 붙이면 엉뚱한 액터가 되므로 쓰지 않고, 한 번 저장해 엔진이 DB 액터를 모두 쓴 뒤로 미룬다.
export function canWriteInvites(b) {
  const keys = [...array(topOf(b).get(0x6c) ?? new Uint8Array([0])).keys()];
  const last = INVITE.BODY_ACTOR + 2 * INVITE.CELLS - 1;
  return keys.length >= last && keys.every((k, i) => k === i + 1);
}

// 대기 초대를 세이브 사본의 초대 칸에 써 넣는다. 플레이어에 넘기는 사본에만 쓴다 (기기·클라우드 바이트는 건드리지 않는다).
// invites: [{id, level, actor, promo, name, title, sprite, spriteIndex, face, faceIndex, mods[6], skills[], equips[5], dual}] 초대 번호 순.
//   mods 는 «그 캐릭터 곡선 값(레벨) + 그 캐릭터 보정 − 1» 로 미리 계산한 값이다 (invite.js).
// 운영 지시 #427: 서버 유저는 INVITE.OPEN(1) 칸만 쓴다.
//   찬 칸 중 OPEN 개만 남긴다 (파티에 있는 칸 먼저, 그다음 초대 번호가 큰 칸). 남기지 않는 찬 칸은 몸체 변수를 0 으로,
//   쓰기 차례를 +1 해서 게임이 파티에서 조용히 풀고 빈 칸으로 보이게 한다 (초대 번호·함께 싸운 합은 서버 집계용으로 둔다).
//   새 초대는 세이브에 있는 가장 큰 초대 번호보다 큰 것 중 가장 새 OPEN 개만 쓴다 (아직 전달 안 된 옛 초대가 새 초대를 덮지 않게).
//   남긴 칸이 OPEN 개보다 적으면 빈 칸에, 아니면 남긴 칸 중 초대 번호가 가장 작은 칸에 쓴다.
// 바뀔 것이 없거나 쓸 수 없는 세이브(canWriteInvites)면 같은 배열을 돌려준다. 새 원소는 만들지 않고 기존 원소의 필드만 바꾼다.
export function writeInvites(b, invites = []) {
  if (!canWriteInvites(b)) return b;
  const cells = inviteCells(b);
  const party = parseLsd(b).party;
  const inParty = (k) => party.includes(cells[k].body);
  const filled = cells.map((c, k) => k).filter((k) => cells[k].body !== 0)
    .sort((x, y) => (inParty(y) - inParty(x)) || (cells[y].id - cells[x].id));
  const keep = filled.slice(0, INVITE.OPEN);
  const clear = filled.slice(INVITE.OPEN);
  const newest = Math.max(0, ...cells.map((c) => c.id));
  const fresh = invites.filter((x) => x.id > newest).sort((x, y) => x.id - y.id).slice(-INVITE.OPEN);
  if (!fresh.length && !clear.length) return b;
  for (const k of clear) cells[k] = { ...cells[k], body: 0 };

  let [len, i] = ber(b, 0);
  const head = b.subarray(0, i + len);
  i += len;
  const top = [];
  while (i < b.length) {
    let id, sz;
    [id, i] = ber(b, i);
    [sz, i] = ber(b, i);
    top.push([id, b.subarray(i, i + sz)]);
    i += sz;
  }
  const sys = top.find(([id]) => id === 0x65), acts = top.find(([id]) => id === 0x6c);
  if (!sys || !acts) throw new Error("no system");

  // 액터 목록
  let [count, j] = ber(acts[1], 0);
  const elems = [];
  for (let k = 0; k < count; k++) {
    let idx;
    [idx, j] = ber(acts[1], j);
    const st = j;
    for (;;) {
      let id, sz;
      [id, j] = ber(acts[1], j);
      if (id === 0) break;
      [sz, j] = ber(acts[1], j);
      j += sz;
    }
    elems.push([idx, readStruct(acts[1].subarray(st, j))]);
  }
  // 기존 원소의 필드만 바꾼다 (엔진이 쓴 다른 필드는 그대로, 상태는 비운다)
  const put = (idx, st) => {
    const e = elems.find(([x]) => x === idx);
    for (const [id, data] of st.list) setField(e[1], id, data);
    const sl = e[1].list.find(([k]) => k === 0x51);
    const sv = e[1].list.find(([k]) => k === 0x52);
    if (sv && sl) sv[1] = new Uint8Array(sv[1].length);
  };

  const st = readStruct(sys[1]);
  const old = st.list.find(([id]) => id === 0x22)?.[1] ?? new Uint8Array();
  const total = Math.max(Math.floor(old.length / 4), INVITE.TURN + INVITE.CELLS - 1);
  const vars = new Uint8Array(total * 4);
  vars.set(old.subarray(0, Math.floor(old.length / 4) * 4));
  const dv = new DataView(vars.buffer);
  const set = (n, v) => dv.setInt32((n - 1) * 4, v, true);
  const get = (n) => dv.getInt32((n - 1) * 4, true);

  for (const k of clear) {
    set(INVITE.BODY + k, 0);
    set(INVITE.TURN + k, get(INVITE.TURN + k) + 1);
  }
  for (const x of fresh) {
    let k;
    if (keep.length < INVITE.OPEN) {
      k = cells.findIndex((c, n) => c.body === 0 && !keep.includes(n));
      keep.push(k);
    } else {
      k = keep.reduce((m, n) => (cells[n].id < cells[m].id ? n : m));
    }
    const body = INVITE.BODY_ACTOR + (x.dual ? INVITE.CELLS : 0) + k;
    // 이름은 한손·쌍수 몸체 둘 다에 쓴다 (게임이 \N[262+k] 로 이름을 보인다). 안 쓰는 쪽은 이름만 있는 구조체.
    const other = INVITE.BODY_ACTOR + k + (x.dual ? 0 : INVITE.CELLS);
    setField(elems.find(([idx]) => idx === other)[1], 0x01, cp949Lenient(x.name));
    put(body, bodyStruct(x, 0));
    cells[k] = { body, id: x.id, level: x.level, actor: x.actor, promo: x.promo, fights: 0, turn: cells[k].turn + 1 };
    set(INVITE.BODY + k, body);
    set(INVITE.ID + k, x.id);
    set(INVITE.LEVEL + k, x.level);
    set(INVITE.ACTOR + k, x.actor);
    set(INVITE.PROMO + k, x.promo);
    set(INVITE.FIGHTS + k, 0);
    set(INVITE.TURN + k, get(INVITE.TURN + k) + 1);
  }

  acts[1] = concat([berBytes(elems.length), ...elems.flatMap(([idx, s]) => [berBytes(idx), writeStruct(s)])]);
  for (const [id, data] of [[0x21, new Uint8Array(berBytes(total))], [0x22, vars]]) {
    const f = st.list.find(([k]) => k === id);
    if (f) f[1] = data;
    else {
      const at = st.list.findIndex(([k]) => k > id);
      st.list.splice(at < 0 ? st.list.length : at, 0, [id, data]);
    }
  }
  const parts = st.list.flatMap(([id, data]) => [berBytes(id), berBytes(data.length), data]);
  if (st.end) parts.push([0]);
  sys[1] = concat(parts);
  return concat([head, ...top.flatMap(([id, data]) => [berBytes(id), berBytes(data.length), data])]);
}

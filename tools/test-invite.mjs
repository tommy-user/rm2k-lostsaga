// 유저 동료 초대: 세이브에 써 넣기·읽기 시험 (node tools/test-invite.mjs [세이브.lsd ...])
// 기본은 docs/play/bases 의 기준 세이브. 실제 세이브를 인자로 주면 그것으로도 한다 (예: rm2k-studio/test-saves/Save02.lsd).
// lcf2xml(liblcf)이 있으면 쓴 세이브를 그것으로도 읽어 형식을 확인한다.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseLsd, inviteOf, inviteCells, writeInvites, canWriteInvites, INVITE } from "../docs/play/lsd.js";
import { curveAt, prepareInvite } from "../docs/play/invite.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const files = process.argv.length > 2 ? process.argv.slice(2) : [path.join(root, "docs/play/bases/b1.lsd")];
let bad = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};

const inv = (id, extra = {}) => ({
  id, level: 30, actor: 5, promo: 2, name: "라엘", title: "하늘곰", sprite: "G1_워리어", spriteIndex: 6, face: "G1_워리어", faceIndex: 6,
  mods: [100, 50, 20, 10, 5, -3], skills: [15, 16, 300], equips: [1, 0, 2, 3, 4], dual: false, ...extra,
});

// 쓴 세이브를 liblcf(lcf2xml)로 읽어 액터 칸을 돌려준다. 도구가 없으면 null.
function lcfActor(bytes, id) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "inv-"));
  try {
    const f = path.join(dir, "Save01.lsd");
    fs.writeFileSync(f, bytes);
    execFileSync("lcf2xml", ["--2k", "--encoding", "949", "Save01.lsd"], { cwd: dir, stdio: "pipe", env: { ...process.env, PATH: `${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin` } });
    const xml = fs.readFileSync(path.join(dir, "Save01.esd"), "utf8");
    const m = xml.match(new RegExp(`<SaveActor id="0*${id}">([\\s\\S]*?)</SaveActor>`));
    if (!m) return {};
    return Object.fromEntries([...m[1].matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map(([, k, v]) => [k, v]));
  } catch (e) {
    if (process.env.DEBUG) console.log(e.message);
    return null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// 시험용: 액터 배열을 267개로 늘린 세이브 (엔진이 DB 액터를 모두 쓴 뒤의 세이브 모양). 마지막 원소를 복제해 채운다.
function berAt(b, i) { let v = 0; for (;;) { const c = b[i++]; v = v * 128 + (c & 0x7f); if (!(c & 0x80)) return [v, i]; } }
function berOut(v) { const o = [v & 0x7f]; for (v = Math.floor(v / 128); v > 0; v = Math.floor(v / 128)) o.unshift((v & 0x7f) | 0x80); return o; }
function expand(b, n = 267) {
  let [len, i] = berAt(b, 0);
  const head = b.subarray(0, i + len);
  i += len;
  const parts = [head];
  while (i < b.length) {
    let id, sz, j;
    [id, j] = berAt(b, i);
    [sz, j] = berAt(b, j);
    let data = b.subarray(j, j + sz);
    if (id === 0x6c) {
      let [count, k] = berAt(data, 0);
      const els = [];
      for (let e = 0; e < count; e++) {
        const st = k;
        [, k] = berAt(data, k);   // 번호
        const bodyStart = k;
        for (;;) { let cid, csz; [cid, k] = berAt(data, k); if (cid === 0) break; [csz, k] = berAt(data, k); k += csz; }
        els.push(data.subarray(bodyStart, k));
      }
      const out = [berOut(n)];
      for (let e = 1; e <= n; e++) out.push(Uint8Array.from(berOut(e)), els[Math.min(e, els.length) - 1]);
      data = Buffer.concat(out.map((x) => Buffer.from(x)));
    }
    parts.push(Buffer.from(berOut(id)), Buffer.from(berOut(data.length)), data);
    i = j + sz;
  }
  return new Uint8Array(Buffer.concat(parts.map((x) => Buffer.from(x))));
}

for (const file of files) {
  console.log(`== ${path.basename(file)}`);
  const raw = new Uint8Array(fs.readFileSync(file));
  // 액터가 267개보다 적은 세이브(게임 데이터 업데이트 전)에는 쓰지 않고 대기로 남긴다
  if (!canWriteInvites(raw)) {
    check("액터 267개 미만 세이브는 쓰지 않는다 (같은 배열)", writeInvites(raw, [inv(11)]) === raw, true);
    check("그 세이브의 초대 칸은 비어 있다", inviteCells(raw).every((c) => c.id === 0 && c.body === 0), true);
  }
  const b = expand(raw);
  check("267개로 늘린 세이브는 쓸 수 있다", canWriteInvites(b), true);
  const holes = expand(raw, 266);
  check("266개 세이브는 쓰지 않는다", [canWriteInvites(holes), writeInvites(holes, [inv(11)]) === holes], [false, true]);
  const before = JSON.stringify(parseLsd(b));

  // 원소 수·위치는 그대로, 262–267 자리만 바뀐다
  const w = writeInvites(b, [inv(11)]);
  check("쓴 뒤에도 원소 267개·위치 = 번호", canWriteInvites(w), true);
  check("앞 액터(1–261)의 구조는 그대로", expand(raw).length > 0 && JSON.stringify(parseLsd(w)) === JSON.stringify(parseLsd(b)), true);

  // 한손 하나, 쌍수 하나 — 서버 유저는 한 칸만 (운영 지시 #427): 가장 새 초대(12)만 칸 0 에
  const a = writeInvites(b, [inv(11), inv(12, { dual: true, name: "비비", mods: [-5, 0, 0, 0, 0, 0] })]);
  check("요약(주인공·위치·변수)은 그대로", JSON.stringify(parseLsd(a)), before);
  const c = inviteCells(a);
  check("칸 0 쌍수 265 (가장 새 초대 12)", [c[0].body, c[0].id, c[0].level, c[0].actor, c[0].promo, c[0].fights, c[0].turn], [265, 12, 30, 5, 2, 0, 1]);
  check("칸 1·2 빈 칸", [c[1].body, c[1].id, c[2].body, c[2].id], [0, 0, 0, 0]);
  check("저장 때 서버가 읽는 초대 번호", inviteOf(a).used, [{ id: 12, fights: 0 }]);
  check("같은 초대는 다시 쓰지 않는다 (같은 배열)", writeInvites(a, [inv(11), inv(12, { dual: true })]) === a, true);
  check("초대가 없으면 같은 배열", writeInvites(b, []) === b, true);
  const a1 = writeInvites(b, [inv(11)]);

  const x = lcfActor(a1, 262);
  if (x) {
    check("liblcf: 이름·칭호(CP949)", [x.name, x.title], ["라엘", "하늘곰"]);
    check("liblcf: 그림·레벨·경험치", [x.sprite_name, x.sprite_id, x.face_name, x.face_id, x.level, x.exp], ["G1_워리어", "6", "G1_워리어", "6", "30", "0"]);
    check("liblcf: 보정 (음수 포함)", [x.hp_mod, x.sp_mod, x.attack_mod, x.defense_mod, x.spirit_mod, x.agility_mod], ["100", "50", "20", "10", "5", "-3"]);
    check("liblcf: 기술·장비·현재 HP/MP", [x.skills, x.equipped, x.current_hp, x.current_sp], ["15 16 300", "1 0 2 3 4", "101", "51"]);
    const y = lcfActor(a, 265);
    check("liblcf: 쌍수 몸체 265 보정 -5 → 현재 HP 1(바닥)", [y.hp_mod, y.current_hp], ["-5", "1"]);
    check("liblcf: 안 쓰는 한손 몸체 262 에도 칸 0 의 이름", lcfActor(a, 262).name, "비비");
  } else {
    console.log("SKIP liblcf (lcf2xml 없음)");
  }

  // 새 초대는 찬 칸(0)을 바꾼다
  const d = writeInvites(a, [inv(13), inv(14)]);
  const dc = inviteCells(d);
  check("새 초대 둘 중 가장 새 것(14)만 칸 0 에", [dc.map((q) => q.id), dc.map((q) => q.body), dc.map((q) => q.turn)], [[14, 0, 0], [262, 0, 0], [2, 0, 0]]);
  const e = writeInvites(d, [inv(15, { dual: true })]);
  check("다음도 칸 0 (쌍수 265)", [inviteCells(e).map((q) => q.id), inviteCells(e)[0].body], [[15, 0, 0], 265]);
  check("요약은 여전히 그대로", JSON.stringify(parseLsd(e)), before);
  check("전체 되풀이해도 같은 결과(멱등)", writeInvites(e, [inv(14), inv(15, { dual: true }), inv(13)]) === e, true);

  // #427 전에 칸 3개가 찬 세이브: 초대 번호가 가장 큰 칸만 남기고 나머지는 몸체 0·쓰기 차례 +1 (게임이 파티에서 푼다)
  INVITE.OPEN = 3;
  const old = writeInvites(b, [inv(31), inv(32, { dual: true }), inv(33)]);
  INVITE.OPEN = 1;
  check("옛 세이브: 칸 3개", inviteCells(old).map((q) => q.body), [262, 266, 264]);
  const cut = writeInvites(old);
  const cc = inviteCells(cut);
  check("옛 세이브: 33(칸 2)만 남고 0·1 은 비움, 차례 +1", [cc.map((q) => q.body), cc.map((q) => q.turn)], [[0, 0, 264], [2, 2, 1]]);
  check("옛 세이브: 초대 번호는 서버 집계용으로 둔다", inviteOf(cut).used.map((q) => q.id), [31, 32, 33]);
  check("옛 세이브: 요약 그대로", JSON.stringify(parseLsd(cut)), before);
  check("옛 세이브: 정리한 뒤에는 같은 배열", writeInvites(cut) === cut, true);
  const cut2 = writeInvites(old, [inv(34)]);
  check("옛 세이브 + 새 초대: 남길 칸(2)에 새 초대", [inviteCells(cut2).map((q) => q.body), inviteCells(cut2)[2].id], [[0, 0, 264], 34]);

  // 닉네임에 CP949 에 없는 글자가 있어도 쓴다 (그 글자만 뺀다)
  const f = writeInvites(b, [inv(21, { title: "곰😀★" })]);
  check("이모지는 빼고 쓴다", inviteCells(f)[0].id, 21);

  // 액터가 이미 있는 세이브(먼저 쓴 것 위에 다시 쓰기)에서도 구조가 깨지지 않는다
  const g = writeInvites(e, [inv(16), inv(17), inv(18)]);
  check("몸체 액터가 이미 있어도 다시 쓴다 (가장 새 18 만)", inviteCells(g).map((q) => q.id), [18, 0, 0]);
  check("그 뒤에도 요약 그대로", JSON.stringify(parseLsd(g)), before);
  const o = inviteOf(g);
  check("서버 읽기는 변수 4074+k 의 초대 번호만 본다", o.used.map((q) => q.id), [18]);
}

// 곡선·보정 계산 (actors.json 은 차이 값)
check("곡선 합", curveAt([[10, 1, 1, 1], [5, 0, 0, 0]], 3), [12, 5]);
check("레벨이 곡선보다 길어도 끝 값", curveAt([[10, 1]], 99), [11]);
const entry = ["켈", "닌자", "주인공3", 2, "특별3", 0, 1, [[100, 10, 10], [20, 1, 1], [5, 1, 1], [3, 0, 0], [4, 0, 0], [6, 1, 1]]];
const one = prepareInvite({ id: 9, level: 3, owner_nickname: "곰", card: { actor: 17, level: 50, name: null, promotion: 3, mods: [7, 8, 9, 10, 11, -20], skills: [1], equips: [2, 0, 0, 0, 0] } },
  entry, { sprite: "G1_닌자", spriteIndex: 7, face: "G1_닌자", faceIndex: 7 });
check("보정 = 곡선(레벨) + 보정 − 1, 이름은 DB, 쌍수, 칭호는 카드 title·직업 (닉네임 아님, #415)", [one.mods, one.name, one.level, one.dual, one.title], [[120 + 7 - 1, 22 + 8 - 1, 7 + 9 - 1, 3 + 10 - 1, 4 + 11 - 1, 8 - 20 - 1], "켈", 3, true, ""]);
check("곡선을 모르면 쓰지 않는다", prepareInvite({ id: 9, card: { actor: 17 } }, ["켈"], {}), null);

// 몬스터 주인공(액터 95)도 초대할 수 있다 (운영 지시 #985). 내 주인공을 옮기거나 바꾸는 기술(날기·흑마·소환·귀환 등)만 빼고 준다.
const monster = prepareInvite({ id: 10, level: 2, card: { actor: 95, job: "monster", level: 2, name: "댕", title: "하피", promotion: 0, mods: [1, 1, 1, 1, 1, 1], skills: [15, 268, 272, 273, 274, 275, 277, 279, 281, 290, 301, 3703, 3704, 4811], equips: [0, 0, 0, 0, 0] } },
  entry, { sprite: "CY1_각성", spriteIndex: 5, face: "CY1_몬스터얼굴", faceIndex: 5 });
check("몬스터: 주인공 전용 기술만 빠진다", [monster.actor, monster.title, monster.skills], [95, "하피", [15, 301, 4811]]);
check("직업 캐릭터는 배운 기술 그대로", prepareInvite({ id: 11, level: 2, card: { actor: 17, job: "ninja", level: 2, mods: [0, 0, 0, 0, 0, 0], skills: [268, 272], equips: [0, 0, 0, 0, 0] } }, entry, {}).skills, [268, 272]);

console.log(bad ? `FAILED ${bad}` : "ALL PASS");
process.exit(bad ? 1 : 0);

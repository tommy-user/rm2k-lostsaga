// 유저 동료 초대: 세이브에 써 넣기·읽기 시험 (node tools/test-invite.mjs [세이브.lsd ...])
// 기본은 docs/play/bases 의 기준 세이브. 실제 세이브를 인자로 주면 그것으로도 한다 (예: rm2k-studio/test-saves/Save02.lsd).
// lcf2xml(liblcf)이 있으면 쓴 세이브를 그것으로도 읽어 형식을 확인한다.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseLsd, inviteOf, inviteCells, writeInvites, INVITE } from "../docs/play/lsd.js";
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

for (const file of files) {
  console.log(`== ${path.basename(file)}`);
  const b = new Uint8Array(fs.readFileSync(file));
  const before = JSON.stringify(parseLsd(b));

  // 한손 하나, 쌍수 하나
  const a = writeInvites(b, [inv(11), inv(12, { dual: true, name: "비비", mods: [-5, 0, 0, 0, 0, 0] })]);
  check("요약(주인공·위치·변수)은 그대로", JSON.stringify(parseLsd(a)), before);
  const c = inviteCells(a);
  check("칸 0 한손 262", [c[0].body, c[0].id, c[0].level, c[0].actor, c[0].promo, c[0].fights, c[0].turn], [262, 11, 30, 5, 2, 0, 1]);
  check("칸 1 쌍수 266", [c[1].body, c[1].id, c[1].turn], [266, 12, 1]);
  check("칸 2 빈 칸", [c[2].body, c[2].id], [0, 0]);
  check("저장 때 서버가 읽는 초대 번호", inviteOf(a).used, [{ id: 11, fights: 0 }, { id: 12, fights: 0 }]);
  check("같은 초대는 다시 쓰지 않는다 (같은 배열)", writeInvites(a, [inv(11), inv(12, { dual: true })]) === a, true);
  check("초대가 없으면 같은 배열", writeInvites(b, []) === b, true);

  const x = lcfActor(a, 262);
  if (x) {
    check("liblcf: 이름·칭호(CP949)", [x.name, x.title], ["라엘", "하늘곰"]);
    check("liblcf: 그림·레벨·경험치", [x.sprite_name, x.sprite_id, x.face_name, x.face_id, x.level, x.exp], ["G1_워리어", "6", "G1_워리어", "6", "30", "0"]);
    check("liblcf: 보정 (음수 포함)", [x.hp_mod, x.sp_mod, x.attack_mod, x.defense_mod, x.spirit_mod, x.agility_mod], ["100", "50", "20", "10", "5", "-3"]);
    check("liblcf: 기술·장비·현재 HP/MP", [x.skills, x.equipped, x.current_hp, x.current_sp], ["15 16 300", "1 0 2 3 4", "101", "51"]);
    const y = lcfActor(a, 266);
    check("liblcf: 쌍수 몸체 266 보정 -5 → 현재 HP 1(바닥)", [y.hp_mod, y.current_hp], ["-5", "1"]);
    const z = lcfActor(a, 265);
    check("liblcf: 안 쓰는 쌍수 몸체 265 에는 칸 0 의 이름, 한손 몸체 263 에는 칸 1 의 이름", [z.name, lcfActor(a, 263).name], ["라엘", "비비"]);
  } else {
    console.log("SKIP liblcf (lcf2xml 없음)");
  }

  // 빈 칸이 다 차면 초대 번호가 가장 작은 칸을 덮는다
  const d = writeInvites(a, [inv(13), inv(14)]);
  const dc = inviteCells(d);
  check("셋째는 빈 칸 2, 넷째는 가장 오래된(11) 칸 0", [dc.map((q) => q.id), dc.map((q) => q.body), dc.map((q) => q.turn)], [[14, 12, 13], [262, 266, 264], [2, 1, 1]]);
  const e = writeInvites(d, [inv(15, { dual: true })]);
  check("다음은 12 가 있던 칸 1 (쌍수 몸체 267 − 1 = 266)", [inviteCells(e).map((q) => q.id), inviteCells(e)[1].body], [[14, 15, 13], 266]);
  check("요약은 여전히 그대로", JSON.stringify(parseLsd(e)), before);
  check("전체 되풀이해도 같은 결과(멱등)", writeInvites(e, [inv(14), inv(15, { dual: true }), inv(13)]) === e, true);

  // 닉네임에 CP949 에 없는 글자가 있어도 쓴다 (그 글자만 뺀다)
  const f = writeInvites(b, [inv(21, { title: "곰😀★" })]);
  check("이모지는 빼고 쓴다", inviteCells(f)[0].id, 21);

  // 액터가 이미 있는 세이브(먼저 쓴 것 위에 다시 쓰기)에서도 구조가 깨지지 않는다
  const g = writeInvites(e, [inv(16), inv(17), inv(18)]);
  check("몸체 액터가 이미 있어도 다시 쓴다", inviteCells(g).map((q) => q.id).sort(), [16, 17, 18]);
  check("그 뒤에도 요약 그대로", JSON.stringify(parseLsd(g)), before);
  const o = inviteOf(g);
  check("서버 읽기는 변수 4074+k 의 초대 번호만 본다", o.used.map((q) => q.id).sort(), [16, 17, 18]);
}

// 곡선·보정 계산 (actors.json 은 차이 값)
check("곡선 합", curveAt([[10, 1, 1, 1], [5, 0, 0, 0]], 3), [12, 5]);
check("레벨이 곡선보다 길어도 끝 값", curveAt([[10, 1]], 99), [11]);
const entry = ["켈", "닌자", "주인공3", 2, "특별3", 0, 1, [[100, 10, 10], [20, 1, 1], [5, 1, 1], [3, 0, 0], [4, 0, 0], [6, 1, 1]]];
const one = prepareInvite({ id: 9, level: 3, owner_nickname: "곰", card: { actor: 17, level: 50, name: null, promotion: 3, mods: [7, 8, 9, 10, 11, -20], skills: [1], equips: [2, 0, 0, 0, 0] } },
  entry, { sprite: "G1_닌자", spriteIndex: 7, face: "G1_닌자", faceIndex: 7 });
check("보정 = 곡선(레벨) + 보정 − 1, 이름은 DB, 쌍수", [one.mods, one.name, one.level, one.dual, one.title], [[120 + 7 - 1, 22 + 8 - 1, 7 + 9 - 1, 3 + 10 - 1, 4 + 11 - 1, 8 - 20 - 1], "켈", 3, true, "곰"]);
check("곡선을 모르면 쓰지 않는다", prepareInvite({ id: 9, card: { actor: 17 } }, ["켈"], {}), null);

console.log(bad ? `FAILED ${bad}` : "ALL PASS");
process.exit(bad ? 1 : 0);

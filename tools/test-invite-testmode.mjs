// 테스트 링크의 파티 초대 (node tools/test-invite-testmode.mjs [세이브.lsd])
// 대기 초대 적기·레벨 맞춤·서버에 쓰는 호출이 없는지·세이브 사본에 써 넣기를 모의 데이터로 시험한다.
import fs from "node:fs";
import path from "node:path";
import { addTestInvite, canInviteLevel, clearTestInvites, convLevel, inviteFrom, testPending } from "../docs/play/test-invite.js";
import { canWriteInvites, inviteCells, writeInvites } from "../docs/play/lsd.js";
import { prepareInvite } from "../docs/play/invite.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const file = process.argv[2] ?? path.join(root, "docs/play/bases/b1.lsd");
let bad = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log(ok ? "PASS" : "FAIL", name, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
};
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), size: () => m.size }; };

const L = (level, promotion = 0, more = {}) => ({ level, promotion, job: "warrior", ...more });
const M = (level, evolved, promotion = 0) => L(level, promotion, { job: "monster", evolved });
check("환산 레벨: 기본·1차·2차·마스터·마지막 진화·모름", [L(20), L(1, 1), L(10, 2), L(20, 3), M(45, true), M(45, false), M(20, true, 3), {}].map(convLevel), [20, 20, 49, 79, 84, 45, 79, 1]);
check("Lv1 주인공은 Lv6 까지 초대", [canInviteLevel(L(6), L(1)), canInviteLevel(L(7), L(1))], [true, false]);
check("승급 전 Lv50 은 마스터 Lv55 를 못 부른다 (#1030)", canInviteLevel(L(55, 3), L(50)), false);
check("마스터 Lv50 은 마스터 Lv55 를 부른다", [canInviteLevel(L(55, 3), L(50, 3)), canInviteLevel(L(55, 3), L(49, 3))], [true, false]);
check("막힘 문구", [inviteFrom(L(55, 3), L(50)), inviteFrom(L(41, 2), L(20)), inviteFrom(L(20, 1), L(5)), inviteFrom(L(12), L(1)), inviteFrom(L(55, 3), M(30, false)), inviteFrom(L(30, 2), M(30, false))],
  ["마스터 Lv50", "2차 Lv36", "1차 Lv15", "Lv7", "마스터 Lv50", "마지막 진화 Lv25"]);
let off = 0;   // 문구가 말한 단계·레벨이면 정말 초대되고, 한 레벨 낮으면 안 된다
for (const cp of [0, 1, 2, 3]) for (let cl = 1; cl <= 55; cl++) for (const hp of [0, 1, 2, 3]) {
  if (canInviteLevel(L(cl, cp), L(1, hp))) continue;
  const m = /^(?:(1차|2차|마스터) )?Lv(\d+)$/.exec(inviteFrom(L(cl, cp), L(1, hp)));
  const p = m[1] ? ["", "1차", "2차", "마스터"].indexOf(m[1]) : 0;
  if (!canInviteLevel(L(cl, cp), L(+m[2], p)) || (+m[2] > 1 && canInviteLevel(L(cl, cp), L(m[2] - 1, p)))) off++;
}
check("막힘 문구의 레벨이 실제 경계와 같다", off, 0);

const st = memory();
const card = { actor: 17, level: 50, name: null, promotion: 3, mods: [7, 8, 9, 10, 11, -20], skills: [1], equips: [2, 0, 0, 0, 0] };
check("5 넘게 높으면 넣지 않는다", addTestInvite(st, "pr1", 2, { card, owner_nickname: "곰" }, L(30, 3)), null);
const a = addTestInvite(st, "pr1", 2, { card: { ...card, level: 35 }, owner_nickname: "곰" }, L(30, 3));
const b = addTestInvite(st, "pr1", 2, { card: { ...card, level: 12 }, owner_nickname: "곰" }, L(30, 3));
const c = addTestInvite(st, "pr1", 5, { card: { ...card, level: 49 }, owner_nickname: "곰" }, L(44, 3));
check("번호는 1부터 이어서, 레벨은 세이브마다", [a, b, c], [{ id: 1, level: 35 }, { id: 2, level: 12 }, { id: 3, level: 49 }]);
const p = testPending(st, "pr1");
check("슬롯별 대기 초대 (서버 모양)", [[...p.keys()], p.get(2).map((x) => [x.id, x.level, x.owner_nickname])], [[2, 5], [[1, 35, "곰"], [2, 12, "곰"]]]);
check("다른 테스트 칸에는 없다", testPending(st, "pr2").size, 0);
clearTestInvites(st, "pr1");
check("지운 뒤 비고 번호는 이어진다", [testPending(st, "pr1").size, addTestInvite(st, "pr1", 1, { card: { ...card, level: 14 }, owner_nickname: "" }, L(9, 3)).id], [0, 4]);
check("저장소는 테스트 칸 하나만 쓴다", st.size(), 1);

// 서버에 쓰는 호출이 없다: 이 모듈은 네트워크를 가져오지 않는다
const src = fs.readFileSync(path.join(root, "docs/play/test-invite.js"), "utf8");
check("test-invite.js 는 가져오는 것이 없다", /^import /m.test(src), false);
const app = fs.readFileSync(path.join(root, "docs/play/app.js"), "utf8");
const body = app.slice(app.indexOf("if (testId) {\n          // 서버에는"), app.indexOf("const r = await sync.createInvite"));
check("테스트 초대 분기는 서버 호출을 하지 않는다", /sync\.|createInvite|logEvent/.test(body), false);

// 세이브 사본에 써 넣기 (실제와 같은 prepareInvite → writeInvites)
const entry = ["켈", "닌자", "주인공3", 2, "특별3", 0, 1, [[100, 10, 10], [20, 1, 1], [5, 1, 1], [3, 0, 0], [4, 0, 0], [6, 1, 1]]];
const look = { sprite: "G1_닌자", spriteIndex: 7, face: "G1_닌자", faceIndex: 7 };
const one = prepareInvite(testPending(st, "pr1").get(1)[0], entry, look);
check("카드 레벨 14(주인공 9 + 5) 그대로 준비된다 (곡선은 끝 값까지 + 보정 − 1)", [one.level, one.mods[0]], [14, 120 + 7 - 1]);
const raw = new Uint8Array(fs.readFileSync(file));
check("옛 세이브(액터 267 미만)는 쓰지 않는다", canWriteInvites(raw) ? "쓸 수 있음" : writeInvites(raw, [one]) === raw, canWriteInvites(raw) ? "쓸 수 있음" : true);
if (canWriteInvites(raw)) check("쓸 수 있는 세이브에는 칸에 들어간다", inviteCells(writeInvites(raw, [one]))[0].id, one.id);

console.log(bad ? `FAILED ${bad}` : "ALL PASS");
process.exit(bad ? 1 : 0);

// 테스트 링크의 파티 초대 (node tools/test-invite-testmode.mjs [세이브.lsd])
// 대기 초대 적기·레벨 맞춤·서버에 쓰는 호출이 없는지·세이브 사본에 써 넣기를 모의 데이터로 시험한다.
import fs from "node:fs";
import path from "node:path";
import { addTestInvite, canInviteLevel, clearTestInvites, inviteLevel, testPending } from "../docs/play/test-invite.js";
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

check("카드 레벨이 주인공 + 5 보다 높으면 주인공 + 5", inviteLevel(50, 30), 35);
check("주인공 + 5 까지는 그대로", [inviteLevel(35, 30), inviteLevel(33, 30)], [35, 33]);
check("Lv1 주인공은 Lv6 까지 초대", [canInviteLevel(6, 1), canInviteLevel(7, 1)], [true, false]);
check("주인공 Lv30 은 Lv35 까지", [canInviteLevel(35, 30), canInviteLevel(36, 30), canInviteLevel(12, 30)], [true, false, true]);
check("카드 레벨이 낮으면 카드 레벨", inviteLevel(12, 30), 12);
check("같으면 그대로", inviteLevel(30, 30), 30);
check("레벨을 모르면 1", inviteLevel(undefined, undefined), 1);

const st = memory();
const card = { actor: 17, level: 50, name: null, promotion: 3, mods: [7, 8, 9, 10, 11, -20], skills: [1], equips: [2, 0, 0, 0, 0] };
check("5 넘게 높으면 넣지 않는다", addTestInvite(st, "pr1", 2, { card, owner_nickname: "곰" }, 30), null);
const a = addTestInvite(st, "pr1", 2, { card: { ...card, level: 35 }, owner_nickname: "곰" }, 30);
const b = addTestInvite(st, "pr1", 2, { card: { ...card, level: 12 }, owner_nickname: "곰" }, 30);
const c = addTestInvite(st, "pr1", 5, { card: { ...card, level: 49 }, owner_nickname: "곰" }, 44);
check("번호는 1부터 이어서, 레벨은 세이브마다", [a, b, c], [{ id: 1, level: 35 }, { id: 2, level: 12 }, { id: 3, level: 49 }]);
const p = testPending(st, "pr1");
check("슬롯별 대기 초대 (서버 모양)", [[...p.keys()], p.get(2).map((x) => [x.id, x.level, x.owner_nickname])], [[2, 5], [[1, 35, "곰"], [2, 12, "곰"]]]);
check("다른 테스트 칸에는 없다", testPending(st, "pr2").size, 0);
clearTestInvites(st, "pr1");
check("지운 뒤 비고 번호는 이어진다", [testPending(st, "pr1").size, addTestInvite(st, "pr1", 1, { card: { ...card, level: 14 }, owner_nickname: "" }, 9).id], [0, 4]);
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

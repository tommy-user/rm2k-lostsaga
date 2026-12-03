// 테스트 링크의 파티 초대: 서버에 만들지 않고, 이 브라우저의 테스트 칸에 «대기 초대» 로 적어 둔다.
// 게임을 켤 때 (실제 이어하기와 같은 길로) 세이브 사본에 써 넣는다 (app.js loadTestInvites → writeInvites).
// 값 모양은 서버의 대기 초대와 같다: {id, card, level, owner_nickname}.

const key = (testId) => `lostsaga-test-invites:${testId}`;
const ID_MAX = 9999999;

const read = (storage, testId) => {
  try {
    const v = JSON.parse(storage.getItem(key(testId)) ?? "null");
    if (v && typeof v.next === "number" && v.slots && typeof v.slots === "object") return v;
  } catch {}
  return { next: 1, slots: {} };
};

// 초대할 수 있는 레벨: 그 세이브 주인공 레벨 + 5 까지 (세린 파티와 같은 규칙, 서버 create_invite 의 level_gap 과 같음, 운영 지시 #410).
// Lv1 주인공은 Lv6 까지. 들어갈 레벨은 카드 레벨 그대로다 (inviteLevel 은 혹시 넘은 값이 와도 상한으로 자른다).
export const INVITE_LEVEL_GAP = 5;
export const canInviteLevel = (cardLevel, hostLevel) => (Number(cardLevel) || 1) <= (Number(hostLevel) || 1) + INVITE_LEVEL_GAP;
export const inviteLevel = (cardLevel, hostLevel) => Math.max(1, Math.min(Number(cardLevel) || 1, (Number(hostLevel) || 1) + INVITE_LEVEL_GAP));

// 슬롯 → 대기 초대 목록
export function testPending(storage, testId) {
  return new Map(Object.entries(read(storage, testId).slots).map(([s, list]) => [Number(s), list]));
}

// slot 의 세이브(주인공 레벨 hostLevel)에 카드를 초대한다. 돌려주는 값 {id, level}, 레벨이 5 넘게 높으면 null
export function addTestInvite(storage, testId, slot, { card, owner_nickname }, hostLevel) {
  if (!canInviteLevel(card.level, hostLevel)) return null;
  const st = read(storage, testId);
  const id = st.next > ID_MAX ? 1 : st.next;
  const level = inviteLevel(card.level, hostLevel);
  (st.slots[slot] ??= []).push({ id, card, level, owner_nickname: owner_nickname ?? "" });
  st.next = id + 1;
  storage.setItem(key(testId), JSON.stringify(st));
  return { id, level };
}

// 테스트 세이브를 지울 때 대기 초대도 비운다 (번호는 이어서 올린다).
export function clearTestInvites(storage, testId) {
  const st = read(storage, testId);
  st.slots = {};
  storage.setItem(key(testId), JSON.stringify(st));
}

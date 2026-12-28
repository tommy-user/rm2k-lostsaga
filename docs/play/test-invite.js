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

// 초대할 수 있는 레벨: «환산 레벨» 로 그 세이브 주인공 + 5 까지 (운영 지시 #410·#1030. 게임 안 동료, 서버 create_invite 의 level_gap 과 같은 규칙).
// 승급하면 레벨이 내려가므로 단계만큼 더해 비교한다. 몬스터는 1차·2차가 없어 마지막 진화(evolved)를 2차와 같게 본다.
// c 는 카드나 세이브 요약 {level, promotion, job, evolved}. 들어갈 레벨은 카드 레벨 그대로다.
export const INVITE_LEVEL_GAP = 5;
const TIER_OFFSET = [0, 19, 39, 59];
const tierOf = (c) => Number(c.promotion) || (c.job === "monster" && c.evolved ? 2 : 0);
export const convLevel = (c) => Math.max(1, Number(c.level) || 1) + (TIER_OFFSET[tierOf(c)] ?? 0);
export const canInviteLevel = (card, host) => convLevel(card) <= convLevel(host) + INVITE_LEVEL_GAP;

// 이 세이브가 어디까지 크면 초대할 수 있는지: "마스터 Lv50". 단계는 보통 그 환산 레벨에 있는 단계(1차 20부터, 2차 50부터, 마스터 79부터)와 지금 단계 중 높은 쪽.
export function inviteFrom(card, host) {
  const need = convLevel(card) - INVITE_LEVEL_GAP;
  const monster = host.job === "monster";
  const usual = need >= 79 ? 3 : monster ? (need > 45 ? 2 : 0) : need >= 50 ? 2 : need >= 20 ? 1 : 0;
  const tier = Math.max(usual, tierOf(host));
  const name = (monster ? ["", "", "마지막 진화", "마스터"] : ["", "1차", "2차", "마스터"])[tier];
  return `${name} Lv${Math.max(1, need - TIER_OFFSET[tier])}`.trim();
}

// 슬롯 → 대기 초대 목록
export function testPending(storage, testId) {
  return new Map(Object.entries(read(storage, testId).slots).map(([s, list]) => [Number(s), list]));
}

// slot 의 세이브(요약 host)에 카드를 초대한다. 돌려주는 값 {id, level}, 환산 레벨이 5 넘게 높으면 null
export function addTestInvite(storage, testId, slot, { card, owner_nickname }, host) {
  if (!canInviteLevel(card, host)) return null;
  const st = read(storage, testId);
  const id = st.next > ID_MAX ? 1 : st.next;
  const level = Math.max(1, Number(card.level) || 1);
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

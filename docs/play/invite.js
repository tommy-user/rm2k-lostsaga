import { JOBS } from "./look.js";
// 유저 동료 초대: 서버가 준 초대(카드)를 세이브 사본에 써 넣을 값으로 바꾼다 (쓰는 쪽은 lsd.js 의 writeInvites).
// 몸체 액터의 DB 능력치 곡선은 모든 레벨 1 이라, 보정 칸에 «그 캐릭터의 곡선 값(레벨) + 그 캐릭터의 보정 − 1» 을 쓴다.
// 장비 수치는 엔진이 더하므로 넣지 않는다.

// actors.json 곡선은 레벨마다 앞 값과의 차이다 (tools/build-play.mjs). level 까지 더해 그 레벨의 값 6개 [최대HP, 최대MP, 공격, 방어, 정신, 민첩].
export function curveAt(rows, level) {
  return rows.map((r) => {
    let v = 0;
    for (let i = 0; i < Math.min(level, r.length); i++) v += r[i];
    return v;
  });
}

// 몬스터 주인공(액터 95)의 기술 중 초대 동료에게 주지 않는 것 (운영 지시 #985). 필드에서 «내 주인공» 을 옮기거나 모습을 바꾸거나,
// 원래 주인공 액터에게만 걸려 동료가 쓰면 MP 만 나가는 것: 언써몬 268, 높이·낮게 날기 272·273·3703·3704, 흑마 탑승·하차 274·275,
// 아이언골렘 소환 277, 데빌귀환 279, 차원의문 281, 마족의 본성 290.
const MONSTER_ACTOR = 95;
const MONSTER_SELF_SKILLS = new Set([268, 272, 273, 274, 275, 277, 279, 281, 290, 3703, 3704]);

// inv: 서버의 대기 초대 {id, card, level, owner_nickname}, entry: actors.json 의 그 주인공 액터 줄, look: resolveLook 한 모습.
// 곡선을 모르면(옛 actors.json) null — 그 초대는 쓰지 않고 다음 기회로 미룬다.
export function prepareInvite(inv, entry, look) {
  const card = inv.card;
  if (!entry?.[7]) return null;
  // 레벨: 초대할 때 서버가 정한 값 (카드 레벨 그대로. 환산 레벨이 내 주인공 + 5 보다 높은 캐릭터는 서버가 초대를 거절한다). 그 레벨의 곡선 값을 쓴다.
  const level = Math.max(1, Number(inv.level) || Number(card.level) || 1);
  const base = curveAt(entry[7], level);
  return {
    id: inv.id,
    level,
    actor: card.actor,
    promo: card.promotion,
    name: card.name ?? entry[0],
    // 칭호 칸 = 직업 (세린·가디언처럼 상태 창 이름 옆에 직업이 보이게, 운영 지시 #415). 세이브 칭호는 승급 때 바뀐 이름(브레이커 …), 없으면 기본 직업 이름
    title: card.title || JOBS[card.job] || "",
    sprite: look.sprite,
    spriteIndex: look.spriteIndex,
    face: look.face,
    faceIndex: look.faceIndex,
    mods: card.mods.map((m, k) => base[k] + m - 1),
    skills: Number(card.actor) === MONSTER_ACTOR ? card.skills.filter((s) => !MONSTER_SELF_SKILLS.has(s)) : card.skills,
    equips: card.equips,
    dual: !!entry[6],
  };
}

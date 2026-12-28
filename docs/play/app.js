// 런처 화면: 홈(세이브 고르기) → 플레이(플레이어 + 화면 버튼).
import { SaveSync, readLocalSaves, getVersionInfo } from "./sync.js";
import { parseLsd, renameLeader, clearParallelCE, setVariable, forPc, VAR_TODAY, nameNormal, NAME_CHARS, NAME_MAX, inviteCells, writeInvites, canWriteInvites, INVITE } from "./lsd.js";
import { prepareInvite } from "./invite.js";
import { testPending, addTestInvite, canInviteLevel, inviteFrom, INVITE_LEVEL_GAP } from "./test-invite.js";
import { registerWorker, prepareFiles, preloadGraphics, installPreload } from "./files.js";
import { JOBS, PROMOTIONS, resolveLook, actorEntry, drawSprite, drawFace, clearArt, lookLine, growthText, playTime } from "./look.js";
import { createPad } from "./pad.js";
import { Minimap } from "./minimap.js";
import { Status } from "./status.js";
import { createSound } from "./sound.js";
import { createKeys, keyName } from "./keys.js";
import { initInstall } from "./install.js";

// 레이드는 탭 하나(「레이드」) 안에서 고른다. 서버 랭킹 종류 이름 → 프로필 칸의 짧은 이름
// 우르드의 샘·크라켄은 난이도마다 따로 줄을 세운다 (그 레이드 칩 아래 난이도 칩). 크라켄 노멀은 원래 종류 이름 "kraken" 그대로
const URDS = ["urd_normal", "urd_hard", "urd_veryhard"];
const KRAKENS = ["kraken", "kraken_hard", "kraken_veryhard"];
const MADNESSES = ["madness", "madness_hard", "madness_veryhard"];   // 꿈의 심연 (운영 지시 #580). 노멀 칭호는 madness 에만
const DUDAELS = ["dudael", "dudael_hard", "dudael_veryhard"];   // 두다엘 노멀은 원래 종류 이름 "dudael" 그대로
const TALOSES = ["talos_normal", "talos_hard", "talos_veryhard"];   // 탈로스의 배양실 (운영 지시 #921)
const DIFF_KINDS = { talos: TALOSES, urd: URDS, madness: MADNESSES, kraken: KRAKENS, dudael: DUDAELS };
const DIFF_NAME = Object.fromEntries(Object.values(DIFF_KINDS).flatMap((ks) => ks.map((k, i) => [k, ["노멀", "하드", "베리하드"][i]])));
const raidOf = (kind) => Object.keys(DIFF_KINDS).find((r) => DIFF_KINDS[r].includes(kind)) ?? kind;
const RAIDS = [...TALOSES, ...URDS, ...DUDAELS, ...MADNESSES, ...KRAKENS];
const RAID_SHORT = {};

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
// 테스트 링크(test/)에서 넘어오면 ?test=<id>&args=<플레이어 인자>&title=<제목> (운영 지시 #254).
// 홈 없이 바로 그 게임을 켠다. 화면·버튼은 웹판과 같고, 클라우드·기록은 쓰지 않는다.
// 바뀐 파일은 test/<id>/ 의 묶음을 받아 메모리에서 넘기고, 나머지는 웹판 게임(받아 둔 저장소)을 쓴다.
// 세이브는 게임 이름 t-<id> 라 /easyrpg/t-<id>/Save 에 따로 쌓인다.
const testId = (params.get("test") ?? "").replace(/[^a-z0-9-]/g, "");
const testArgs = /^(&[a-z-]+(=[\w%.-]*)?)*$/.test(params.get("args") ?? "") ? params.get("args") ?? "" : "";
const testDebug = /&test-play(&|$)/.test(testArgs);
const GAME = testId ? `t-${testId}` : "lostsaga";
// 홈 버튼은 테스트 페이지로 돌아간다 (채워 둔 바로 가기 칸은 back 으로 받아 둔다, 바로 시작 go 는 뺀다).
const testPage = testId ? (() => {
  const back = new URLSearchParams(params.get("back") ?? "");
  const q = new URLSearchParams(testId.startsWith("pr") ? { pr: testId.slice(2) } : { id: testId });
  for (const k of ["map", "at", "party", "troop"]) if (back.get(k)) q.set(k, back.get(k).slice(0, 40));
  return `../test/?${q}`;
})() : "";
// ?offline 이면 클라우드 없이 이 기기에만 저장한다 (기준 세이브를 만들 때 쓴다).
const offline = params.has("offline") || !!testId;
// 테스트 링크에서 &rank=1 이면 게임을 켜지 않고 랭킹만 보인다. 랭킹·초대 카드는 로그인 없이 읽기만 하고, 초대는 테스트 세이브 칸에 적어 둔다 (test-invite.js).
const rankMode = !!testId && params.has("rank");
const TEST_SAVE_DIR = `/easyrpg/${GAME}/Save`;
// 내 컴퓨터(127.0.0.1)에서 띄울 때만 ?dev=test-play 처럼 플레이어 인자를 더 줄 수 있다. 배포 주소에서는 무시한다.
const dev = location.hostname === "127.0.0.1" && params.get("dev") ? `&${params.get("dev")}` : "";
// Google 로그인에서 돌아올 때 실패하면 주소에 error_code 가 붙어 온다. 읽고 지운다.
const authParams = new URLSearchParams(location.hash.slice(1) + "&" + location.search.slice(1));
const authError = authParams.get("error_code") || authParams.get("error");
if (authError) {
  for (const k of ["error", "error_code", "error_description"]) params.delete(k);
  history.replaceState(null, "", location.pathname + (params.size ? `?${params}` : ""));
}
const search = location.search;
const returnTo = location.origin + location.pathname;

const touch = matchMedia("(hover: none), (pointer: coarse)").matches;
document.body.classList.toggle("touch", touch);
document.body.classList.toggle("test", !!testId);
document.body.classList.toggle("test-play", testDebug);

// 홈 일러스트: 그림이 테두리에서 잘리지 않는 것들 중 하나.
const ARTS = [
  ["warrior_m", "워리어 카이져"], ["priest_m", "프리스트 리안"], ["tamer_m", "테이머 크로노"], ["tamer_f", "테이머 루이"],
  ["fighter_m", "격투가 카론"], ["fighter_f", "격투가 메이"], ["thief_m", "도적 메테르"], ["thief_f", "도적 페이란"],
  ["ninja_m", "닌자 켈"], ["necro_m", "네크로맨서 테일즈"], ["necro_f", "네크로맨서 루나"], ["anti_m", "안티프리스트 하사드"],
];
const [artId, artName] = ARTS[Math.floor(Math.random() * ARTS.length)];
$("#art-img").src = `../assets/img/illust/${artId}.webp`;
$("#art-name").textContent = artName;

getVersionInfo().then((v) => {
  if (!v) return;
  $("#version").textContent = v.game;
  $("#version").title = `게임 ${v.game} · ${new Date(v.built).toLocaleDateString("ko-KR")} 배포`;
  $("#version").hidden = false;
}).catch(() => {});

const mapNames = fetch("maps.json").then((r) => r.json()).catch(() => ({}));

// ---- 동기화 상태 ----

function setStatus(state, text) {
  for (const el of document.querySelectorAll(".sync")) {
    el.dataset.state = state;
    el.firstElementChild.textContent = text;
  }
}

const sync = new SaveSync(setStatus, (slot, bytes) => {
  const s = parseLsd(bytes);
  $("#play-title").textContent = `슬롯 ${slot} · ${who(s)}`;
  lastSave = { slot, time: Date.now() };
}, { readOnly: !!testId });
// 랭킹·초대 카드를 읽을 수 있는지 (테스트 링크는 로그인 없이 읽는다)
const canRead = () => sync.online || !!testId;

// ---- 세이브 표시 ----

const who = (s) => `${s.leader_name || "이름 없음"} Lv${s.level}`;

function when(t) {
  if (!t) return "";
  const d = new Date(t);
  const now = new Date();
  const hm = d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `오늘 ${hm}`;
  if (diff === 1) return `어제 ${hm}`;
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

// 오늘·내일 시각 (대표 캐릭터를 다시 바꿀 수 있는 때)
function soon(t) {
  const d = new Date(t);
  const hm = d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${d.toDateString() === new Date().toDateString() ? "오늘" : "내일"} ${hm}`;
}

function fillSum(el, save, names, label) {
  el.querySelector(".when").textContent = `${label} · ${when(save.time)}`;
  el.querySelector(".who").textContent = who(save.sum);
  el.querySelector(".where").textContent = names[save.sum.map_id] ?? `맵 ${save.sum.map_id}`;
}

// PC판용 세이브 받기. 오늘 날짜 변수는 0 으로 바꿔 내보낸다.
function download(slot, bytes, name = `Save${String(slot).padStart(2, "0")}.lsd`) {
  try {
    bytes = forPc(bytes);
  } catch (e) {
    console.warn("[save] 날짜 지우기 실패", e);
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

let homeOpened = false;  // 홈 버튼이 처음 켜졌는지 (시작 기록)
let saves = [];  // 이 기기의 세이브 [{slot, bytes, time, sum}]

async function renderHome() {
  const names = await mapNames;
  saves = [];
  for (const [slot, v] of await readLocalSaves()) {
    try {
      saves.push({ slot, ...v, sum: parseLsd(v.bytes) });
    } catch (e) {
      console.warn("[launcher] slot", slot, e);
    }
  }
  saves.sort((a, b) => a.slot - b.slot);
  const latest = saves.reduce((a, b) => (!a || b.time > a.time ? b : a), null);

  const cont = $("#btn-continue");
  $("#latest").hidden = !latest;
  $("#no-save").hidden = !!latest;
  if (latest) {
    fillSum($("#latest"), latest, names, `슬롯 ${latest.slot}`);
    cont.lastElementChild.textContent = "이어하기";
    cont.onclick = () => launch(`&load-game-id=${latest.slot}`, `슬롯 ${latest.slot} · ${who(latest.sum)}`, latest);
  } else {
    cont.lastElementChild.textContent = "새 게임 시작";
    cont.onclick = () => newGame();
  }
  $("#btn-new").hidden = !latest;
  for (const b of [cont, $("#btn-new"), $("#btn-title")]) b.disabled = false;
  if (!homeOpened) {
    homeOpened = true;
    sync.logEvent("open", { detail: filesState, ms: performance.now() });
  }

  renderAccount(saves.length);
  await loadRep();
  const repOf = repSlots();

  $("#saves-meta").textContent = saves.length
    ? `${saves.length}개${sync.online ? "" : " · 오프라인"}`
    : "없음";
  const list = $("#slot-list");
  list.replaceChildren(...saves.map((s) => {
    const li = $("#slot-tpl").content.firstElementChild.cloneNode(true);
    li.classList.toggle("latest", s === latest);
    fillSum(li, s, names, `슬롯 ${s.slot}${s === latest ? " · 최근" : ""}`);
    resolveLook(s.sum.leader).then((l) => {
      drawSprite(li.querySelector("img.px"), l);
      if (l.title) li.querySelector(".where").prepend(`${l.title} · `);
    });
    if (repOf.includes(s.slot)) {
      const b = document.createElement("span");
      b.className = "badge";
      b.textContent = reps.length > 1 ? `대표 ${repOfSlot(s.slot)}` : "대표";
      li.querySelector(".who").append(b);
    }
    const menu = li.querySelector('[data-act="menu"]');
    menu.setAttribute("aria-label", `슬롯 ${s.slot} 메뉴`);
    menu.onclick = (e) => { e.stopPropagation(); openSlotMenu(s, menu); };
    const load = li.querySelector('[data-act="load"]');
    load.setAttribute("aria-label", `슬롯 ${s.slot} 이어하기`);
    load.onclick = () => launch(`&load-game-id=${s.slot}`, `슬롯 ${s.slot} · ${who(s.sum)}`, s);
    return li;
  }));
  renderProfile();
}

// ---- 슬롯 메뉴 ----

const slotMenu = $("#slot-menu");
function closeSlotMenu() {
  slotMenu.hidden = true;
  slotMenu.opener?.setAttribute("aria-expanded", "false");
}
function openSlotMenu(s, btn) {
  if (!slotMenu.hidden && slotMenu.opener === btn) return closeSlotMenu();
  closeSlotMenu();
  slotMenu.opener = btn;
  btn.setAttribute("aria-expanded", "true");
  const rename = slotMenu.querySelector('[data-m="rename"]'), exp = slotMenu.querySelector('[data-m="export"]');
  rename.onclick = () => { closeSlotMenu(); openRename(s); };
  fillRepMenu(s);
  exp.onclick = () => { closeSlotMenu(); download(s.slot, s.bytes); };
  const r = btn.getBoundingClientRect();
  slotMenu.hidden = false;
  const w = slotMenu.offsetWidth;
  slotMenu.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + scrollX}px`;
  slotMenu.style.top = `${r.bottom + 6 + scrollY}px`;
  rename.focus();
}
// 메뉴에서 바로 대표 1·2·3 중 칸을 골라 이 세이브의 플레이를 넣는다. 칸마다 지금 대표 이름을 보인다.
function fillRepMenu(s) {
  const box = $("#slot-reps");
  box.hidden = !canChooseRep();
  if (box.hidden) return;
  const mine = repOfSlot(s.slot);
  box.replaceChildren(...Array.from({ length: MAX_REPS }, (_, i) => {
    const n = i + 1;
    const cur = reps.find((r) => r.rep_slot === n);
    const same = mine === n, locked = !!cur && !same && repLocked(n);
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.setAttribute("aria-pressed", String(same));
    if (locked) b.setAttribute("aria-disabled", "true");
    b.append(`대표 ${n}`);
    const sub = document.createElement("small");
    sub.textContent = same ? "지금 이 캐릭터" : locked ? `${soon(cur.next_change_at)} 부터` : cur ? (cur._name || "다른 캐릭터") : "비어 있음";
    b.append(sub);
    b.onclick = async () => {
      if (same) return closeSlotMenu();
      if (locked) return toast(`대표 ${n} 은 ${soon(cur.next_change_at)} 부터 바꿀 수 있습니다`);
      closeSlotMenu();
      try {
        const r = await sync.setRepresentative(s.slot, n);
        if (r === "ok") { toast(`대표 ${n} 로 정했습니다`); return await renderHome(); }
        toast(REP_ERRORS[r] ?? "정하지 못했습니다.");
      } catch (e) {
        console.warn("[launcher] representative", e);
        toast("정하지 못했습니다. 잠시 뒤 다시 해 주세요.");
      }
    };
    return b;
  }));
}
document.addEventListener("click", (e) => { if (!slotMenu.contains(e.target)) closeSlotMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !slotMenu.hidden) closeSlotMenu(); });

function toast(text) {
  const t = $("#toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 4000);
}

// ---- 계정 ----

function renderAccount(saveCount) {
  const box = $("#account");
  box.hidden = offline || !sync.user;
  $("#who-chip").hidden = box.hidden;
  if (box.hidden) return;
  $("#nick-form").hidden = true;
  const btn = $("#acct-btn");
  const cancel = $("#acct-cancel");
  const set = (title, note, label, action, warn = false) => {
    $("#acct-title").textContent = title;
    $("#acct-note").textContent = note;
    btn.lastElementChild.textContent = label;
    btn.firstElementChild.style.display = action === logout ? "none" : "";
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await action();
      } catch (e) {
        console.warn("[launcher] auth", e);
        btn.disabled = false;
        set("Google 연결 안 됨", e.message ?? String(e), label, action, true);
      }
    };
    box.classList.toggle("warn", warn);
    cancel.hidden = !warn;
  };
  const link = () => sync.linkGoogle(returnTo);
  const login = () => sync.signInGoogle(returnTo);
  const logout = async () => { await sync.signOut(); location.assign(returnTo); };
  cancel.onclick = () => { authErrorShown = true; renderAccount(saveCount); };

  $("#who-chip").textContent = sync.anonymous ? "게스트" : sync.accountName;
  if (authError && !authErrorShown) {
    if (authError === "identity_already_exists") {
      set("이 Google 계정은 이미 다른 세이브 계정에 연결돼 있습니다",
        saveCount
          ? `그 계정으로 로그인하면 이 브라우저의 게스트 세이브 ${saveCount}개는 사라집니다. 필요하면 먼저 내보내기로 받아 두세요.`
          : "그 계정으로 로그인하면 그 계정의 세이브를 받습니다.",
        "그 계정으로 로그인", login, true);
    } else {
      set("Google 연결 안 됨", authError, "다시 시도", sync.anonymous ? link : login, true);
    }
  } else if (!sync.anonymous) {
    set(sync.accountName, "Google 계정입니다. 다른 기기에서도 이 계정으로 로그인하면 이어 할 수 있습니다.", "로그아웃", logout);
    renderNickname();
  } else if (saveCount) {
    set("게스트", "게스트 세이브는 랭킹에 오르지 않고, 브라우저 기록을 지우면 사라집니다. Google 계정을 연결하면 다른 기기에서도 이어 합니다.", "Google 계정 연결", link);
  } else {
    set("게스트", "Google 계정으로 로그인하면 다른 기기에서 저장한 세이브를 받습니다.", "Google로 로그인", login);
  }
}
let authErrorShown = false;

// 게스트 세이브 안내 (홈). 세이브가 어느 정도 쌓인 게스트에게만, 닫으면 7일 동안 안 띄운다.
const GUEST_NOTE = "lostsaga-guest-note";
const GUEST_NOTE_DAYS = 7;
function guestNoteClosedRecently() {
  try {
    const t = Date.parse(localStorage.getItem(GUEST_NOTE) ?? "");
    return Number.isFinite(t) && Date.now() - t < GUEST_NOTE_DAYS * 86400000;
  } catch { return false; }
}
function renderGuestNote() {
  const box = $("#guest-note");
  if (!box) return;
  const install = $("#install");
  const installLink = !install.hidden && !install.querySelector(".link").hidden;  // 설치 안내가 Google 연결을 이미 권하는 중
  const level = saves.reduce((m, v) => Math.max(m, v.sum?.level ?? 0), 0);
  box.hidden = !(sync.user && sync.anonymous && !offline && !testId && (level >= 10 || saves.length >= 2) && !installLink && !guestNoteClosedRecently());
}
document.addEventListener("install-render", renderGuestNote);
$("#guest-link").onclick = async (e) => {
  const b = e.currentTarget;
  b.disabled = true;
  try {
    await sync.linkGoogle(returnTo);
  } catch (err) {
    console.warn("[launcher] auth", err);
    b.disabled = false;
  }
};
$("#guest-close").onclick = () => {
  try { localStorage.setItem(GUEST_NOTE, new Date().toISOString()); } catch { /* 저장 못 해도 이번에만 */ }
  $("#guest-note").hidden = true;
};

// 정식(Google) 계정만 닉네임을 정한다. 랭킹 등 남에게 보이는 곳에는 닉네임과 고유 아이디(#XXXXXX)가 나간다.
// 서버(set_nickname)와 같은 규칙. 저장하기 전에 무엇이 틀렸는지 바로 알려 주려고 여기서도 본다.
const NICK_CHARS = /^[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9 _.~!?'^*♡♥☆★♪♬·-]+$/;
const NICK_LETTER = /[가-힣ㄱ-ㅎㅏ-ㅣA-Za-z0-9]/;
const NICK_SYMBOLS = "_ - . ~ ! ? ' ^ * ♡ ♥ ☆ ★ ♪ ♬ ·";
// 닉네임을 안 정한 정식 계정에는 서버가 "닉네임없음XXXXXX" 를 임시로 붙여 랭킹에 올린다 (ensure_profile).
const autoNick = (p) => /^닉네임없음[2-9A-HJ-NP-Z]{6}$/.test(p?.nickname ?? "");
const nickNormal = (s) => s.normalize("NFC").trim().replace(/\s+/g, " ");
function nickProblem(s) {
  const n = nickNormal(s);
  if ([...n].length < 2 || [...n].length > 12) return "2~12자로 정해 주세요.";
  const bad = [...new Set([...n].filter((c) => !NICK_CHARS.test(c)))];
  if (bad.length) return `쓸 수 없는 글자: ${bad.join(" ")} (한글·영문·숫자·띄어쓰기와 ${NICK_SYMBOLS})`;
  if (!NICK_LETTER.test(n)) return "글자나 숫자를 하나는 넣어 주세요.";
  return null;
}
const NICK_ERRORS = {
  invalid: `2~12자. 한글·영문·숫자·띄어쓰기와 기호 ${NICK_SYMBOLS} 를 쓸 수 있습니다.`,
  banned: "쓸 수 없는 닉네임입니다.",
  too_soon: "닉네임은 하루에 한 번 바꿀 수 있습니다.",
  anonymous: "Google 계정으로 로그인하면 닉네임을 정할 수 있습니다.",
};
async function renderNickname() {
  if (!sync.online) return;
  const form = $("#nick-form"), input = $("#nick-input"), btn = $("#nick-btn"), msg = $("#nick-msg");
  const show = (profile) => {
    const auto = !profile || autoNick(profile);
    input.value = auto ? "" : profile.nickname;
    btn.textContent = auto ? "정하기" : "바꾸기";
    msg.className = "";
    msg.textContent = !profile ? "랭킹 등에 보이는 이름입니다. 한 번 정하면 하루에 한 번 바꿀 수 있습니다."
      : auto ? `지금은 임시 닉네임(${profile.nickname})으로 랭킹에 보입니다. 정하면 바뀝니다.`
      : `고유 아이디 #${profile.public_id}`;
    form.hidden = false;
  };
  let profile = null;
  try {
    profile = await sync.myProfile();
  } catch (e) {
    console.warn("[launcher] profile", e);
    return;
  }
  show(profile);
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const problem = nickProblem(input.value);
    if (problem) {
      msg.className = "err";
      msg.textContent = problem;
      return;
    }
    btn.disabled = true;
    try {
      const r = await sync.setNickname(nickNormal(input.value));
      if (r === "ok") {
        profile = await sync.myProfile();
        show(profile);
        msg.textContent = `저장했습니다. 고유 아이디 #${profile.public_id}`;
      } else {
        msg.className = "err";
        msg.textContent = NICK_ERRORS[r] ?? "저장하지 못했습니다.";
      }
    } catch (e) {
      console.warn("[launcher] nickname", e);
      msg.className = "err";
      msg.textContent = "저장하지 못했습니다. 잠시 뒤 다시 해 주세요.";
    }
    btn.disabled = false;
  };
}

// ---- 대표 캐릭터·프로필 ----
// 슬롯의 세이브가 속한 플레이를 대표로 정한다. 그 플레이를 저장할 때마다 서버가 대표 캐릭터를 갱신한다.

// 대표는 최대 3칸 (rep_slot 1~3). 칸마다 다른 플레이이고, 바꾸기는 칸마다 하루 1번이다.
let reps = [];
const MAX_REPS = 3;
const canChooseRep = () => !offline && sync.online && !sync.anonymous;
// 유저 동료 초대: 웹판에 열림 (v3.15, 운영 지시 #423). false 로 바꾸면 테스트 링크에서만.
const INVITE_OPEN = true;
const inviteOn = () => INVITE_OPEN || !!testId;
const canInviteNow = () => (testId ? true : canChooseRep());
// 세이브 슬롯이 가리키는 플레이가 대표인 칸 (아니면 null)
const repOfSlot = (slot) => reps.find((r) => r.run_id === sync.slotRuns.get(slot))?.rep_slot ?? null;
const repSlots = () => [...sync.slotRuns.keys()].filter((slot) => repOfSlot(slot) !== null);
const repLocked = (n) => {
  const r = reps.find((x) => x.rep_slot === n);
  return !!r && new Date(r.next_change_at) > new Date();
};

async function loadRep() {
  reps = [];
  if (!canChooseRep()) return;
  try {
    reps = await sync.myRepresentatives();
    await Promise.all(reps.map(async (r) => { r._name = (await resolveLook(r.look)).name; }));
  } catch (e) {
    console.warn("[launcher] representative", e);
  }
}

// 그 플레이의 업적 수 (게임 나의 정보 「업적」 탭과 같은 수, 서버가 세이브에서 센다). 업적이 생기기 전 세이브면 없음
const achievementText = (look) => (look && look.achievements != null && look.achievements_total ? `업적 ${look.achievements}/${look.achievements_total}` : "");

// 내 프로필: 닉네임 #고유아이디, 대표 캐릭터, 세 랭킹의 내 순위.
async function renderProfile() {
  const box = $("#profile");
  box.hidden = !canChooseRep();
  if (box.hidden) return;
  const face = box.querySelector(".face"), sprite = box.querySelector(".sprite");
  clearArt(face);
  clearArt(sprite);
  let profile = null;
  try {
    profile = await sync.myProfile();
  } catch (e) {
    console.warn("[launcher] profile", e);
  }
  const nick = $("#pf-nick");
  if (profile) {
    const id = document.createElement("small");
    id.textContent = ` #${profile.public_id}`;
    nick.replaceChildren(profile.nickname, id);
  } else {
    nick.textContent = "닉네임 없음";
  }
  $("#pf-ranks").hidden = !profile || !reps.length;
  if (!reps.length) {
    $("#pf-rep").textContent = "대표 캐릭터 없음";
    $("#pf-note").textContent = "저장하면 대표 캐릭터가 정해지고 랭킹에 오릅니다.";
    return;
  }
  const looks = await Promise.all(reps.map((r) => resolveLook(r.look)));
  drawFace(face, looks[0]);
  drawSprite(sprite, looks[0]);
  $("#pf-rep").replaceChildren(...reps.map((r, i) => {
    const line = document.createElement("div");
    const l = looks[i];
    line.textContent = `${reps.length > 1 ? `대표 ${r.rep_slot}` : "대표 캐릭터"} · ${[l.name, l.title, growthText(l), achievementText(r.look)].filter(Boolean).join(" · ")}`;
    return line;
  }));
  const slots = repSlots();
  const notes = [slots.length ? `대표는 슬롯 ${slots.join(", ")} 의 플레이 · 저장하면 갱신` : "대표 플레이가 슬롯에 없음"];
  if (reps.length === 1 && repLocked(reps[0].rep_slot)) notes.push(`다음 변경 ${soon(reps[0].next_change_at)}`);
  if (autoNick(profile)) notes.push("임시 닉네임 · 계정 상자에서 정할 수 있습니다");
  $("#pf-note").textContent = notes.join(" · ");
  if (!profile) return;
  $("#pf-invite-row").hidden = !inviteOn();
  if (inviteOn()) sync.inviteFights().then((n) => { $("#pf-invite").textContent = `${n}번`; }).catch(() => { $("#pf-invite").textContent = "—"; });
  // 난이도가 있는 레이드는 기록이 있는 가장 높은 난이도 한 줄
  for (const [raid, short] of [["talos", "탈로스"], ["urd", "샘"], ["dudael", "두다엘"], ["madness", "심연"], ["kraken", "크라켄"]]) {
    const dd = $(`#pf-rank-${raid}`), kinds = [...DIFF_KINDS[raid]].reverse();
    dd.textContent = `${short} …`;
    Promise.all(kinds.map((k) => sync.ranking(k, null, 1).then((rows) => rows.find((r) => r.me)).catch(() => null)))
      .then((mine) => {
        const i = mine.findIndex(Boolean), me = mine[i];
        dd.textContent = !me ? `${short} —` : `${short} ${DIFF_NAME[kinds[i]]} ${me.rank}위 · ${minSec(me.frames)}`;
        dd.title = dd.textContent;   // 휴대폰 칸이 좁으면 말줄임
      });
  }
  for (const kind of ["power", "growth", "adventure", "wave"]) {
    const dd = $(`#pf-rank-${kind}`);
    const pre = RAID_SHORT[kind] ? `${RAID_SHORT[kind]} ` : "";
    dd.textContent = `${pre}…`;
    sync.ranking(kind, null, 1)
      .then((rows) => {
        const me = rows.find((r) => r.me);
        dd.textContent = pre + (!me ? "—" : kind === "wave" ? `웨이브 ${me.value}` : RAID_SHORT[kind] ? `${me.rank}위 · ${minSec(me.frames)}` : `${me.rank}위`);
      })
      .catch(() => { dd.textContent = `${pre}—`; });
  }
}
$("#pf-pick").onclick = () => openPicker();

const REP_ERRORS = {
  too_soon: "대표 캐릭터는 하루에 한 번 바꿀 수 있습니다.",
  no_save: "이 슬롯은 아직 백업되지 않았습니다.",
  anonymous: "Google 계정으로 로그인하면 대표 캐릭터를 정할 수 있습니다.",
  duplicate: "이미 다른 대표 칸에 있는 캐릭터입니다.",
};

// "카이져로", "켈로", "아린으로": 마지막 글자 받침에 맞춰 조사를 붙인다 (ㄹ 받침은 "로").
function withRo(name) {
  const c = name.charCodeAt(name.length - 1) - 0xac00;
  const jong = c >= 0 && c < 11172 ? c % 28 : 0;
  return name + (jong === 0 || jong === 8 ? "로" : "으로");
}

// 대표 바꾸기: 대표 칸(1~3)과 세이브를 고르고 버튼으로 정한다.
async function openPicker(slot = null) {
  const dlg = $("#pick-dlg"), list = $("#pick-list"), ok = $("#pick-ok"), msg = $("#pick-msg"), chips = $("#pick-reps");
  const repOf = repSlots();
  let chosen = slot ?? saves.find((s) => sync.slotRuns.has(s.slot) && !repOf.includes(s.slot))?.slot ?? null;
  // 칸: 고른 슬롯이 이미 대표면 그 칸, 아니면 빈 칸 중 앞, 다 찼으면 바꿀 수 있는 칸 중 앞
  const nums = Array.from({ length: MAX_REPS }, (_, i) => i + 1);
  let chosenRep = (slot !== null && repOfSlot(slot)) || nums.find((n) => !reps.some((r) => r.rep_slot === n)) || nums.find((n) => !repLocked(n)) || 1;
  const looks = await Promise.all(saves.map((s) => resolveLook(s.sum.leader)));
  const update = () => {
    for (const b of chips.children) b.setAttribute("aria-pressed", String(Number(b.dataset.rep) === chosenRep));
    for (const li of list.children) li.setAttribute("aria-checked", String(Number(li.dataset.slot) === chosen));
    const s = saves.find((x) => x.slot === chosen);
    const at = s ? repOfSlot(s.slot) : null;            // 고른 세이브가 이미 대표인 칸
    const same = at === chosenRep, dup = at !== null && !same;
    const cur = reps.find((r) => r.rep_slot === chosenRep);
    const locked = !!cur && !same && repLocked(chosenRep);
    ok.disabled = !s || same || dup || locked;
    ok.textContent = s && !same && !dup ? `${withRo(looks[saves.indexOf(s)].name || who(s.sum))} 정하기` : "대표로 정하기";
    msg.className = "";
    msg.textContent = dup ? `이미 대표 ${at} 입니다`
      : locked ? `대표 ${chosenRep} 은 ${soon(cur.next_change_at)} 부터 바꿀 수 있습니다`
      : "정하면 이 칸은 하루 동안 다시 바꿀 수 없습니다";
  };
  chips.replaceChildren(...nums.map((n) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.rep = n;
    b.textContent = `대표 ${n}`;
    b.onclick = () => { chosenRep = n; update(); };
    return b;
  }));
  list.replaceChildren(...saves.map((s, i) => {
    const li = $("#pick-tpl").content.firstElementChild.cloneNode(true);
    li.dataset.slot = s.slot;
    const backed = sync.slotRuns.has(s.slot);
    li.querySelector(".pick-name").textContent = backed ? `${looks[i].name || who(s.sum)} Lv${s.sum.level}` : `슬롯 ${s.slot} · 백업 전`;
    li.querySelector(".pick-sub").textContent = backed ? `${looks[i].title} · 슬롯 ${s.slot}` : "온라인에서 한 번 저장하면 고를 수 있습니다";
    const tag = li.querySelector(".tag");
    tag.hidden = !repOf.includes(s.slot);
    tag.textContent = `지금 대표 ${repOfSlot(s.slot) ?? ""}`.trim();
    drawSprite(li.querySelector("img.px"), looks[i]);
    if (backed) {
      li.tabIndex = 0;
      li.onclick = () => { chosen = s.slot; update(); };
      li.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); li.onclick(); } };
    } else {
      li.setAttribute("aria-disabled", "true");
    }
    return li;
  }));
  update();
  ok.onclick = async () => {
    ok.disabled = true;
    try {
      const r = await sync.setRepresentative(chosen, chosenRep);
      if (r === "ok") {
        dlg.close();
        toast("대표 캐릭터를 바꿨습니다");
        return await renderHome();
      }
      msg.className = "err";
      msg.textContent = REP_ERRORS[r] ?? "정하지 못했습니다.";
    } catch (e) {
      console.warn("[launcher] representative", e);
      msg.className = "err";
      msg.textContent = "정하지 못했습니다. 잠시 뒤 다시 해 주세요.";
    }
    ok.disabled = false;
  };
  dlg.showModal();
}

// ---- 유저 동료 초대 ----
// 랭킹 줄을 누르면 그 사람의 대표 카드 → «파티 초대» → 내 세이브(슬롯) 고르기. 초대는 서버에 만들어 두고,
// 이어하기 때 플레이어에 넘기는 세이브 사본의 초대 칸에 써 넣는다 (기기·클라우드 원본은 그대로).

const INVITE_ERRORS = {
  anonymous: "Google 계정으로 로그인하면 초대할 수 있습니다.",
  no_save: "이 슬롯은 아직 백업되지 않았습니다.",
  same_run: "같은 플레이에는 넣을 수 없습니다.",
  too_many: "오늘은 더 초대할 수 없습니다.",
  no_card: "초대할 수 없는 캐릭터입니다.",
  no_owner: "초대할 수 없는 캐릭터입니다.",
  level_gap: `승급 단계까지 더해 내 레벨 +${INVITE_LEVEL_GAP} 까지만 초대할 수 있습니다.`,
};

const invitesBySlot = new Map();  // 슬롯 → 세이브 사본에 써 넣을 초대 (초대 번호 순, writeInvites 가 받는 모양)

// 서버 모양의 대기 초대 [{id, card, level, owner_nickname}] 를 세이브에 쓸 값으로 바꾼다 (초대 번호 순). 쓸 수 없는 것은 뺀다.
async function prepareAll(pending) {
  const list = [];
  for (const p of pending) {
    const entry = await actorEntry(p.card.actor);
    const look = await resolveLook({ ...p.card, promotion: p.card.promotion });
    const one = prepareInvite(p, entry, look);
    if (one) list.push(one);
  }
  return list.sort((a, b) => a.id - b.id);
}

// 테스트 링크: 이 브라우저의 테스트 칸에 적어 둔 초대를 모아 둔다 (게임을 켤 때 부른다).
async function loadTestInvites() {
  invitesBySlot.clear();
  try {
    for (const [slot, pending] of testPending(localStorage, testId)) {
      const list = await prepareAll(pending);
      if (list.length) invitesBySlot.set(slot, list);
    }
  } catch (e) {
    console.warn("[launcher] 테스트 초대 불러오기 실패", e);
    invitesBySlot.clear();
  }
}

// 이어하기 전에 부른다. 아직 세이브로 전해지지 않은 내 초대를, 그 플레이의 이 기기 세이브마다 모아 둔다.
// 실패해도 게임을 켜는 것을 막지 않는다 (다음 이어하기 때 다시).
async function loadInvites() {
  invitesBySlot.clear();
  if (!sync.online || sync.anonymous) return;
  try {
    const pending = await sync.pendingInvites();
    if (!pending.length) return;
    for (const s of saves) {
      const run = await sync.runOf(s.bytes, s.slot);
      if (!run) continue;
      const list = await prepareAll(pending.filter((x) => x.run_id === run));
      if (list.length) invitesBySlot.set(s.slot, list);
    }
  } catch (e) {
    console.warn("[launcher] 초대 불러오기 실패", e);
    invitesBySlot.clear();
  }
}

// 그 세이브의 초대 칸이 몇 개 찼는지 (세이브에 쓰인 칸 + 아직 안 쓴 대기 초대, 최대 3)
const inviteFill = (bytes, pending) => {
  const cells = inviteCells(bytes);
  const waiting = pending.filter((p) => !cells.some((c) => c.id === p.id)).length;
  return Math.min(INVITE.OPEN, cells.filter((c) => c.body !== 0).length + waiting);
};

async function openInvite(publicId, nickname) {
  const dlg = $("#invite-dlg"), list = $("#inv-list"), ok = $("#inv-ok"), msg = $("#inv-msg"), back = $("#inv-back");
  const head = $("#inv-h"), sub = $("#inv-sub");
  const idTag = ` #${publicId}`;
  head.textContent = `${nickname}${idTag}`;
  sub.textContent = "불러오는 중";
  list.replaceChildren();
  ok.hidden = true;
  back.hidden = true;
  msg.textContent = "";
  msg.className = "sheet-msg";
  $("#inv-fights").hidden = true;
  dlg.showModal();

  let cards, fights = 0;
  try {
    [cards, fights] = await Promise.all([sync.inviteCards(publicId), testId ? 0 : sync.inviteFights(publicId).catch(() => 0)]);
  } catch (e) {
    console.warn("[launcher] invite cards", e);
    sub.textContent = "불러오지 못했습니다.";
    return;
  }
  const looks = await Promise.all(cards.map((c) => resolveLook({ ...c.card })));
  $("#inv-fights").hidden = !!testId;
  $("#inv-fights").textContent = `다른 사람 파티에서 싸운 횟수 ${fights}`;
  if (!cards.length) {
    sub.textContent = "초대할 수 있는 대표 캐릭터가 없습니다.";
    return;
  }
  const canInvite = canInviteNow();
  let chosen = cards[0].rep_slot;
  const cardLine = (c) => `${JOBS[c.card.job] ?? ""} ${PROMOTIONS[c.card.promotion] ?? ""} Lv${c.card.level}`.trim();

  const showCards = () => {
    $("#inv-fights").hidden = !!testId;
    head.textContent = `${nickname}${idTag}`;
    sub.textContent = cards.length > 1 ? "대표 캐릭터" : "대표 캐릭터 1명";
    back.hidden = true;
    ok.hidden = false;
    ok.textContent = "파티 초대";
    ok.disabled = !canInvite;
    ok.onclick = () => showSaves();
    msg.className = "sheet-msg";
    msg.textContent = canInvite ? "" : offline || !sync.online ? "인터넷에 연결하면 초대할 수 있습니다." : INVITE_ERRORS.anonymous;
    list.setAttribute("aria-label", "대표 캐릭터");
    list.replaceChildren(...cards.map((c, i) => {
      const li = $("#inv-tpl").content.firstElementChild.cloneNode(true);
      li.dataset.rep = c.rep_slot;
      li.setAttribute("aria-checked", String(c.rep_slot === chosen));
      li.querySelector(".pick-name").textContent = `${looks[i].name || "이름 없음"}`;
      li.querySelector(".pick-sub").textContent = `대표 ${c.rep_slot} · ${cardLine(c)}`;
      li.querySelector(".tag").hidden = true;
      drawSprite(li.querySelector("img.px"), looks[i]);
      li.tabIndex = 0;
      li.onclick = () => { chosen = c.rep_slot; for (const x of list.children) x.setAttribute("aria-checked", String(Number(x.dataset.rep) === chosen)); };
      li.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); li.onclick(); } };
      return li;
    }));
  };

  const showSaves = async () => {
    const card = cards.find((c) => c.rep_slot === chosen);
    const look = looks[cards.indexOf(card)];
    const name = look.name || "이름 없음";
    head.textContent = `${name} 초대`;
    sub.textContent = "초대할 세이브";
    $("#inv-fights").hidden = true;
    back.hidden = false;
    back.onclick = showCards;
    ok.hidden = false;
    ok.textContent = testId ? "테스트 세이브에 넣기" : "초대하기";
    msg.className = "sheet-msg";
    msg.textContent = "";
    list.setAttribute("aria-label", "세이브");
    let pending = [];
    if (!testId) {
      try {
        pending = await sync.pendingInvites();
      } catch (e) {
        console.warn("[launcher] pending invites", e);
      }
    }
    const waitingTest = testId ? testPending(localStorage, testId) : new Map();
    const runs = testId ? saves.map(() => null) : await Promise.all(saves.map((s) => sync.runOf(s.bytes, s.slot)));
    const sl = await Promise.all(saves.map((s) => resolveLook(s.sum.leader)));
    let slot = null;
    const rows = saves.map((s, i) => {
      const li = $("#inv-tpl").content.firstElementChild.cloneNode(true);
      const backed = testId ? true : sync.slotRuns.has(s.slot);
      const same = testId ? false : (card.same_slots ?? []).includes(s.slot);
      const waiting = testId ? waitingTest.get(s.slot) ?? [] : pending.filter((p) => p.run_id === runs[i]);
      const fill = inviteFill(s.bytes, waiting);
      const writable = canWriteInvites(s.bytes);
      const gap = !canInviteLevel(card.card, s.sum);
      li.dataset.slot = s.slot;
      li.querySelector(".pick-name").textContent = `슬롯 ${s.slot} · ${sl[i].name || who(s.sum)} Lv${s.sum.level}`;
      li.querySelector(".pick-sub").textContent = !backed ? "백업 전" : same ? "같은 플레이" : gap ? `${inviteFrom(card.card, s.sum)} 부터 초대` : !writable ? "한 번 저장한 뒤 들어옴" : fill >= INVITE.OPEN ? `초대 칸 ${INVITE.OPEN}/${INVITE.OPEN} · 지금 동료와 바꿈` : `초대 칸 ${fill}/${INVITE.OPEN}`;
      li.querySelector(".tag").hidden = true;
      drawSprite(li.querySelector("img.px"), sl[i]);
      if (backed && !same && !gap && (!testId || writable)) {
        li.tabIndex = 0;
        li.onclick = () => { slot = s.slot; for (const x of list.children) x.setAttribute("aria-checked", String(Number(x.dataset.slot) === slot)); ok.disabled = false; };
        li.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); li.onclick(); } };
      } else {
        li.setAttribute("aria-disabled", "true");
      }
      li.setAttribute("aria-checked", "false");
      return li;
    });
    list.replaceChildren(...rows);
    if (!saves.length) msg.textContent = "세이브가 없습니다.";
    ok.disabled = true;
    ok.onclick = async () => {
      ok.disabled = true;
      try {
        if (testId) {
          // 서버에는 아무것도 만들지 않는다. 이 브라우저의 테스트 칸에만 적고, 게임을 켤 때 세이브 사본에 써 넣는다.
          const host = saves.find((x) => x.slot === slot);
          if (!addTestInvite(localStorage, testId, slot, { card: card.card, owner_nickname: nickname }, host.sum)) {
            msg.className = "sheet-msg err";
            msg.textContent = INVITE_ERRORS.level_gap;
            ok.disabled = false;
            return;
          }
          dlg.close();
          toast(`테스트 세이브에 넣음 · 슬롯 ${slot}`);
          return;
        }
        const r = await sync.createInvite(publicId, chosen, slot);
        if (r?.result === "ok") {
          dlg.close();
          toast(`슬롯 ${slot} · ${name} 초대됨`);
          return;
        }
        msg.className = "sheet-msg err";
        msg.textContent = INVITE_ERRORS[r?.result] ?? "초대하지 못했습니다.";
      } catch (e) {
        console.warn("[launcher] create invite", e);
        msg.className = "sheet-msg err";
        msg.textContent = "초대하지 못했습니다. 잠시 뒤 다시 해 주세요.";
      }
      ok.disabled = false;
    };
  };

  showCards();
}

// ---- 캐릭터 이름 바꾸기 ----
// 게임 안 이름 입력은 정해진 글자표에서만 고를 수 있어서, 웹판은 여기서 세이브의 이름을 바꾼다 (게임을 켜기 전에만).

async function openRename(s) {
  const dlg = $("#name-dlg"), input = $("#name-input"), count = $("#name-count"), msg = $("#name-msg"), ok = $("#name-ok");
  const l = await resolveLook(s.sum.leader);
  const current = s.sum.leader_name || l.name;
  $("#name-slot").textContent = `슬롯 ${s.slot} · ${current} Lv${s.sum.level}${l.title ? ` · ${l.title}` : ""}`;
  drawFace($("#name-face"), l);
  drawSprite($("#name-sprite"), l);
  $("#name-pv-sub").textContent = `${l.title || ""} · Lv ${s.sum.level}`;
  let profile = null;
  try {
    if (sync.online && !sync.anonymous) profile = await sync.myProfile();
  } catch {}
  $("#name-rank").hidden = !profile;
  if (profile) {
    const id = document.createElement("small");
    id.textContent = ` #${profile.public_id}`;
    $("#name-rank-nick").replaceChildren(profile.nickname, id);
  }
  const problem = () => {
    const n = nameNormal(input.value);
    if (!n) return "이름을 넣어 주세요.";
    if ([...n].length > NAME_MAX) return `${NAME_MAX}자까지 쓸 수 있습니다.`;
    const bad = [...new Set([...n].filter((c) => !NAME_CHARS.test(c)))];
    if (bad.length) return `게임에서 쓸 수 없는 글자: ${bad.join(" ")}`;
    if (n === current) return "지금 이름과 같습니다.";
    return null;
  };
  const update = () => {
    const n = nameNormal(input.value);
    count.textContent = `${[...n].length}/${NAME_MAX}`;
    $("#name-pv").textContent = n || current;
    $("#name-rank-who").textContent = `${n || current}${l.title ? ` · ${l.title}` : ""}`;
    const p = problem();
    const shown = p && n && n !== current ? p : "";
    msg.textContent = shown || "한글·영문·숫자 6자까지. 띄어쓰기와 기호 · ☆ ~ 는 됩니다.";
    msg.className = shown ? "err" : "";
    input.setAttribute("aria-invalid", String(!!shown));
    ok.disabled = !!p;
  };
  input.value = current;
  input.oninput = update;
  update();
  $("#name-form").onsubmit = async (ev) => {
    ev.preventDefault();
    if (problem()) return;
    const n = nameNormal(input.value);
    ok.disabled = true;
    try {
      if (sync.online && await sync.nameBanned(n)) {
        msg.textContent = "쓸 수 없는 이름입니다.";
        msg.className = "err";
        input.setAttribute("aria-invalid", "true");
        return;
      }
      await sync.replaceSave(s.slot, renameLeader(s.bytes, n));
      dlg.close();
      toast(`슬롯 ${s.slot} 이름을 바꿨습니다`);
      await renderHome();
    } catch (e) {
      console.warn("[launcher] rename", e);
      msg.textContent = "바꾸지 못했습니다.";
      msg.className = "err";
    } finally {
      ok.disabled = !!problem();
    }
  };
  dlg.showModal();
  input.select();
}

for (const d of document.querySelectorAll("dialog.sheet")) {
  d.querySelector("[data-close]").onclick = () => d.close();
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });  // 바깥(배경)을 누르면 닫는다
}

// ---- 랭킹 ----

// 모험 단계 이름. 순서는 lsd.js 의 STAGES (스위치 번호) 와 같다.
const STAGE_NAMES = [
  "", "제2회 토너먼트 우승", "카오스 처치", "크리엔드Ⅳ세 처단", "마스터 승급", "트롤킹 프리조락 처치", "골렘 수호자 처치",
  "우라노스 처치", "에피소드2 쉐도우 처치", "에피소드2 수호 골렘 처치", "에피소드2 카르도어 처치",
  "에피소드3 대천사 처치", "에피소드3 문지기 처치", "에피소드3 카오스 처치", "에피소드3 엔딩",
];
const RANKS = {
  power: "모든 캐릭터 중 직업마다 가장 높은 캐릭터 하나씩, 전투력 점수가 높은 순입니다. 55레벨 기본 능력치의 평균이 1,000점입니다. 공격력과 정신력 중 높은 쪽 40%, HP 20%, 방어력 15%, 민첩성 15%, MP 5%, 공격력과 정신력 중 낮은 쪽 5%로 매깁니다. 장비와 각인은 들어가고, 시간이 지나면 풀리는 버프와 변신은 뺍니다.",
  growth: "모든 캐릭터 중 직업마다 가장 높은 캐릭터 하나씩, 승급, 돌파, 레벨이 높은 순입니다. 같으면 더 짧은 플레이 시간에 달성한 순입니다. 달성 시간은 달성한 뒤 처음 저장한 세이브의 플레이 시간입니다.",
  adventure: "모든 캐릭터 중 직업마다 가장 앞선 캐릭터 하나씩, 메인 시나리오를 많이 진행한 순입니다. 같으면 그 단계를 더 짧은 플레이 시간에 달성한 순입니다. 달성 시간은 달성한 뒤 처음 저장한 세이브의 플레이 시간입니다.",
  invited: "내 캐릭터를 파티에 데려간 사람이 많은 순입니다. 같으면 그 파티에서 함께 싸운 횟수가 많은 순입니다. 같은 사람이 여러 번 데려가도 한 명으로 셉니다.",
  wave: "무한대전에서 막아 낸 웨이브가 많은 순입니다. 같으면 걸린 시간이 짧은 순입니다.",
  ...Object.fromEntries(KRAKENS.map((k) => [k, `크라켄 ${DIFF_NAME[k]} 난이도를 가장 빨리 잡은 순입니다. 같으면 먼저 기록을 세운 순입니다.`])),
  ...Object.fromEntries(DUDAELS.map((k) => [k, `두다엘 ${DIFF_NAME[k]} 난이도를 가장 빨리 깬 순입니다. 같으면 먼저 기록을 세운 순입니다.`])),
  ...Object.fromEntries(TALOSES.map((k) => [k, `탈로스의 배양실 ${DIFF_NAME[k]} 난이도를 가장 빨리 깬 순입니다. 같으면 먼저 기록을 세운 순입니다.`])),
  ...Object.fromEntries(URDS.map((k) => [k, `우르드의 샘 ${DIFF_NAME[k]} 난이도를 가장 빨리 깬 순입니다. 같으면 먼저 기록을 세운 순입니다.`])),
  ...Object.fromEntries(MADNESSES.slice(1).map((k) => [k, `꿈의 심연 ${DIFF_NAME[k]} 난이도를 가장 빨리 깬 순입니다. 같으면 먼저 기록을 세운 순입니다.`])),
  madness: "꿈의 심연 노멀 난이도를 가장 빨리 깬 순입니다. 같으면 먼저 기록을 세운 순입니다. 칭호: 꿈에서 깬 자(첫 처치) · 꿈으로 돌아가는 자(10번) · 각인을 새긴 자(각인 16개) · 심연에 잠긴 자(모두 3단계) · 맨정신으로 깬 자(유혹 없이 처치)",
};
const RANK_LIMIT = 100;
let rankKind = "growth", rankJob = null, rankSeq = 0;

// 랭킹 주소: #ranking = 첫 화면(보드), #ranking-<종류> = 상세
const rankHash = (kind) => (kind ? `#ranking-${kind}` : "#ranking");
for (const b of document.querySelectorAll(".rank-diff [data-diff]")) {
  b.onclick = () => { location.hash = rankHash(b.dataset.diff); };
}
$("#rank-back").onclick = () => { location.hash = "#ranking"; };
$("#rank-jobs").replaceChildren(...[[null, "전체"], ...Object.entries(JOBS)].map(([key, label]) => {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  b.dataset.job = key ?? "";
  b.onclick = () => { rankJob = key; showRanking(); };
  return b;
}));

function rankValue(kind, r, l) {
  if (kind === "power") return `${r.value.toLocaleString()}점`;
  if (kind === "invited") return `${r.value}명`;
  if (kind === "growth") return growthText(l);
  if (kind === "adventure") return STAGE_NAMES[r.value] ?? `단계 ${r.value}`;
  if (RAIDS.includes(kind)) return r.frames == null ? "—" : raidTime(r.frames);   // 레이드는 빠른 순이라 기록 시간이 큰 값
  return `웨이브 ${r.value}`;
}

// 레이드 기록 시간 "4분 07초" (frames = 초 × 60)
function raidTime(frames) {
  const s = Math.round(frames / 60);
  return `${Math.floor(s / 60)}분 ${String(s % 60).padStart(2, "0")}초`;
}

// 성장·모험은 그 기록에 닿았을 때의 플레이 시간(시:분), 무한대전은 그 기록에 걸린 시간(분:초). 레이드는 시간이 큰 값이고 이 자리는 처치 수·칭호
function minSec(frames) {
  const s = Math.round(frames / 60);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
function rankTime(kind, r, l) {
  if (kind === "power") return growthText(l);
  if (kind === "invited") return `함께 싸움 ${Number(r.frames ?? 0).toLocaleString()}번`;   // 서버가 frames 칸에 횟수를 준다
  if (kind === "madness") return l.honor ?? `처치 ${r.value}번`;   // 꿈의 심연 칭호 (서버 madness_honor)
  if (RAIDS.includes(kind)) return `처치 ${r.value}번`;
  if (r.frames == null) return "";
  if (kind !== "wave" && !RAIDS.includes(kind)) return `달성 ${playTime(r.frames)}`;   // 전체 플레이 시간이 아니라 그 기록에 닿았을 때의 시간
  return minSec(r.frames);
}

function nickLine(el, r) {
  const small = document.createElement("small");
  small.textContent = ` #${r.public_id}${r.me ? " · 나" : ""}`;
  el.replaceChildren(r.nickname, small);
}

function rankRow(tpl, r, l) {
  const li = $(tpl).content.firstElementChild.cloneNode(true);
  li.classList.toggle("me", r.me);
  li.querySelector(".no").textContent = r.rank;
  nickLine(li.querySelector(".nick-line"), r);
  li.querySelector(".who-line").textContent = lookLine(l);
  li.querySelector(".val").textContent = rankValue(rankKind, r, l);
  li.querySelector(".time").textContent = rankTime(rankKind, r, l);
  if (rankKind === "madness" && l.honor_pure) {
    const pure = document.createElement("small");
    pure.className = "honor-pure";
    pure.textContent = "맨정신으로 깬 자";
    li.querySelector(".time").append(pure);
  }
  const face = li.querySelector(".face");
  if (face) drawFace(face, l);
  drawSprite(li.querySelector(".sprite"), l);
  // 누르면 그 사람의 대표 카드 (유저 동료 초대). 내 줄도 누를 수 있다 — 내 다른 플레이의 대표를 초대 (같은 플레이만 막힘)
  if (inviteOn() && canRead() && r.public_id) {
    li.dataset.invite = "";
    li.tabIndex = 0;
    li.setAttribute("role", "button");
    li.setAttribute("aria-label", `${r.nickname} 대표 캐릭터`);
    li.onclick = () => openInvite(r.public_id, r.nickname);
    li.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); li.onclick(); } };
  }
  return li;
}

const RAID_NAME = { talos: "탈로스의 배양실", urd: "우르드의 샘", madness: "꿈의 심연", kraken: "크라켄", dudael: "두다엘" };
const PLAIN_RANKS = [["power", "전투력", "능력치로 매긴 점수"], ["growth", "성장", "승급 · 돌파 · 레벨"], ["adventure", "모험", "메인 시나리오 진행"], ["wave", "무한대전", "막아 낸 웨이브"], ["invited", "파티 초대", "데려간 사람 수"]];
// 레이드 판 순서와 색, 배경 그림(assets/img/raid/<id>.webp)에서 보일 높이(넓은 화면·휴대폰, %)
const RAID_PIC_Y = { talos: [3, 5], urd: [84, 98], madness: [6, 5], kraken: [56, 67], dudael: [8, 9] };
const RAID_BOARD = [["talos", "214,132,84", TALOSES], ["urd", "108,196,160", URDS], ["madness", "160,112,220", MADNESSES], ["kraken", "86,150,220", KRAKENS], ["dudael", "232,206,140", DUDAELS]];
const BOARD_KINDS = [...PLAIN_RANKS.map((p) => p[0]), ...RAID_BOARD.flatMap((r) => r[2])];
const rankTitle = (kind) => PLAIN_RANKS.find((p) => p[0] === kind)?.[1] ?? RAID_NAME[raidOf(kind)];

// 1위 직업의 일러스트에서 얼굴이 있는 자리(그림 너비·높이의 %). 액터 번호로 고르고, 모르는 액터는 그림 없이 둔다
const ILLUST_FACE = {
  anti_f: [62, 15], anti_m: [58, 16], cleric_f: [57, 18], cleric_m: [43, 15], elf_f: [43, 18], elf_m: [45, 10],
  fighter_f: [73, 15], fighter_m: [49, 12], lord_f: [45, 10], lord_m: [50, 10], monster: [50, 15], necro_f: [62, 14],
  necro_m: [52, 15], ninja_f: [29, 10], ninja_m: [39, 36], priest_f: [43, 16], priest_m: [50, 15], tamer_f: [57, 15],
  tamer_m: [67, 23], thief_f: [74, 17], thief_m: [53, 10], warrior_f: [54, 15], warrior_m: [50, 14], wizard_f: [46, 17],
  wizard_m: [36, 18],
};
const ILLUST_F = new Set([2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 30, 31, 32, 33, 34, 36, 37, 75]);
const illustOf = (l) => (l.job === "monster" ? "monster" : `${l.job}_${ILLUST_F.has(Number(l.actor)) ? "f" : "m"}`);
const CROWN = '<svg viewBox="0 0 26 17" aria-hidden="true"><path d="M2 15 1 4l6.5 4.5L13 1l5.5 7.5L25 4l-1 11z" fill="#F0C764" stroke="#5a3d0c" stroke-width="1.2" stroke-linejoin="round"/><circle cx="13" cy="11" r="1.7" fill="#B5342F"/></svg>';

// 첫 화면 칸 하나: 1·2·3위. 내 순위는 showBoard 가 그 아래 작게 적는다
function boardCell(kind, res) {
  const box = document.createDocumentFragment();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const none = (text) => { box.append(el("span", "none", text)); return box; };
  if (res === undefined) return none("…");
  if (!res) return none("불러오지 못함");
  const { rows, looks } = res;
  if (!rows.length) return none("기록 없음");
  const value = (i) => rankValue(kind, rows[i], looks[i]).replace(/^마스터 /, "");
  if (RAIDS.includes(kind)) {
    // 레이드: 1위만 캐릭터와 큰 기록, 2·3위는 글줄. 동점이면 1위가 여럿이라 첫 줄만 크게 보인다
    box.append(...rows.map((r, i) => {
      const plate = el("span", `plate p${i ? Math.max(2, r.rank) : 1}`), who = el("span", "who");
      who.append(el("b", null, r.nickname), el("span", "big", minSec(r.frames)));
      if (i) plate.append(el("i", "no", r.rank), who);
      else {
        const art = el("img", "sp px");
        art.alt = "";
        drawSprite(art, looks[0]);
        plate.append(art, who);
      }
      return plate;
    }));
    return box;
  }
  const crest = el("span", "crest"), who = el("span", "who"), art = el("img", "face"), id = illustOf(looks[0]);
  art.alt = "";
  drawFace(art, looks[0]);
  who.append(el("b", null, rows[0].nickname), el("span", "big", value(0)));
  crest.innerHTML = CROWN;
  crest.prepend(art);
  if (id in ILLUST_FACE) {
    const back = el("span", "hero"), pic = el("img");
    pic.alt = "";
    pic.src = `../assets/img/illust/${id}.webp`;
    back.style.setProperty("--hx", ILLUST_FACE[id][0]);
    back.style.setProperty("--hy", ILLUST_FACE[id][1]);
    back.append(pic);
    box.append(back);
  }
  const rest = el("span", "rest");
  rest.append(...rows.slice(1).map((r, i) => {
    const s = el("span", `p${r.rank}`);
    s.append(el("i", "medal", r.rank), el("b", null, r.nickname), el("small", null, value(i + 1)));
    return s;
  }));
  box.append(crest, who, rest);
  return box;
}

// 첫 화면: 종류마다 위 세 명과 내 줄만 병렬로 받는다. 하나가 실패해도 그 칸만 "불러오지 못함"
async function showBoard() {
  const seq = ++rankSeq;
  const cells = {};
  const cardBtn = (kind, cls, label) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `tap ${cls}`;
    b.dataset.kind = kind;
    b.setAttribute("aria-label", label);
    b.onclick = () => { location.hash = rankHash(kind); };
    cells[kind] = b;
    return b;
  };
  $("#rank-plain").replaceChildren(...PLAIN_RANKS.map(([kind, title, hint]) => {
    const b = cardBtn(kind, "line", `${title} 랭킹`), t = document.createElement("span"), small = document.createElement("small");
    t.className = "ttl";
    small.textContent = hint;
    t.append(title, small);
    b.append(t);
    return b;
  }));
  $("#rank-raidboard").replaceChildren(...RAID_BOARD.map(([id, a, kinds]) => {
    const box = document.createElement("div"), h = document.createElement("h3");
    box.className = "raid";
    box.style.setProperty("--a", a);
    box.style.setProperty("--py", `${RAID_PIC_Y[id][0]}%`);
    box.style.setProperty("--pm", `${RAID_PIC_Y[id][1]}%`);
    box.style.setProperty("--pic", `url(../assets/img/raid/${id}.webp)`);
    h.textContent = RAID_NAME[id];
    box.append(h, ...kinds.map((kind, i) => cardBtn(kind, `cell d${i}`, `${RAID_NAME[id]} ${DIFF_NAME[kind]} 랭킹`)));
    return box;
  }));
  const fill = (kind, res) => {
    if (seq !== rankSeq) return;
    const b = cells[kind];
    for (const n of [...b.children]) if (!n.matches(".ttl")) n.remove();
    b.append(boardCell(kind, res));
    b.querySelector(".mine")?.remove();
    if (!res?.me) return;
    // 내 순위: 위쪽 랭킹은 제목 아래, 레이드는 3위 아래에 작게
    const mine = document.createElement("span");
    mine.className = "mine";
    mine.textContent = `내 순위 ${res.me.rank}위${RAIDS.includes(kind) ? ` · ${minSec(res.me.frames)}` : ""}`;
    (b.querySelector(".ttl") ?? b).append(mine);
  };
  for (const kind of BOARD_KINDS) fill(kind, undefined);
  $("#rank-offline").hidden = canRead();
  if (!canRead()) return;
  await Promise.all(BOARD_KINDS.map(async (kind) => {
    let res = null;
    try {
      // 직업마다 한 명씩 올 수 있고 내 줄이 덧붙어 오므로 순위순으로 앞 세 줄만 쓴다
      const all = (await sync.ranking(kind, null, 3)).sort((x, y) => x.rank - y.rank);
      const rows = all.slice(0, 3);
      res = { rows, me: all.find((r) => r.me), looks: await Promise.all(rows.map((r) => resolveLook(r.look ?? {}))) };
    } catch (e) {
      console.warn("[launcher] ranking board", kind, e);
    }
    fill(kind, res);
  }));
}

async function showRanking() {
  const seq = ++rankSeq;
  const diffGroup = raidOf(rankKind);
  const plainKind = rankKind === "power" || rankKind === "growth" || rankKind === "adventure";
  $("#rank-title").textContent = rankTitle(rankKind);
  $("#ranking").classList.toggle("raid", RAIDS.includes(rankKind) || rankKind === "invited");   // 시상대에도 아랫줄(처치·함께 싸움)을 보인다
  for (const g of document.querySelectorAll(".rank-diff")) {
    g.hidden = g.dataset.raid !== diffGroup;
    for (const b of g.children) b.setAttribute("aria-pressed", String(b.dataset.diff === rankKind));
  }
  $("#rank-jobs").hidden = !plainKind;
  for (const b of $("#rank-jobs").children) b.setAttribute("aria-pressed", String(b.dataset.job === (rankJob ?? "")));
  $("#rank-note").textContent = RANKS[rankKind];
  const podium = $("#rank-podium"), list = $("#rank-list"), empty = $("#rank-empty"), bar = $("#rank-me");
  podium.replaceChildren();
  list.replaceChildren();
  bar.replaceChildren();
  bar.hidden = true;
  empty.hidden = false;
  if (!canRead()) {
    empty.textContent = "인터넷에 연결하면 랭킹을 볼 수 있습니다.";
    return;
  }
  empty.textContent = "불러오는 중";
  let rows, looks;
  try {
    rows = await sync.ranking(rankKind, plainKind ? rankJob : null, RANK_LIMIT);
    looks = await Promise.all(rows.map((r) => resolveLook(r.look ?? {})));
  } catch (e) {
    console.warn("[launcher] ranking", e);
    if (seq === rankSeq) empty.textContent = "랭킹을 불러오지 못했습니다.";
    return;
  }
  if (seq !== rankSeq) return;
  if (!rows.length) {
    empty.textContent = rankKind === "invited" ? "아직 다른 사람 파티에 들어간 캐릭터가 없습니다."
      : rankKind === "wave" ? "아직 기록이 없습니다. 몬스터대기실의 무한 웨이브에서 기록을 세울 수 있습니다."
      : KRAKENS.includes(rankKind) ? `아직 기록이 없습니다. 외항선을 타고 크라켄 해역(${DIFF_NAME[rankKind]})에서 기록을 세울 수 있습니다.`
      : MADNESSES.includes(rankKind) ? `아직 기록이 없습니다. 마스터 승급 뒤 광기의 던전(${DIFF_NAME[rankKind]})에서 기록을 세울 수 있습니다.`
      : DUDAELS.includes(rankKind) ? `아직 기록이 없습니다. 테바가 쉼터에 내려앉는 날, 에녹에서 기록을 세울 수 있습니다(${DIFF_NAME[rankKind]}).`
      : TALOSES.includes(rankKind) ? `아직 기록이 없습니다. 이계의 틈에서 이어지는 탈로스의 배양실(${DIFF_NAME[rankKind]})에서 기록을 세울 수 있습니다.`
      : URDS.includes(rankKind) ? `아직 기록이 없습니다. 되크 마을의 뿌리 문 너머 우르드의 샘(${DIFF_NAME[rankKind]})에서 기록을 세울 수 있습니다.` : "아직 기록이 없습니다.";
    return;
  }
  empty.hidden = true;
  const mine = [];
  rows.forEach((r, i) => {
    const l = looks[i];
    // 위 세 명은 시상대 (1등이 가운데). 내 순위가 100위 밖이면 아래 고정 줄에만 보인다.
    if (i < 3 && r.rank <= 3) podium.append(rankRow("#podium-tpl", r, l));
    else if (r.rank <= RANK_LIMIT) list.append(rankRow("#rank-tpl", r, l));
    if (r.me) mine.push([r, l]);
  });
  // 아래 고정 줄은 한 줄만. 내 줄이 여럿이면 가장 높은 순위 한 줄과 나머지 순위만 작게 보인다 (고정 줄이 화면을 가리지 않게).
  if (mine.length) {
    bar.append(rankRow("#rank-tpl", ...mine[0]));
    if (mine.length > 1) {
      const more = document.createElement("li");
      more.className = "me-more";
      const rest = mine.slice(1).map(([r]) => `${r.rank}위`);
      more.textContent = `내 다른 캐릭터 ${rest.slice(0, 4).join(" · ")}${rest.length > 4 ? ` 외 ${rest.length - 4}` : ""}`;
      bar.append(more);
    }
    bar.hidden = false;
  }
}

// 주소가 #ranking 이면 랭킹 첫 화면, #ranking-<종류> 면 그 상세를 보인다.
function route() {
  if (started) return;
  const m = /^#ranking(?:-(\w+))?$/.exec(location.hash);
  const ranking = rankMode || !!m;
  $("#home").hidden = ranking;
  $("#ranking").hidden = !ranking;
  if (!ranking) return;
  const kind = m?.[1];
  const detail = BOARD_KINDS.includes(kind);
  $("#rank-board").hidden = detail;
  $("#rank-detail").hidden = !detail;
  $("#rank-me").hidden = true;
  scrollTo(0, 0);
  if (detail) {
    if (kind !== rankKind) rankJob = null;
    rankKind = kind;
    showRanking();
  } else {
    showBoard();
  }
}
addEventListener("hashchange", route);

async function newGame() {
  if (started) return;
  const clicked = performance.now();
  if (!offline) await sync.prepareNewGame();
  launch("&new-game", "새 게임", null, clicked);
}
$("#btn-new").onclick = newGame;
$("#btn-title").onclick = () => launch("", "타이틀 화면");

// ---- 플레이 ----

let started = false;
let lastSave = null;  // 이번 플레이에서 마지막으로 저장(또는 불러온) 세이브 {slot, time}. 모르면 null

// 엔진 설정은 이 폴더의 config.ini 에서만 읽게 한다. 빨리 감기 키의 배율을 F 2배·G 5배로 정해 두고 (운영 지시 #221), 소리 크기는 소리 창에서 정한 값을 넣는다.
const CONFIG_DIR = "/tmp/lostsaga-config";
// 테스트 링크에서는 빠른 배속 버튼을 10배로 쓴다 (서버에 기록하지 않으므로 상한과 무관).
const FAST = testId ? 10 : 5;
const PLAYER_CONFIG = `[Input]\nSpeedModifierA=2\nSpeedModifierB=${FAST}\n`;

// 세이브에 저장된 옛 병렬 공통 이벤트 목록 때문에 고친 이벤트가 옛 세이브에 안 먹는 문제 (docs/ops-bugs.md).
// 플레이어(엔진)가 세이브를 읽는 순간 메모리의 사본만 비운다. 수정 시각을 건드리지 않아 기기 저장소·클라우드에는 쓰이지 않는다.
// 엔진의 읽기는 O_LARGEFILE(0x8000)이 붙고, 런처 동기화(sync.watch 의 FS.readFile)와 저장소에서 채우는 쓰기는 붙지 않는다.
// 그래서 저장 직후 런처가 읽어 올리는 바이트는 엔진이 쓴 그대로다.
const O_LARGEFILE = 0x8000;
function cleanParallelOnLoad(FS) {
  const open = FS.open;
  FS.open = function (path, flags, ...rest) {
    const stream = open.call(this, path, flags, ...rest);
    try {
      if (typeof path === "string" && typeof flags === "number" && !(flags & 3) && (flags & O_LARGEFILE) && /(^|\/)Save\d+\.lsd$/i.test(path)) {
        const node = stream.node, cur = node.contents.subarray(0, node.usedBytes);
        let out = cur;
        try {
          out = clearParallelCE(out);
        } catch (e) {
          console.warn("[save] 병렬 이벤트 비우기 실패", e);
        }
        // 오늘 날짜 (한국 시간 YYMMDD)
        try {
          out = setVariable(out, VAR_TODAY, sync.today());
        } catch (e) {
          console.warn("[save] 날짜 넣기 실패", e);
        }
        // 대기 중인 유저 동료 초대 (같은 초대 번호가 이미 있으면 쓰지 않는다)
        try {
          const slot = Number(path.match(/Save(\d+)\.lsd$/i)[1]);
          out = writeInvites(out, invitesBySlot.get(slot) ?? []);  // 대기 초대가 없어도 서버 유저 한 칸만 남긴다 (#427)
        } catch (e) {
          console.warn("[save] 초대 넣기 실패", e);
        }
        // 바꾼 결과가 이상하면(읽히지 않거나 요약이 달라지면) 원본 그대로 쓴다.
        if (out !== cur && JSON.stringify(parseLsd(out)) === JSON.stringify(parseLsd(cur))) {
          node.contents = out;
          node.usedBytes = out.length;
        }
      }
    } catch (e) {
      console.warn("[save] 불러오기 사본 고치기 실패", e);
    }
    return stream;
  };
}

// 엔진의 세이브 받기도 PC판용과 같게 내보낸다.
function pcDownloadFromEngine(player) {
  const api = player.api_private, orig = api?.download_js;
  if (!orig) return;
  api.download_js = function (buffer, size, filename) {
    try {
      const heap = player.HEAPU8;
      const name = new TextDecoder().decode(heap.subarray(filename, heap.indexOf(0, filename)));
      if (/^Save\d+\.lsd$/i.test(name)) return download(0, heap.slice(buffer, buffer + size), name);
    } catch (e) {
      console.warn("[save] 받기", e);
    }
    return orig.call(this, buffer, size, filename);
  };
}

// 켜는 단계 이름 (켜기 실패 기록의 detail). 시간 기록의 머리글자는 w g c e.
const LAUNCH_SECS = { worker: "w", graphics: "g", clock: "c", engine: "e" };
const LAUNCH_TIMEOUT = 60000;

// ---- 게임 켜기 표시 (운영 지시 #694) ----
// 누른 뒤 엔진이 뜰 때까지 받기 창(#loading)을 "게임 켜는 중" 으로 띄운다. 안드로이드는 그림 올리기가 길다 (25–36초).
// 막대: 그림 0–80% (올린 그림 수), 테스트 파일 80%, 서버 시계 84%, 엔진 90%, 다 켜지면 닫는다.
let gfxDone = 0, gfxTotal = 0, gfxReady = false;
let boot = null;  // 켜는 중이면 { pct, step }
let bootFrame = 0;
function drawBoot() {
  bootFrame = 0;
  if (!boot) return;
  let { pct, step } = boot;
  if (step === "graphics") {
    pct = gfxReady || !gfxTotal ? (gfxReady ? 80 : 0) : (gfxDone / gfxTotal) * 80;
    step = gfxTotal ? `그림 불러오는 중 · ${gfxDone.toLocaleString("ko-KR")} / ${gfxTotal.toLocaleString("ko-KR")}` : "그림 불러오는 중";
  }
  const bar = $("#load-bar");
  bar.style.width = `${pct}%`;
  bar.parentElement.setAttribute("aria-valuenow", Math.round(pct));
  $("#load-pct").textContent = `${Math.floor(pct)}%`;
  $("#load-size").textContent = step;
}
function showBoot(pct, step) {
  if (!boot) {
    $("#load-title").textContent = "게임 켜는 중";
    $("#load-note").textContent = "";
    $("#load-note").hidden = true;
    $("#load-retry").hidden = true;
    $("#loading").hidden = false;
  }
  boot = { pct, step };
  if (!bootFrame) bootFrame = requestAnimationFrame(drawBoot);
}
// 엔진이 켜진 뒤에도 데이터베이스·첫 맵을 읽는 동안(로고 장면) 화면이 검다. 휴대폰은 이 단계가 수십 초 걸리기도 한다.
// 첫 장면(타이틀·맵)이 뜰 때까지 표시를 두고, 막대는 95%에서 99%로 천천히 다가간다.
// 읽기 api 가 없는 엔진이거나 60초가 지나면 그냥 닫는다.
function hideBootWhenShown(player) {
  const t0 = performance.now();
  const tick = () => {
    if (!boot) return;
    let scene = "";
    try {
      scene = player.api?.getStatus ? JSON.parse(player.api.getStatus()).scene : "Map";
    } catch {
      scene = "Map";
    }
    const t = performance.now() - t0;
    if ((scene && scene !== "Null" && scene !== "Logo") || t > LAUNCH_TIMEOUT) return hideBoot();
    showBoot(95 + 4 * (1 - Math.exp(-t / 10000)), scene === "Logo" ? "게임 데이터 읽는 중" : "게임 여는 중");
    setTimeout(tick, 150);
  };
  tick();
}
function hideBoot() {
  if (!boot) return;
  boot = null;
  graphics.pause(false);  // 나머지 그림 올리기를 이어 간다
  $("#loading").hidden = true;
  $("#load-note").hidden = false;
}

async function launch(args, title, save = null, clicked = performance.now()) {
  if (started) return;
  started = true;
  const kind = args.includes("load-game-id") ? "continue" : args.includes("new-game") ? "new" : "title";
  sync.logEvent("click", { detail: kind });
  let stage = "prepare", played = false, player;
  const times = [];
  let mark = performance.now();
  const step = (next) => {  // 지금 단계가 끝났다. 걸린 시간을 적고 다음 단계로
    const now = performance.now();
    if (LAUNCH_SECS[stage]) times.push(LAUNCH_SECS[stage] + Math.round(now - mark));
    mark = now;
    stage = next;
  };
  const slow = setTimeout(() => {
    if (played) return;
    sync.logEvent("play_fail", { detail: `timeout:${stage}` });
  }, LAUNCH_TIMEOUT);
  try {
    if (save) lastSave = { slot: save.slot, time: new Date(save.time).getTime() };
    $("#play-title").textContent = title;
    $("#home").hidden = true;
    $("#play").hidden = false;
    scrollTo(0, 0);  // 홈에서 내려 둔 스크롤이 남으면 모바일에서 터치 위치가 어긋난다
    pad.apply();
    // 플레이어는 주소의 쿼리를 명령줄 인자로 읽는다. 엔진은 exe 크기로 판별하지 못해 직접 정한다.
    stage = "worker";
    showBoot(0, "준비 중");
    await worker;  // 처음 연 페이지는 Service Worker 가 붙어야 받아 둔 파일을 플레이어에 준다
    step("graphics");
    showBoot(0, "graphics");
    graphics.pause(true);  // 켜는 동안엔 나머지 그림 올리기를 멈춘다 (hideBoot 에서 다시)
    await graphics.first.catch(() => {});
    installPreload(graphics);
    if (testId) {
      stage = "testfiles";
      showBoot(80, "테스트 파일 넣는 중");
      installTestRoute(await testFiles);
    }
    step("clock");
    if (!offline) showBoot(84, "서버와 맞추는 중");
    if (!offline) await sync.syncClock();
    if (!offline && INVITE_OPEN) await loadInvites();
    if (testId) await loadTestInvites();
    step("engine");
    showBoot(90, "게임 여는 중");
    // encoding: RPG_RT.ini 에 없으면 엔진이 인코딩을 추측하려고 DB(31MB)를 한 번 더 읽는다(휴대폰에서 수십 초, 운영 지시 #694).
    // 값은 추측 결과와 같은 이름(Detected encoding: windows-949-2000).
    history.replaceState(null, "", `?game=${GAME}&engine=rpg2kv150&encoding=windows-949-2000&config-path=${CONFIG_DIR}${args}${dev}`);
    await reloadEngineScript();
    player = await createEasyRpgPlayer({
      game: GAME,
      // 엔진의 main 이 돌기 직전에 불린다 (this = 플레이어 모듈).
      onRuntimeInitialized() {
        this.FS.mkdirTree(CONFIG_DIR);
        this.FS.writeFile(`${CONFIG_DIR}/config.ini`, PLAYER_CONFIG + sound.config());
        cleanParallelOnLoad(this.FS);
      },
    });
    step("initApi");
    history.replaceState(null, "", location.pathname + search);
    player.initApi();
    hideBootWhenShown(player);
    pcDownloadFromEngine(player);
    window.easyrpgPlayer = player;
    Minimap.setPlayer(player);  // 지도 오버레이가 힙에서 주인공 위치를 읽는다
    Status.setPlayer(player);  // 상태창이 엔진의 읽기 전용 api 로 파티·적을 읽는다
    if (save?.sum) Minimap.expect(save.sum.map_id, save.sum.position_x, save.sum.position_y);
    else if (args.includes("new-game")) Minimap.expectStart();  // 새 게임 시작 위치는 minimap.json 에 있다
    played = true;
    sync.logEvent("play", { detail: kind, ms: performance.now() - clicked, info: times.join(" ") });
  } catch (e) {
    clearTimeout(slow);
    hideBoot();
    console.error("[launcher] 켜기 실패", stage, e);
    const info = errorText({ error: e });
    sync.logEvent("play_fail", { detail: stage, info: [info.msg, info.at].filter(Boolean).join(" · ").slice(0, 200) });
    showCrashDialog(info, "게임을 켜지 못했습니다");
    return;
  }
  clearTimeout(slow);
  if (!offline) sync.watch(player.FS);
  holdFast();
  canvas.focus();
}

// 플레이어는 한 페이지에서 한 번만 켤 수 있어서, 홈으로 갈 때는 페이지를 새로 연다. 테스트면 테스트 페이지로.
const homeUrl = testPage || location.pathname + search;
for (const b of document.querySelectorAll('[data-act="home"]')) {
  b.onclick = () => location.assign(homeUrl);
}

// 방향키를 꾹 누르면 휴대폰이 길게 누르기 메뉴를 띄우므로 플레이 화면에서는 막는다.
$("#play").addEventListener("contextmenu", (e) => e.preventDefault());

const canvas = $("#canvas");
canvas.addEventListener("click", () => canvas.focus());

// 키보드에서 엔진으로 가지 않게 막는 키: 빨리 감기(F·G)는 배속 버튼으로만, 엔진 설정 메뉴(F1)는 쓰지 않는다.
// 키 설정(keys.js)에서 정한 키는 엔진 대신 런처가 받아 그 동작의 기본 키로 바꿔 보낸다. 2배속·5배속 키는 그 버튼과 같다 (운영 지시 #100·#252).
// F12(타이틀로)는 확인창을 띄운다. 확인창·버튼 배치 편집 중에는 키 입력이 게임으로 가지 않는다.
// 런처가 보내는 키(화면 버튼, 배속)는 isTrusted 가 false 라 막지 않는다.
const BLOCKED = new Set(["KeyF", "KeyG", "F1", "F12"]);
const optionsDlg = $("#options-dlg");
const modal = () => optionsDlg.open || titleDlg.open || crashDlg.open || pad.editing || sound.isOpen() || keys.isOpen();
const heldMapped = new Map();  // 정한 키 code → 보낸 기본 키 code (누르고 있는 것)
function releaseMapped() {
  for (const send of heldMapped.values()) key("keyup", send);
  heldMapped.clear();
}
for (const type of ["keydown", "keyup"]) {
  window.addEventListener(type, (e) => {
    if (!e.isTrusted || keys.capturing()) return;  // 키 설정 창이 키를 기다리는 중이면 그 창이 받는다
    const act = keys.actionOf(e.code);
    if (act && (type === "keyup" || !modal())) {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (type === "keyup") {
        const send = heldMapped.get(e.code);
        heldMapped.delete(e.code);
        if (send) key("keyup", send);
      } else if (!e.repeat && started) {
        if (act.speed) toggleSpeed(act.speed);
        else if (act.status) Status.toggle();
        else if (act.map) Minimap.toggle();
        else if (act.save) quickSave();
        else { heldMapped.set(e.code, act.send); key("keydown", act.send); }
      }
      return;
    }
    if (BLOCKED.has(e.code)) {
      e.stopImmediatePropagation();
      if (!modal()) e.preventDefault();
      if (type === "keydown" && e.code === "F12" && !e.repeat && started && !modal()) openTitle();
    } else if (type === "keydown" && modal()) {
      e.stopImmediatePropagation();  // 확인창 버튼(Enter·Esc·Tab)은 기본 동작으로 그대로 움직인다
    }
  }, true);
}

const full = $("#btn-full");
if (!document.fullscreenEnabled) full.hidden = true;
full.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : $("#play").requestFullscreen());

// ---- 배속 ----
// 2배속·5배속 버튼(키)이 따로 있다 (운영 지시 #252). 누르면 그 배속을 켜고, 켜진 것을 다시 누르면 1배로 돌아온다.
// 2배로 걷다가 5배를 누르면 바로 5배. 엔진의 빨리 감기 키(2배 F, 5배 G)를 누른 채로 둔다.
// 배율은 위 PLAYER_CONFIG 에서 정했다. 서버는 5배에 10% 여유로 플레이 시간을 본다. 새로 열면 1배다.

const SPEED_KEY = { 2: "KeyF", 5: "KeyG" };
let speed = 1;
function holdFast() {
  if (SPEED_KEY[speed] && window.easyrpgPlayer) key("keydown", SPEED_KEY[speed]);
}
function setSpeed(next) {
  if (SPEED_KEY[speed] && next !== speed) key("keyup", SPEED_KEY[speed]);
  speed = next;
  holdFast();
  for (const b of document.querySelectorAll('[data-act="speed"]')) {
    b.setAttribute("aria-pressed", String(Number(b.dataset.speed) === speed));
  }
}
function toggleSpeed(n) {
  setSpeed(speed === n ? 1 : n);
}
for (const b of document.querySelectorAll('[data-act="speed"]')) {
  b.onclick = () => {
    toggleSpeed(Number(b.dataset.speed));
    canvas.focus();  // 버튼에 남은 포커스로 Space·Enter 가 버튼을 또 누르지 않게
  };
}
// 창을 떠나면 엔진이 눌린 키를 놓으므로 정한 키도 놓은 것으로 하고, 배속은 돌아오면 다시 누른다.
addEventListener("blur", () => heldMapped.clear());
addEventListener("focus", holdFast);
document.addEventListener("visibilitychange", () => { if (!document.hidden) holdFast(); });

// ---- 엔진이 멈췄을 때 ----
// 엔진이 프레임 도중 오류를 던지면 메인 루프가 그 자리에서 멈춘다. 플레이어 index.js 는 페이지의 아무 오류에나
// 영어 문구 "Exception thrown, see JavaScript console…" 만 띄워서, 플레이어는 멈춘 화면만 보게 된다.
// 엔진은 프레임마다 requestAnimationFrame 을 부르므로, 오류 뒤에 그 호출이 끊겼으면 멈춘 것으로 보고 안내창을 띄운다.
// 오류 문장은 창 아래에 작게 적어 둔다 (제보 캡처로 원인을 보려고). 이 기기에도 최근 5건을 남긴다.
const CRASH_LOG = "lostsaga-crash";
const crashDlg = $("#crash-dlg");
let lastFrame = 0, crashInfo = null, crashTimer = 0, crashLogged = false;
const raf = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (cb) => { lastFrame = performance.now(); return raf(cb); };

function errorText(e) {
  const err = e.error ?? e.reason;
  const msg = String(err?.message ?? err ?? e.message ?? "알 수 없는 오류");
  // 첫 호출 위치 한 줄. 주소는 파일 이름만 남긴다 (index.wasm:0x1234 처럼)
  const at = (String(err?.stack ?? "").split("\n").find((l) => /\bat\b/.test(l))?.trim() ?? "").replace(/[^\s(]*\/([^/\s)]+)/g, "$1");
  return { msg: msg.slice(0, 200), at: at.slice(0, 100) };
}

function logCrash(info) {
  try {
    const log = JSON.parse(localStorage.getItem(CRASH_LOG) ?? "[]");
    log.push({ ...info, time: new Date().toISOString(), title: $("#play-title").textContent, version: $("#version")?.textContent ?? "" });
    localStorage.setItem(CRASH_LOG, JSON.stringify(log.slice(-5)));
  } catch {}
}

function checkCrash() {
  if (!started || crashDlg.open || !crashInfo) return;
  if (document.hidden) return;  // 숨은 탭은 원래 프레임을 멈춘다. 돌아오면 visibilitychange 에서 다시 본다
  if (performance.now() - lastFrame < 1500) {  // 아직 돈다 = 엔진과 상관없는 오류. 플레이어가 띄운 영어 문구만 지운다
    console.warn("[launcher] 엔진 밖 오류", crashInfo);
    $("#status").textContent = "";
    crashInfo = null;
    return;
  }
  logCrash(crashInfo);
  if (!crashLogged) {  // 한 페이지에서 한 번만
    crashLogged = true;
    sync.logEvent("crash", { info: [crashInfo.msg, crashInfo.at].filter(Boolean).join(" · ").slice(0, 200) });
  }
  showCrashDialog(crashInfo, "게임이 멈췄습니다");
}

function showCrashDialog(info, heading) {
  if (crashDlg.open) return;
  if (boot) hideBoot();
  if (titleDlg.open) titleDlg.close();
  releasePad();
  $("#status").hidden = true;
  $("#crash-dlg-h").textContent = heading;
  const last = $("#crash-last");
  last.hidden = !lastSave;
  if (lastSave) last.lastElementChild.textContent = `마지막 저장 · 슬롯 ${lastSave.slot} · ${ago(lastSave.time)}`;
  $("#crash-code").textContent = [info.msg, info.at].filter(Boolean).join(" · ");
  crashDlg.showModal();
  $("#crash-ok").focus();
}

// 플레이어의 오류 처리보다 먼저 받도록 capture 로 건다.
window.addEventListener("error", (e) => {
  if (!started || !(e.error ?? e.message)) return;
  crashInfo ??= errorText(e);
  clearTimeout(crashTimer);
  crashTimer = setTimeout(checkCrash, 2000);
}, true);
document.addEventListener("visibilitychange", () => { if (!document.hidden && crashInfo) setTimeout(checkCrash, 2000); });
crashDlg.addEventListener("cancel", (e) => e.preventDefault());  // 멈춘 게임으로 돌아갈 수 없으니 닫지 않는다
$("#crash-ok").onclick = () => location.assign(homeUrl);

// ---- 타이틀로 (F12) ----

const titleDlg = $("#title-dlg");
let toTitleTimer = 0;

function ago(t) {
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return "방금";
  if (m < 60) return `${m}분 전`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}시간 전`;
  return when(t);
}

function openTitle() {
  if (modal()) return;
  releasePad();
  const last = $("#title-last");
  last.hidden = !lastSave;
  if (lastSave) last.lastElementChild.textContent = `마지막 저장 · 슬롯 ${lastSave.slot} · ${ago(lastSave.time)}`;
  titleDlg.showModal();
  $("#title-cancel").focus();
}
for (const b of document.querySelectorAll('[data-act="title"]')) b.onclick = openTitle;

// ---- 지도 ----
// 게임 화면 위에 현재 맵 미니맵과 주인공 위치 점을 띄운다 (minimap.js). 게임은 그대로 돌고 키보드는 가로채지 않는다.
Minimap.mount($("#play").querySelector(".stage"), $("#play").querySelector(".screen"));
Minimap.onchange = (on) => {
  for (const b of document.querySelectorAll('[data-act="map"]')) b.setAttribute("aria-pressed", String(on));
};
for (const b of document.querySelectorAll('[data-act="map"]')) {
  b.onclick = () => { Minimap.toggle(); canvas.focus(); };  // 버튼에 남은 포커스로 스페이스가 게임에 가지 않게
}

// ---- 상태창 ----
// 상태 버튼과 옵션은 같은 상태창 표시 설정을 사용한다.
Status.mount($("#play").querySelector(".screen"));
for (const b of document.querySelectorAll('[data-act="status"]')) {
  b.onclick = () => { Status.toggle(); canvas.focus(); };
}

// 페이지가 열릴 때의 player/index.js 는 저장소에 있던 옛 판일 수 있다. 엔진이 바뀐 배포를 처음 여는 유저는 그 뒤에
// index.wasm 만 새것을 받아 짝이 어긋나고 게임이 켜지지 않는다. 파일을 다 받은 뒤, 켜기 직전에 한 번 더 읽어 짝을 맞춘다.
function reloadEngineScript() {
  return new Promise((done) => {
    const el = document.createElement("script");
    el.src = "player/index.js";
    el.onload = el.onerror = () => { el.remove(); done(); };
    document.head.append(el);
  });
}

// ---- 빠른저장 (운영 지시 #920) ----
// 메뉴를 열지 않고 지금 쓰는 슬롯(불러온 곳이나 마지막으로 저장한 곳)에 저장한다. 엔진의 api.quickSave() 가 게임의 저장 창과 같은
// 함수로 쓰므로 백업·기록도 똑같이 된다. 저장 금지 구역, 대화·이벤트·전투 중, 메뉴가 떠 있는 동안에는 엔진이 저장하지 않는다.
// 게임이 ESC 메뉴를 막아 둔 때(스위치 925·926 이 모두 꺼짐: 레이드, 가방·제작 화면 등)도 저장하지 않는다.
const MENU_SWITCHES = "s925,s926";
const QUICK_SAVE_GAP = 3000;  // 연달아 누르면 직전 백업까지 같은 내용이 되므로 간격을 둔다
let quickSavedAt = -Infinity, qsTimer = 0;
function qsNote(text) {  // #toast 는 #play 밖이라 전체 화면에서 안 보인다
  const el = $("#qs-note");
  el.textContent = text;
  el.classList.add("on");
  clearTimeout(qsTimer);
  qsTimer = setTimeout(() => el.classList.remove("on"), 2000);
}
function quickSave() {
  const api = window.easyrpgPlayer?.api;
  if (!api?.quickSave || modal()) return;
  if (performance.now() - quickSavedAt < QUICK_SAVE_GAP) return qsNote("방금 저장했습니다");
  const menuOn = String(api.readVars(MENU_SWITCHES)).split(",").some((v) => Number(v) > 0);
  const r = menuOn ? api.quickSave() : -1;
  if (r > 0) {
    quickSavedAt = performance.now();
    qsNote(`슬롯 ${r} 저장`);
  } else if (r === 0) qsNote("저장할 슬롯을 고르세요");  // 새 게임: 게임의 저장 창이 열린다
  else if (r === -3) qsNote("저장하지 못했습니다");
  else qsNote(r === -2 ? "여기서는 저장할 수 없습니다" : "지금은 저장할 수 없습니다");
}
for (const b of document.querySelectorAll('[data-act="save"]')) {
  b.onclick = () => { quickSave(); canvas.focus(); };
}

// ---- 몬스터 찾기 ----
// 사이트의 몬스터 찾기(spawns.html)를 패널로 띄운다. 게임은 그대로 돌고, 패널 안 키 입력은 게임으로 가지 않는다(iframe).
// 열 때 이 기기에서 가장 최근에 저장한 세이브의 맵으로 연다.
const spp = $("#spawns-panel"), sppFrame = $("#spp-frame");
function setSpawnsPressed(on) {
  for (const b of document.querySelectorAll('[data-act="spawns"]')) b.setAttribute("aria-pressed", String(on));
  $("#play").classList.toggle("spp-on", on);
}
function closeSpawns() { spp.hidden = true; setSpawnsPressed(false); canvas.focus(); }
async function openSpawns() {
  if (!spp.hidden) return closeSpawns();
  let q = "embed=1";
  try {
    let best = null;
    for (const [, v] of await readLocalSaves()) if (!best || v.time > best.time) best = v;
    if (best) q += "&map=" + parseLsd(best.bytes).map_id;
  } catch (e) {
    console.warn("[spawns] 세이브 맵 읽기 실패", e);
  }
  if (sppFrame.dataset.q !== q) { sppFrame.dataset.q = q; sppFrame.src = "../spawns.html?" + q; }
  spp.hidden = false;
  setSpawnsPressed(true);
}
for (const b of document.querySelectorAll('[data-act="spawns"]')) b.onclick = openSpawns;
spp.querySelector(".spp-close").onclick = closeSpawns;
window.addEventListener("message", (e) => { if (e.origin === location.origin && e.data === "spawns-close") closeSpawns(); });
$("#title-cancel").onclick = () => titleDlg.close();
titleDlg.addEventListener("click", (e) => { if (e.target === titleDlg) titleDlg.close(); });
titleDlg.addEventListener("close", () => canvas.focus());
$("#title-ok").onclick = () => {
  titleDlg.close();
  // 엔진은 F12 를 2초(게임 시간) 누르고 있으면 타이틀로 간다. 타이틀에서는 더 눌러도 아무 일이 없다.
  key("keydown", "F12");
  clearTimeout(toTitleTimer);
  toTitleTimer = setTimeout(() => key("keyup", "F12"), 2500);
  lastSave = null;
  $("#play-title").textContent = "타이틀 화면";
};

// ---- 화면 버튼 ----

// 공식 웹 플레이어와 같은 방식: code 만 담은 키 이벤트를 캔버스에 보낸다.
function key(type, code) {
  const e = new Event(type, { bubbles: true });
  e.code = code;
  canvas.dispatchEvent(e);
}

// 손가락이 버튼 밖으로 나가도 떼는 순간을 받도록 포인터를 붙잡는다. 못 붙잡아도 입력은 보낸다.
function capture(el, e) {
  try { el.setPointerCapture(e.pointerId); } catch {}
}

// 방향 패드는 누른 채 미끄러지면 방향이 바뀐다.
const dpad = $("#dpad");
let dir = null;
function setDir(next) {
  if (next === dir) return;
  if (dir) key("keyup", dir);
  dir = next;
  if (dir) key("keydown", dir);
  for (const i of dpad.querySelectorAll("[data-key]")) i.classList.toggle("on", i.dataset.key === dir);
}
function dirAt(e) {
  const r = dpad.getBoundingClientRect();
  const x = e.clientX - (r.left + r.width / 2);
  const y = e.clientY - (r.top + r.height / 2);
  if (Math.hypot(x, y) < r.width * 0.12) return dir;  // 가운데는 방향을 유지
  return Math.abs(x) > Math.abs(y) ? (x < 0 ? "ArrowLeft" : "ArrowRight") : (y < 0 ? "ArrowUp" : "ArrowDown");
}
dpad.addEventListener("pointerdown", (e) => {
  setDir(dirAt(e));
  capture(dpad, e);
  e.preventDefault();
});
dpad.addEventListener("pointermove", (e) => { if (dir) setDir(dirAt(e)); });
for (const t of ["pointerup", "pointercancel"]) dpad.addEventListener(t, () => setDir(null));

// 확인창을 띄우거나 배치를 바꾸기 전에 누르고 있던 화면 버튼을 놓는다.
function releasePad() {
  releaseMapped();
  setDir(null);
  for (const b of document.querySelectorAll(".pad button[data-key].on, .quick button[data-key].on")) {
    b.classList.remove("on");
    key("keyup", b.dataset.key);
  }
}

for (const b of document.querySelectorAll(".pad button[data-key], .quick button[data-key]")) {
  const up = () => {
    if (b.hasAttribute("data-toggle") || !b.classList.contains("on")) return;
    b.classList.remove("on");
    key("keyup", b.dataset.key);
  };
  b.addEventListener("pointerdown", (e) => {
    // 벽 통과(Ctrl)는 한 번 누르면 켜지고 다시 누르면 꺼진다 (방향키를 누르는 동안 손가락이 모자라서)
    if (b.hasAttribute("data-toggle")) {
      const on = !b.classList.contains("on");
      b.classList.toggle("on", on);
      key(on ? "keydown" : "keyup", b.dataset.key);
      e.preventDefault();
      return;
    }
    b.classList.add("on");
    key("keydown", b.dataset.key);
    capture(b, e);
    navigator.vibrate?.(8);
    e.preventDefault();
  });
  b.addEventListener("pointerup", up);
  b.addEventListener("pointercancel", up);
  b.addEventListener("contextmenu", (e) => e.preventDefault());
}

const pad = createPad({ play: $("#play"), onEdit: releasePad });
for (const b of document.querySelectorAll('[data-act="layout"]')) b.onclick = () => pad.edit();

// 엔진이 소리를 내기 전에 만들어야 전체 소리 조절이 걸린다.
const sound = createSound({ onOpen: releasePad, onClose: () => canvas.focus() });
for (const b of document.querySelectorAll('[data-act="sound"]')) b.onclick = () => { if (!modal()) sound.open(); };

const statusEnabled = $("#option-status-enabled");
for (const b of document.querySelectorAll('[data-act="options"]')) {
  b.onclick = () => {
    if (modal()) return;
    releasePad();
    statusEnabled.checked = Status.visible;
    optionsDlg.querySelector(`input[name="status-mode"][value="${Status.mode}"]`).checked = true;
    optionsDlg.showModal();
  };
}
statusEnabled.onchange = () => Status.setVisible(statusEnabled.checked);
for (const input of optionsDlg.querySelectorAll('input[name="status-mode"]')) {
  input.onchange = () => { if (input.checked) Status.setMode(input.value); };
}
$("#options-close").onclick = () => optionsDlg.close();
optionsDlg.addEventListener("click", (e) => { if (e.target === optionsDlg) optionsDlg.close(); });
optionsDlg.addEventListener("close", () => canvas.focus());

// 키 설정. 바꾸면 2배속·5배속 버튼의 키 표시와 옆 패널의 조작 안내를 고친다.
function showKeys() {
  for (const b of document.querySelectorAll('[data-act="speed"]')) {
    const k = keyName(keys.keyOf(b.dataset.speed === "5" ? "speed5" : "speed"));
    let s = b.querySelector("small");
    if (!s) b.append((s = document.createElement("small")));
    s.textContent = k;
    s.hidden = !k;
  }
  const add = (base, ...ids) => {
    const own = ids.map((id) => keyName(keys.keyOf(id))).filter(Boolean);
    return own.length ? `${base} · ${own.join(" ")}` : base;
  };
  $("#ctl-move").textContent = add("방향키", "up", "left", "down", "right");
  $("#ctl-ok").textContent = add("Z · Enter · Space", "ok");
  $("#ctl-cancel").textContent = add("X · Esc", "cancel");
  $("#ctl-shift").textContent = add("Shift", "shift");
  $("#ctl-speed").textContent = keyName(keys.keyOf("speed")) || "없음";
  $("#ctl-speed5").textContent = keyName(keys.keyOf("speed5")) || "없음";
  $("#ctl-status").textContent = keyName(keys.keyOf("status")) || "없음";
  for (const b of document.querySelectorAll('[data-act="status"]')) {
    const k = keyName(keys.keyOf("status"));
    let s = b.querySelector("small");
    if (!s) b.append((s = document.createElement("small")));
    s.textContent = k;
    s.hidden = !k;
  }
  for (const id of ["map", "save"]) {
    const k = keyName(keys.keyOf(id));
    $(`#ctl-${id}`).textContent = k || "없음";
    for (const b of document.querySelectorAll(`[data-act="${id}"]`)) {
      let s = b.querySelector("small");
      if (!s) b.append((s = document.createElement("small")));
      s.textContent = k;
      s.hidden = !k;
    }
  }
}
const keys = createKeys({ onOpen: releasePad, onClose: () => canvas.focus(), onChange: showKeys });
for (const b of document.querySelectorAll('[data-act="keys"]')) b.onclick = () => { if (!modal()) keys.open(); };
showKeys();

// ---- 게임 파일 받기 ----

const mb = (n) => (n / 1e6).toFixed(1);

// 받아 둔 파일 상태: cached(그대로) | update(바뀐 것을 받음) | first(처음 받음). 시작 기록에 쓴다.
let filesState = "cached";

// 게임을 켤 수 있을 때까지(시작에 필요한 묶음) 기다린다. 그 앞에 받을 것이 있으면 받는 창을 띄운다.
// 나머지 묶음은 뒤에서 이어 받고, 홈 시작 카드 아래 한 줄로 보인다.
async function getFiles() {
  const box = $("#loading");
  const bar = $("#load-bar");
  const rest = $("#rest-load");
  const version = await getVersionInfo();
  for (;;) {
    let blocking = false;
    let t0 = 0;
    const { first, all } = prepareFiles({
      version,
      onStart(total, count, isFirst, needFirst) {
        filesState = isFirst ? "first" : "update";
        t0 = performance.now();
        sync.logEvent("files_start", { detail: filesState, bytes: total });
        $("#load-title").textContent = isFirst ? "게임 파일 받는 중" : "업데이트 받는 중";
        $("#load-note").textContent = isFirst
          ? "처음 한 번만 받습니다. 다음부터는 바뀐 파일만 받고, 인터넷 없이도 열립니다."
          : `바뀐 파일 ${count}개를 받습니다.`;
        $("#load-retry").hidden = true;
        box.dataset.total = total;
        blocking = needFirst;
        box.hidden = !needFirst;
        rest.hidden = needFirst;
      },
      onProgress(done, total) {
        rest.lastElementChild.textContent = `${mb(done)} / ${mb(total)}MB`;
        if (boot) return;  // 게임 켜는 중에는 남은 묶음이 켜기 표시를 덮지 않게
        const pct = Math.min(100, (done / total) * 100);
        bar.style.width = `${pct}%`;
        bar.parentElement.setAttribute("aria-valuenow", Math.round(pct));
        $("#load-pct").textContent = `${Math.floor(pct)}%`;
        $("#load-size").textContent = `${mb(done)} / ${mb(total)}MB`;
      },
    });
    try {
      const r = await first;
      if (r === "missing") throw new Error("인터넷에 연결해야 게임 파일을 받을 수 있습니다.");
      if (t0) sync.logEvent("files_first", { ms: performance.now() - t0 });
      // 남은 묶음은 홈을 보는 동안·게임 중에 이어 받는다. 실패하면 다음에 열 때 다시 받는다.
      if (blocking) rest.hidden = false;
      all.then(() => {
        rest.hidden = true;
        if (t0) sync.logEvent("files_done", { ms: performance.now() - t0 });
      }, (e) => {
        console.warn("[launcher] files (rest)", e);
        rest.hidden = true;
        sync.logEvent("files_fail", { detail: "rest" });
      });
      break;
    } catch (e) {
      all.catch(() => {});
      console.warn("[launcher] files", e);
      sync.logEvent("files_fail", { detail: "first" });
      rest.hidden = true;
      $("#load-title").textContent = "게임 파일을 받지 못했습니다";
      $("#load-note").textContent = navigator.onLine ? "연결을 확인하고 다시 시도해 주세요. 받은 부분은 남아 있습니다." : "인터넷에 연결한 뒤 다시 시도해 주세요.";
      $("#load-retry").hidden = false;
      box.hidden = false;
      await new Promise((r) => { $("#load-retry").onclick = r; });
    }
  }
  box.hidden = true;
}

// ---- 테스트 링크 (운영 지시 #254) ----

// test/<id>/meta.json 의 묶음을 받아 { 소문자 NFC 경로 → 내용 } 으로 돌려준다. 묶음 주소에 ?v=<sha> 를 붙여 브라우저 캐시를 쓴다.
async function getTestFiles() {
  const box = $("#loading");
  const bar = $("#load-bar");
  const dir = new URL(`../test/${testId}/`, location.href).href;
  for (;;) {
    try {
      const res = await fetch(`${dir}meta.json`, { cache: "no-cache" });
      if (res.status === 404) throw Object.assign(new Error("없는 테스트"), { gone: true });
      if (!res.ok) throw new Error(`meta.json ${res.status}`);
      const meta = await res.json();
      const v = encodeURIComponent(meta.sha || meta.built);
      const packs = meta.packs ?? [];
      const total = packs.reduce((a, k) => a + k.size, 0);
      let done = 0;
      $("#load-title").textContent = "테스트 파일 받는 중";
      $("#load-note").textContent = `웹판 ${meta.base} 와 다른 파일 ${meta.changed.length}개`;
      $("#load-retry").hidden = true;
      box.hidden = !total;
      const files = new Map();
      await Promise.all(packs.map(async (k) => {
        const r = await fetch(`${dir}${k.url}?v=${v}`);
        if (!r.ok) throw new Error(`${k.url} ${r.status}`);
        const reader = r.body.getReader();
        const buf = new Uint8Array(k.size);
        let at = 0;
        for (;;) {
          const { done: end, value } = await reader.read();
          if (end) break;
          buf.set(value, at);
          at += value.length;
          done += value.length;
          const pct = Math.min(100, (done / total) * 100);
          bar.style.width = `${pct}%`;
          $("#load-pct").textContent = `${Math.floor(pct)}%`;
          $("#load-size").textContent = `${mb(done)} / ${mb(total)}MB`;
        }
        if (at !== k.size) throw new Error(`${k.url} ${at}/${k.size}`);
        for (const [p, size, off] of k.files) files.set(p.normalize("NFC").toLowerCase(), buf.slice(off, off + size).buffer);
      }));
      box.hidden = true;
      return files;
    } catch (e) {
      console.warn("[test]", e);
      $("#load-title").textContent = e.gone ? "이 테스트가 없습니다" : "테스트 파일을 받지 못했습니다";
      $("#load-note").textContent = e.gone ? "닫힌 PR 이거나 아직 만드는 중입니다." : "연결을 확인하고 다시 시도해 주세요.";
      $("#load-size").textContent = "";
      $("#load-pct").textContent = "";
      $("#load-retry").textContent = e.gone ? "테스트 목록" : "다시 시도";
      $("#load-retry").hidden = false;
      box.hidden = false;
      await new Promise((r) => { $("#load-retry").onclick = r; });
      if (e.gone) location.assign("../test/");
    }
  }
}

// 플레이어는 games/t-<id>/ 의 파일을 XMLHttpRequest 로 찾는다. 바뀐 파일은 받아 둔 묶음에서 바로 넘기고,
// 나머지는 웹판 게임 주소(games/lostsaga/)로 바꿔 보낸다 → 미리 올린 그림(installPreload)·Service Worker 저장소가 받는다.
// installPreload 보다 뒤에 걸어야 바꾼 주소로 미리 올린 그림을 찾는다.
function installTestRoute(files) {
  const game = new URL(`games/${GAME}/`, location.href).href;
  const play = new URL("games/lostsaga/", location.href).href;
  const Real = window.XMLHttpRequest;
  window.XMLHttpRequest = class extends Real {
    open(method, url, ...rest) {
      const abs = new URL(url, location.href);
      const href = abs.origin + abs.pathname;
      if (href.startsWith(game)) {
        const rel = decodeURIComponent(href.slice(game.length)).normalize("NFC");
        this._own = files.get(rel.toLowerCase());
        if (this._own) return;
        url = play + rel.split("/").map(encodeURIComponent).join("/");
      }
      return super.open(method, url, ...rest);
    }
    send(body) {
      if (!this._own) return super.send(body);
      Object.defineProperty(this, "status", { value: 200 });
      Object.defineProperty(this, "readyState", { value: 4 });
      Object.defineProperty(this, "response", { value: this._own });
      this.onload?.(new ProgressEvent("load"));
    }
  };
}

// 테스트 링크의 랭킹: 게임을 켜지 않고 랭킹 → 대표 캐릭터 → 테스트 세이브 칸 순으로 고른다.
async function startTestRank() {
  document.title = "랭킹 · 로스트사가 테스트";
  document.body.classList.add("test-rank");
  for (const a of document.querySelectorAll("#ranking .rank-head a")) {
    a.href = testPage;
    if (a.getAttribute("aria-label") === "홈으로") a.textContent = "테스트";
  }
  for (const a of document.querySelectorAll("#ranking .rank-head a")) if (a.getAttribute("aria-label") === "홈으로") a.textContent = "테스트";
  saves = [];
  try {
    for (const [slot, v] of await readLocalSaves(TEST_SAVE_DIR)) {
      try { saves.push({ slot, ...v, sum: parseLsd(v.bytes) }); } catch (e) { console.warn("[test] slot", slot, e); }
    }
  } catch (e) {
    console.warn("[test] 세이브 읽기 실패", e);
  }
  saves.sort((a, b) => a.slot - b.slot);
  route();
}

function startTest() {
  const title = (params.get("title") ?? "").slice(0, 80) || "테스트";
  document.title = `${title} · 로스트사가 테스트`;
  // 빠른 배속은 10배 (FAST)
  for (const el of document.querySelectorAll('[data-speed="5"], [data-show="speed5"]')) {
    const t = [...(el.tagName === "INPUT" ? el.parentElement : el).childNodes].find((n) => n.nodeType === 3 && n.textContent.includes("5배속"));
    if (t) t.textContent = t.textContent.replace("5배속", `${FAST}배속`);
  }
  $("#ctl-speed5").previousElementSibling.textContent = `${FAST}배속 (켜기·끄기)`;
  $("#save-note").textContent = "이 테스트 전용 칸에 저장됩니다. 웹판 세이브·클라우드는 그대로입니다. 세이브 관리는 테스트 페이지에서 합니다.";
  launch(testArgs, title);
}

// ---- 시작 ----

// Service Worker 는 게임을 켤 때만 있으면 된다. 홈은 기다리지 않는다.
const worker = registerWorker();
// 테스트 묶음은 웹판 게임 파일과 같이 받는다 (받는 창 하나에 이어서 보인다).
const testFiles = testId && !rankMode ? getFiles().then(getTestFiles) : null;
await Promise.all([testFiles ?? getFiles(), offline ? setStatus("offline", testId ? "테스트" : "오프라인") : sync.start()]);
// 홈을 보는 동안 그림 파일을 메모리에 올려 둔다 (게임을 시작할 때 기다린다).
// 시작 그림만 기다리고, 나머지는 뒤에서 올린다(게임을 켜는 동안엔 멈춤, 운영 지시 #694).
const graphics = preloadGraphics((done, total) => {
  gfxDone = done;
  gfxTotal = total;
  if (boot && !bootFrame) bootFrame = requestAnimationFrame(drawBoot);
});
graphics.first.catch((e) => console.warn("[launcher] preload", e)).finally(() => { gfxReady = true; });
graphics.rest.catch((e) => console.warn("[launcher] preload rest", e));
// Google 로그인에서 돌아오면 주소 뒤에 토큰이 붙어 있다. 읽은 뒤 지운다.
if (location.hash && !/^#(account|ranking(-\w+)?)$/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
if (rankMode) {
  startTestRank();
} else if (testId) {
  startTest();
} else {
  await renderHome();
  initInstall({ anonymous: sync.anonymous, saveCount: (await readLocalSaves()).size });
  renderGuestNote();
  route();
}

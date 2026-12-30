// 세이브 클라우드 동기화.
// - 플레이어가 켜지기 전에 클라우드 세이브를 플레이어의 IndexedDB(IDBFS)에 넣는다.
// - 게임이 세이브 파일을 닫으면 대기열에 넣고 upload-save 로 올린다.
// - 출처는 저장 횟수로 찾는다: 같은 플레이에서 저장 횟수가 하나 적고 플레이 시간이 더 짧은, 이미 아는 세이브.
import { createClient, applyDelta } from "./vendor/supabase-fossil.js";
import { SUPABASE_URL, SUPABASE_ANON_KEY, BASE_SAVE } from "./config.js";
import { parseLsd } from "./lsd.js";

export const SAVE_DIR = "/easyrpg/lostsaga/Save";
const SAVE_RE = /\/Save(\d+)\.lsd$/i;
const BACKUP_RETRY_MS = 15000;
const savePath = (slot) => `${SAVE_DIR}/Save${String(slot).padStart(2, "0")}.lsd`;

// ---- IndexedDB ----

function openDb(name, version, upgrade) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = () => upgrade(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(db, store, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out);
    t.onerror = () => reject(t.error);
  });
}

// 플레이어(Emscripten IDBFS)와 같은 형식: 키는 전체 경로, 값은 {timestamp, mode, contents}.
const saveDb = (dir = SAVE_DIR) => openDb(dir, 21, (db) => {
  db.createObjectStore("FILE_DATA").createIndex("timestamp", "timestamp", { unique: false });
});
const metaDb = () => openDb("lostsaga-launcher", 1, (db) => {
  db.createObjectStore("kv");
  db.createObjectStore("pending", { autoIncrement: true });
});

// 슬롯 → {bytes, time}. time 은 마지막으로 쓴 시각.
export async function readLocalSaves(dir = SAVE_DIR) {
  const db = await saveDb(dir);
  const out = new Map();
  await new Promise((resolve, reject) => {
    const req = db.transaction("FILE_DATA").objectStore("FILE_DATA").openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return resolve();
      const m = String(c.key).match(SAVE_RE);
      if (m && c.value?.contents) out.set(Number(m[1]), { bytes: new Uint8Array(c.value.contents), time: c.value.timestamp });
      c.continue();
    };
    req.onerror = () => reject(req.error);
  });
  db.close();
  return out;
}

async function writeLocalSave(slot, bytes, time) {
  const db = await saveDb();
  await tx(db, "FILE_DATA", "readwrite", (s) => s.put({ timestamp: time, mode: 0o100666, contents: bytes }, savePath(slot)));
  db.close();
}

// 계정이 바뀌면 이 기기의 세이브·대기열을 비운다. 다른 계정의 세이브는 새 계정에 올릴 수 없다.
async function resetLocal() {
  const db = await saveDb();
  await tx(db, "FILE_DATA", "readwrite", (s) => s.clear());
  db.close();
  const meta = await metaDb();
  await tx(meta, "pending", "readwrite", (s) => s.clear());
  await tx(meta, "kv", "readwrite", (s) => { s.delete("synced"); s.delete("rejected"); s.delete("nextRun"); });
  meta.close();
}

async function kvGet(key) {
  const db = await metaDb();
  const v = await tx(db, "kv", "readonly", (s) => s.get(key));
  db.close();
  return v;
}

async function kvSet(key, value) {
  const db = await metaDb();
  await tx(db, "kv", "readwrite", (s) => s.put(value, key));
  db.close();
}

// ---- 바이트 도구 ----

const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (b) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", b)));

async function pipe(b, t) {
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(t)).arrayBuffer());
}

function base64(b) {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

// 배포된 웹판의 version.json ({game: 릴리즈 태그, built: 배포 시각}). 한 번만 받는다. 못 읽으면 null.
let versionInfo;
export function getVersionInfo() {
  versionInfo ??= fetch("version.json", { cache: "no-cache" }).then((r) => r.json()).catch(() => null);
  return versionInfo;
}

// 이 런처가 받은 게임의 버전(릴리즈 태그). 세이브를 올릴 때 같이 보낸다. 못 읽으면 null.
const getClientVersion = () => getVersionInfo().then((v) => (typeof v?.game === "string" ? v.game : null));

// ---- 동기화 ----

// 기기 종류 한 낱말 (user agent 자체는 보내지 않는다): kakao | naver | inapp | ios | android | pc
export function deviceKind(ua = navigator.userAgent) {
  if (/KAKAOTALK/i.test(ua)) return "kakao";
  if (/NAVER\(inapp/i.test(ua)) return "naver";
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (/FBAN|FBAV|Instagram|Line\/|; wv\)/.test(ua) || (/iPhone|iPad|iPod/.test(ua) && !/Safari\//.test(ua))) return "inapp";
  if (ios) return "ios";
  if (/Android/.test(ua)) return "android";
  return "pc";
}

export class SaveSync {
  // readOnly: 로그인·세이브 저장 없이 공개 조회(랭킹·초대 카드)만 한다 (테스트 링크).
  constructor(onStatus, onSave, { readOnly = false } = {}) {
    this.onStatus = onStatus;
    this.onSave = onSave;    // 게임 안에서 새로 저장했을 때 (슬롯, 바이트)
    this.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { fetch: (...a) => this.timedFetch(...a) },
      ...(readOnly ? { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } : {}),
    });
    this.clock = null;       // 서버 응답의 Date {ms, at: performance.now()}
    this.known = new Map();  // 해시 → {run, parent, save_count, frame_count, slot, actor, job}
    this.synced = {};        // 슬롯 → 마지막으로 클라우드와 맞춘 해시
    this.slotRuns = new Map();  // 슬롯 → 클라우드의 지금 세이브가 속한 플레이(run)
    this.busy = Promise.resolve();
    this.retryTimer = null;
    this.online = false;
    this.events = [];  // 접속 전에 생긴 시작 기록. 접속하면 보낸다
  }

  // 런처 시작 단계를 서버에 한 줄 남긴다 (홈 열림, 게임 파일 받기, 게임 켬). 실패해도 넘어간다.
  logEvent(kind, { detail = null, ms = null, bytes = null, info = null } = {}) {
    const e = { p_kind: kind, p_detail: detail, p_ms: ms === null ? null : Math.round(ms), p_bytes: bytes, p_info: info, p_device: deviceKind() };
    if (!this.online) {
      if (this.events.length < 20) this.events.push(e);
      return;
    }
    getClientVersion().then((v) => this.sb.rpc("log_launcher_event", { ...e, p_version: v }))
      .then(({ error } = {}) => { if (error) console.warn("[sync] event", error); }, (err) => console.warn("[sync] event", err));
  }

  // 서버 응답의 Date 헤더로 시계를 맞춘다 (읽을 수 있는 응답만).
  async timedFetch(...a) {
    const res = await fetch(...a);
    const ms = Date.parse(res.headers.get("date") ?? "");
    if (ms) this.clock = { ms, at: performance.now() };
    return res;
  }

  // 플레이어를 켜기 직전에 서버 시계를 다시 맞춘다. 늦으면 기다리지 않는다.
  async syncClock() {
    if (!this.online) return;
    const req = this.sb.from("save_slots").select("slot", { head: true }).then(() => {}, () => {});
    await Promise.race([req, new Promise((r) => setTimeout(r, 3000))]);
  }

  // 오늘 날짜 (한국 시간 YYMMDD, 게임 변수는 7자리까지). 서버 시계를 맞췄으면 그것, 아니면 기기 시계.
  today() {
    const ms = this.clock ? this.clock.ms + (performance.now() - this.clock.at) : Date.now();
    const d = new Date(ms + 9 * 3600 * 1000);
    return (d.getUTCFullYear() % 100) * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  }

  status(state, text) {
    this.onStatus?.(state, text);
  }

  // 플레이어를 켜기 전에 부른다. 실패해도 게임은 로컬 세이브로 시작한다.
  async start() {
    try {
      let { data: { session } } = await this.sb.auth.getSession();
      if (session) {
        // 서버에서 지워진 계정이면 새 게스트로 시작한다. 네트워크 오류면 저장된 세션을 그대로 쓴다.
        const { error } = await this.sb.auth.getUser();
        if (error?.status >= 400 && error.status < 500) {
          await this.sb.auth.signOut({ scope: "local" });
          session = null;
        }
      }
      if (!session) {
        const { data, error } = await this.sb.auth.signInAnonymously();
        if (error) throw error;
        session = data.session;
      }
      this.user = session.user;
      // 로그인한 계정으로 들어가거나 계정에서 나올 때만 이 기기 세이브를 비운다.
      // 게스트끼리 바뀐 경우(세션을 잃음)는 이전 게스트 세이브가 여기에만 있으니 남겨 둔다.
      const owner = await kvGet("owner");
      if (owner?.id && owner.id !== this.user.id && !(owner.anonymous && this.user.is_anonymous)) await resetLocal();
      await kvSet("owner", { id: this.user.id, anonymous: !!this.user.is_anonymous });
    } catch (e) {
      console.warn("[sync]", e);
    }
    this.synced = (await kvGet("synced")) ?? {};
    this.rejected = new Set((await kvGet("rejected")) ?? []);
    try {
      if (!this.user) throw new Error("no session");
      const { error } = await this.sb.rpc("begin_session");
      if (error) throw error;
      this.online = true;
      for (const e of this.events.splice(0)) this.logEvent(e.p_kind, { detail: e.p_detail, ms: e.p_ms, bytes: e.p_bytes, info: e.p_info });
      await this.pull();
      this.status("ok", "온라인");
      await this.flush();
    } catch (e) {
      console.warn("[sync]", e);
      this.status("offline", "오프라인");
    }
  }

  // ---- 계정 ----

  get anonymous() {
    return !this.user || this.user.is_anonymous;
  }

  get accountName() {
    const m = this.user?.user_metadata ?? {};
    return m.full_name || m.name || this.user?.email || "";
  }

  // 지금 계정(게스트)에 Google 을 붙인다. 세이브는 그대로 이어진다.
  async linkGoogle(redirectTo) {
    const { error } = await this.sb.auth.linkIdentity({ provider: "google", options: { redirectTo } });
    if (error) throw error;
  }

  // Google 계정으로 들어간다. 이 기기의 게스트 세이브는 따라가지 않는다.
  async signInGoogle(redirectTo) {
    const { error } = await this.sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
    if (error) throw error;
  }

  // 내 닉네임과 고유 아이디. 아직 정하지 않았으면 null.
  async myProfile() {
    const { data, error } = await this.sb.rpc("my_profile");
    if (error) throw error;
    return data?.[0] ?? null;
  }

  // 닉네임을 정하거나 바꾼다. 결과: ok | anonymous | invalid | banned | too_soon
  async setNickname(nickname) {
    const { data, error } = await this.sb.rpc("set_nickname", { p_nickname: nickname });
    if (error) throw error;
    return data;
  }

  // 내 대표 캐릭터들 [{rep_slot, run_id, chosen_at, next_change_at, look}] (대표 칸 1~3 순서). 없으면 [].
  async myRepresentatives() {
    const { data, error } = await this.sb.rpc("my_representative");
    if (error) throw error;
    return data ?? [];
  }

  // 슬롯의 세이브(그 플레이)를 대표 칸 repSlot(1~3)의 대표 캐릭터로 정한다. 결과: ok | anonymous | no_save | too_soon | duplicate | invalid
  // 1번 칸은 p_rep 없이 부른다 (서버에 대표 칸이 생기기 전 함수와도 같은 호출).
  async setRepresentative(slot, repSlot = 1) {
    const args = repSlot === 1 ? { p_slot: slot } : { p_slot: slot, p_rep: repSlot };
    const { data, error } = await this.sb.rpc("set_representative", args);
    if (error) throw error;
    return data;
  }

  // 랭킹: kind = power | growth | adventure | wave. 위에서 limit 명과, 그 밖이면 내 줄(me)을 같이 받는다.
  async ranking(kind, job = null, limit = 100) {
    const { data, error } = await this.sb.rpc("ranking", { p_kind: kind, p_job: job, p_limit: limit });
    if (error) throw error;
    return data ?? [];
  }

  // 유저 동료 초대 (스튜디오 docs/party-invite.md). 그 사람의 초대 카드 [{rep_slot, card, same_slots}] (대표 1·2·3 칸 중 카드가 있는 칸).
  // same_slots = 내 세이브 칸 중 그 카드와 같은 플레이인 칸.
  async inviteCards(publicId) {
    const { data, error } = await this.sb.rpc("invite_cards", { p_public_id: publicId });
    if (error) throw error;
    return data ?? [];
  }

  // «다른 사람 파티에서 싸운 횟수». publicId 가 없으면 나.
  async inviteFights(publicId = null) {
    const { data, error } = await this.sb.rpc("invite_fights", publicId ? { p_public_id: publicId } : {});
    if (error) throw error;
    return Number(data) || 0;
  }

  // 내 세이브 칸 slot 에 그 사람의 대표 칸 repSlot 을 초대한다. 결과 {result: ok | anonymous | no_save | no_owner | no_card | same_run | too_many, id, level}
  async createInvite(publicId, repSlot, slot) {
    const { data, error } = await this.sb.rpc("create_invite", { p_owner_public_id: publicId, p_rep_slot: repSlot, p_slot: slot });
    if (error) throw error;
    return data;
  }

  // 아직 세이브로 전해지지 않은 내 초대 [{id, run_id, slot, owner_public_id, owner_nickname, card, level, host_level, created_at}]
  async pendingInvites() {
    const { data, error } = await this.sb.rpc("my_pending_invites");
    if (error) throw error;
    return data ?? [];
  }

  // 이 기기 세이브가 속한 플레이(run). 서버가 아는 세이브면 그 플레이, 아니면 업로드와 같은 규칙으로 직전 세이브를 찾는다. 모르면 null.
  async runOf(bytes, slot = null) {
    const seen = this.known.get(await sha256(bytes));
    if (seen) return seen.run;
    try {
      return this.parentOf(parseLsd(bytes), slot)?.run ?? null;
    } catch {
      return null;
    }
  }

  // 이름에 금칙어가 있는지 (서버의 금칙어 표로 본다).
  async nameBanned(name) {
    const { data, error } = await this.sb.rpc("name_banned", { p_name: name });
    if (error) throw error;
    return !!data;
  }

  // 런처에서 고친 세이브(이름 바꾸기)를 기기에 쓰고 클라우드에 올린다. 저장 횟수를 1 올린 세이브라 계보가 이어진다.
  async replaceSave(slot, bytes) {
    await writeLocalSave(slot, bytes, new Date());
    await this.enqueue(slot, bytes, false);
    this.flushSoon();
    await this.busy;  // 대표 캐릭터·랭킹이 새 이름으로 바뀐 뒤에 화면을 다시 그리도록 올리기를 기다린다
  }

  async signOut() {
    await this.sb.auth.signOut({ scope: "local" });
  }

  async baseSave() {
    if (!this.base) {
      let b = await kvGet(`base:${BASE_SAVE}`);
      if (!b) {
        const r = await fetch(`bases/${BASE_SAVE}.lsd`);
        if (!r.ok) throw new Error("base save");
        b = new Uint8Array(await r.arrayBuffer());
        await kvSet(`base:${BASE_SAVE}`, b);
      }
      this.base = b;
    }
    return this.base;
  }

  // 클라우드 세이브를 읽고, 이 기기보다 새 것은 기기에 쓴다.
  async pull() {
    const { data: rows, error } = await this.sb
      .from("save_slots").select("slot,kind,hash,run_id,game_version,delta,summary,saved_at");
    if (error) throw error;
    for (const r of rows) {
      this.known.set(r.hash.slice(2), {
        run: r.run_id, save_count: r.summary.save_count, frame_count: r.summary.frame_count,
        slot: r.slot, actor: r.summary.leader_actor, job: r.summary.job,
      });
    }
    const local = await readLocalSaves();
    this.slotRuns = new Map(rows.filter((r) => r.kind === "current").map((r) => [r.slot, r.run_id]));
    for (const r of rows.filter((r) => r.kind === "current")) {
      const cloudHash = r.hash.slice(2);
      const localBytes = local.get(r.slot)?.bytes;
      const localHash = localBytes ? await sha256(localBytes) : null;
      if (localHash === cloudHash) {
        this.synced[r.slot] = cloudHash;
      } else if (!localHash || localHash === this.synced[r.slot]) {
        // 이 기기에서 바뀐 적이 없으니 클라우드 쪽이 새 것이다.
        const delta = await pipe(Uint8Array.from(r.delta.slice(2).match(/../g), (h) => parseInt(h, 16)), new DecompressionStream("gzip"));
        const bytes = new Uint8Array(applyDelta(await this.baseSave(), delta));
        if (await sha256(bytes) !== cloudHash) throw new Error(`slot ${r.slot} 복원 해시 불일치`);
        await writeLocalSave(r.slot, bytes, new Date(r.saved_at));
        local.delete(r.slot);
        this.synced[r.slot] = cloudHash;
      }
      // 그 밖에는 이 기기에서 오프라인으로 저장한 것이다.
    }
    await kvSet("synced", this.synced);
    // 올리기 전에 창을 닫아 대기열에 못 들어간 세이브도 다시 넣는다.
    const queued = new Set((await this.pending()).map((p) => p.hash));
    // 거부됐던 세이브도 접속할 때마다 한 번 다시 올려 본다 (서버 쪽 까닭이면 그새 고쳐졌을 수 있다, #1095).
    // 다만 클라우드의 그 슬롯이 더 나중에 저장된 것이면 옛 세이브로 덮지 않게 둔다.
    const cloudTime = new Map(rows.filter((r) => r.kind === "current").map((r) => [r.slot, +new Date(r.saved_at)]));
    for (const [slot, { bytes, time }] of local) {
      const h = await sha256(bytes);
      if (h === this.synced[slot] || queued.has(h)) continue;
      if (this.rejected.has(h) && !(+new Date(time) > (cloudTime.get(slot) ?? 0))) continue;
      await this.enqueue(slot, bytes, false);
    }
  }

  // 플레이어가 켜진 뒤 부른다. 게임이 세이브 파일을 쓰고 닫을 때마다 대기열에 넣는다.
  watch(FS) {
    const close = FS.close;
    FS.close = (stream, ...rest) => {
      const r = close.call(FS, stream, ...rest);
      try {
        const m = stream?.path?.match(SAVE_RE);
        if (m && (stream.flags & 3)) this.enqueue(Number(m[1]), FS.readFile(stream.path));
      } catch (e) {
        console.warn("[sync] watch", e);
      }
      return r;
    };
  }

  async enqueue(slot, bytes, live = true) {
    // 플레이어가 켜질 때 기기 저장소에서 파일을 채우는 것도 쓰기로 잡힌다. 이미 맞춘 세이브는 건너뛴다.
    const hash = await sha256(bytes);
    if (this.synced[slot] === hash) return;
    if (live) this.onSave?.(slot, bytes);
    const db = await metaDb();
    await tx(db, "pending", "readwrite", (s) => s.add({ slot, bytes, hash }));
    db.close();
    if (live) this.flushSoon();
  }

  async pending() {
    const db = await metaDb();
    const all = await tx(db, "pending", "readonly", (s) => s.getAll());
    db.close();
    return all;
  }

  flushSoon() {
    this.busy = this.busy.then(() => this.flush()).catch((e) => console.warn("[sync]", e));
  }

  // 대기열을 순서대로 올린다. 업로드 예외가 나면 현재 항목부터 다시 시도한다.
  async flush() {
    if (!this.online) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    for (;;) {
      const db = await metaDb();
      const item = await new Promise((resolve, reject) => {
        const req = db.transaction("pending").objectStore("pending").openCursor();
        req.onsuccess = () => resolve(req.result ? { key: req.result.key, ...req.result.value } : null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      if (!item) return;
      this.status("busy", `슬롯 ${item.slot} 백업 중`);
      let result;
      try {
        result = await this.upload(item.slot, new Uint8Array(item.bytes));
      } catch (e) {
        console.warn("[sync] upload", e);
        this.status("offline", "연결 문제 · 백업 재시도 대기");
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          this.flushSoon();
        }, BACKUP_RETRY_MS);
        return;
      }
      const db2 = await metaDb();
      await tx(db2, "pending", "readwrite", (s) => s.delete(item.key));
      db2.close();
      if (result === "ok" || result === "unchanged") {
        if (this.rejected.delete(item.hash)) await kvSet("rejected", [...this.rejected]);
        this.status("ok", `슬롯 ${item.slot} 백업 ${new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false })}`);
      } else {
        // 지금 다시 보내도 같은 결과라 넘어간다. 다음 접속 때 pull() 이 한 번 더 올려 본다.
        this.rejected.add(await sha256(new Uint8Array(item.bytes)));
        await kvSet("rejected", [...this.rejected]);
        this.status("error", `슬롯 ${item.slot} 백업 안 됨`);
      }
    }
  }

  // 직전 세이브 찾기. 저장 횟수가 적고 플레이 시간이 같거나 짧은 세이브 중에서 고른다.
  // 저장 횟수는 플레이마다 1부터 세므로 다른 캐릭터의 세이브와 겹친다. 플레이 시간만 보면
  // 다른 캐릭터 세이브를 직전으로 골라 두 플레이가 한 기록으로 섞였다 (운영 지시 #425).
  //  1. 횟수가 하나 적은 같은 캐릭터(주인공 액터·직업): 같은 슬롯 > 플레이 시간이 긴 것
  //  2. 없으면 중간 저장이 못 올라간 것이다 (#1095). 같은 캐릭터 중 플레이 시간이 가장 가까운 것
  //  3. 없으면 횟수가 하나 적은 다른 캐릭터 (주인공이 바뀐 경우): 같은 슬롯 > 플레이 시간이 긴 것
  parentOf(sum, slot = null) {
    const list = [...this.known].map(([hash, v]) => ({ hash, ...v }))
      .filter((v) => v.save_count < sum.save_count && v.frame_count <= sum.frame_count);
    const sameHero = (v) => (!v.actor || !sum.leader_actor || v.actor === sum.leader_actor)
      && (!v.job || !sum.job || v.job === sum.job);
    const next = (v) => v.save_count === sum.save_count - 1;
    const inSlot = (v) => (slot != null && v.slot === slot ? 1 : 0);
    const bySlot = (a, b) => inSlot(b) - inSlot(a) || b.frame_count - a.frame_count;
    return list.filter((v) => next(v) && sameHero(v)).sort(bySlot)[0]
      ?? list.filter(sameHero).sort((a, b) => b.frame_count - a.frame_count || b.save_count - a.save_count)[0]
      ?? list.filter(next).sort(bySlot)[0]
      ?? null;
  }

  async startRun() {
    const { data, error } = await this.sb.rpc("start_run", { p_game_version: BASE_SAVE });
    if (error) throw error;
    return data;
  }

  // 런처에서 "새로 시작" 을 누를 때 부른다. 플레이 시작 시각을 서버에 남겨 둔다.
  // 오프라인이면 첫 저장을 올릴 때 만든다.
  async prepareNewGame() {
    if (!this.online) return;
    try {
      await kvSet("nextRun", await this.startRun());
    } catch (e) {
      console.warn("[sync] start_run", e);
    }
  }

  async upload(slot, bytes) {
    const sum = parseLsd(bytes);
    const hash = await sha256(bytes);
    let run, parent = null;
    const seen = this.known.get(hash);
    if (seen) {
      ({ run } = seen);
      parent = seen.parent ?? null;
    } else if (sum.save_count === 1) {
      // "새로 시작" 을 누를 때 만들어 둔 run 이 있으면 쓴다. 없으면 지금 만든다.
      // 올리기가 실패해 다시 시도할 때도 같은 run 을 쓰도록 기억해 둔다.
      run = await kvGet("nextRun");
      if (!run) {
        run = await this.startRun();
        await kvSet("nextRun", run);
      }
    } else {
      const p = this.parentOf(sum, slot);
      if (!p) return "unknown_parent";
      run = p.run;
      parent = p.hash;
    }
    const { data: { session } } = await this.sb.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/upload-save`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}`, apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        slot, run_id: run, parent_hash: parent, game_version: BASE_SAVE, client_version: await getClientVersion(),
        data: base64(await pipe(bytes, new CompressionStream("gzip"))),
      }),
    });
    if (res.status >= 500 || res.status === 401) throw new Error(`upload ${res.status}`);
    const { result, error } = await res.json();
    if (sum.save_count === 1 && !seen) await kvSet("nextRun", null);
    if (result === "ok" || result === "unchanged") {
      this.known.set(hash, {
        run, parent, save_count: sum.save_count, frame_count: sum.frame_count, slot, actor: sum.leader_actor, job: sum.job,
      });
      this.synced[slot] = hash;
      await kvSet("synced", this.synced);
    }
    return result ?? error;
  }
}

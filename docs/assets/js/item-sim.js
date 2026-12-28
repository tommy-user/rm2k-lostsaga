/* 템 세팅 (items.html 의 세 번째 보기). 직업·레벨을 고르고 다섯 칸에 장비를 끼워 능력치·특수 효과·세트를 합쳐 본다.
   데이터는 items.json (장비 stats/plusStats/effects/fxPlus/specs/specsPlus/set, sim.jobs/sets/bowSet). data-pages.js 가 mount 를 부른다. */
(function () {
  "use strict";
  var SLOTS = [
    { key: "w", name: "무기", type: 1 },
    { key: "s", name: "방패", type: 2 },
    { key: "a", name: "갑옷", type: 3 },
    { key: "h", name: "투구", type: 4 },
    { key: "x", name: "장신구", type: 5 }
  ];
  var STATS = [["atk", "공"], ["def", "방"], ["spi", "정"], ["agi", "민"]];
  var STAT_KO = { hp: "HP", mp: "MP", atk: "공격", def: "방어", spi: "정신", agi: "민첩" };
  var ctx, root, sim, state, els = {};

  function esc(s) { return ctx.esc(s); }
  function byKey(k) { return sim.jobs.filter(function (j) { return j.key === k; })[0]; }

  // ── 장비 한 칸의 값 (강화 단계별) ──
  function statsAt(it, plus) {
    var s = it.stats || {};
    if (plus && it.plusStats && it.plusStats[plus - 1]) {
      var p = it.plusStats[plus - 1];
      return { atk: p[0], def: p[1], spi: p[2], agi: p[3] };
    }
    return { atk: s.atk || 0, def: s.def || 0, spi: s.spi || 0, agi: s.agi || 0 };
  }
  function fxAt(it, plus) {
    return (it.effects || []).map(function (f, i) {
      var t = f.text;
      if (plus && it.fxPlus && it.fxPlus[plus - 1] && it.fxPlus[plus - 1][i] != null) t = it.fxPlus[plus - 1][i];
      return { name: f.name, kind: f.kind, text: t };
    });
  }
  function specsAt(it, plus) {
    return (plus && it.specsPlus && it.specsPlus[plus - 1]) || it.specs || [];
  }

  // ── 어느 칸에 어떤 장비가 들어가는가 ──
  function canWear(it, job) { return !it.jobs || it.jobs.indexOf(job.equip) >= 0; }
  function slotAllows(idx, it, job) {
    if (!ctx.isEquip(it) || !canWear(it, job)) return false;
    if (idx === 1) {                       // 둘째 칸: 방패. 두 무기 직업은 한손 무기도
      if (it.type === 2) return true;
      return job.twoWeapon && it.type === 1 && !it.twoHanded;
    }
    return it.type === SLOTS[idx].type;
  }
  function blocked(idx) {                   // 양손 무기를 들면 둘째 칸이 막힌다
    if (idx !== 1) return false;
    var w = state.slots[0], it = w && ctx.byId[w.id];
    return !!(it && it.twoHanded);
  }
  var pool = null;
  function allEquip() {
    if (pool) return pool;
    var seen = {}, out = [];
    ctx.d.categories.forEach(function (c) {
      c.items.forEach(function (it) { if (!seen[it.id] && ctx.isEquip(it)) { seen[it.id] = 1; out.push(it); } });
    });
    out.sort(function (a, b) {
      var ra = ctx.rank[a.grade] || 0, rb = ctx.rank[b.grade] || 0;
      return rb - ra || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    });
    return (pool = out);
  }
  function typeFits(idx, it, job) {         // 직업과 상관없이 이 칸에 놓이는 종류인가
    if (!ctx.isEquip(it)) return false;
    if (idx === 1) return it.type === 2 || (job.twoWeapon && it.type === 1 && !it.twoHanded);
    return it.type === SLOTS[idx].type;
  }
  function candidates(idx) {
    var job = byKey(state.job), q = (state.q[idx] || "").trim().toLowerCase(), fx = state.fx[idx] || "";
    var list = allEquip().filter(function (it) {
      if (!typeFits(idx, it, job)) return false;
      if (q && it.name.toLowerCase().indexOf(q) < 0) return false;
      if (fx && !(fx.charAt(0) === "e" ? (it.effects || []).some(function (f) { return f.name === fx.slice(2); }) :
        (it.specs || []).some(function (sp) { return ctx.specKey(sp.t) === fx.slice(2); }))) return false;
      return true;
    });
    var ok = list.filter(function (it) { return canWear(it, job); });
    return ok.concat(list.filter(function (it) { return !canWear(it, job); }));
  }

  // ── 상태 ↔ 해시: sim=직업,레벨,칸5개(id:강화) ──
  function toHash() {
    return "sim=" + [state.job, state.level].concat(state.slots.map(function (s) { return s ? s.id + ":" + s.plus : ""; })).concat([state.ch.slice(-1) === "f" ? "f" : ""]).join(",");
  }
  function fromHash(h) {
    if (!sim) return;
    var p = h.split(",");
    var job = byKey(p[0]) ? p[0] : sim.jobs[0].key;
    state = freshState(job);
    if (p[7] === "f" && charOf(job, "f")) state.ch = charOf(job, "f");
    var lv = parseInt(p[1], 10);
    if (lv >= 1 && lv <= sim.levelMax) state.level = lv;
    for (var i = 0; i < SLOTS.length; i++) {
      var m = /^(\d+):(\d+)$/.exec(p[2 + i] || "");
      if (!m) continue;
      var it = ctx.byId[+m[1]];
      if (it && slotAllows(i, it, byKey(job)) && +m[2] <= (it.maxPlus || 0)) state.slots[i] = { id: it.id, plus: +m[2] };
    }
    if (blocked(1)) state.slots[1] = null;
    if (els.eq) buildAll();
  }
  // 캐릭터 버튼: 직업마다 남·녀 (몬스터는 하나). 요정은 근접·활 두 직업이 같은 얼굴을 쓴다.
  var CHARS = [];
  function faceKey(job) { return job === "elfbow" ? "elf" : job; }
  function charOf(job, g) { var k = faceKey(job); return k === "monster" ? "monster" : k + "_" + g; }
  function charName(id) {
    var found = "";
    (window.CLASSES || []).forEach(function (c) { c.people.forEach(function (p) { if (p.id === id) found = p.name; }); });
    return found;
  }
  function freshState(job, ch) {
    job = job || sim.jobs[0].key;
    return { job: job, ch: ch || charOf(job, "m"), level: 1, slots: [null, null, null, null, null], q: ["", "", "", "", ""], fx: ["", "", "", "", ""] };
  }
  function save() { ctx.setHash(toHash()); }

  // ── 합계 ──
  function compute() {
    var job = byKey(state.job), lv = state.level;
    var base = {};
    Object.keys(job.base).forEach(function (k) { base[k] = job.base[k][lv - 1]; });
    var eq = { hp: 0, mp: 0, atk: 0, def: 0, spi: 0, agi: 0 }, fxs = [], specs = {}, specOrder = [], worn = [];
    state.slots.forEach(function (sl, i) {
      if (!sl || (i === 1 && blocked(1))) return;
      var it = ctx.byId[sl.id];
      if (!it) return;
      worn.push({ it: it, plus: sl.plus, gid: it.id + sl.plus, slot: i });
      var st = statsAt(it, sl.plus);
      STATS.forEach(function (s) { eq[s[0]] += st[s[0]]; });
      if (it.extra) { eq.hp += it.extra.hp || 0; eq.mp += it.extra.mp || 0; }   // 장비 최대 HP·MP (병렬 CE 가 올리는 값)
      fxAt(it, sl.plus).forEach(function (f) { fxs.push({ f: f, it: it }); });
      specsAt(it, sl.plus).forEach(function (sp) {
        if (!specs[sp.t]) { specs[sp.t] = { t: sp.t, tip: sp.tip, n: 0 }; specOrder.push(sp.t); }
        specs[sp.t].n++;
      });
    });
    // 원작 착용 보너스: 지금 고른 캐릭터가 낄 때만 (병렬 CE 가 액터를 보고 올린다). 묶음의 장비를 모두 껴야 하는 것도 있다.
    var bonuses = [], seenB = {}, who = charName(state.ch);
    worn.forEach(function (w) {
      (w.it.actorBonus || []).forEach(function (b) {
        if (seenB[b.key] || b.who.indexOf(who) < 0) return;
        if (!b.items.every(function (id) { return worn.some(function (x) { return x.it.id === id; }); })) return;
        seenB[b.key] = 1; bonuses.push(b);
        Object.keys(STAT_KO).forEach(function (k) { if (b[k]) eq[k] += b[k]; });
      });
    });
    // 세트: 같은 세트 장비를 낀 벌 수 (두 벌·세 벌은 합계, 한 벌짜리는 낀 것만으로)
    var sets = [], setSum = { hp: 0, mp: 0, atk: 0, def: 0, spi: 0, agi: 0 };
    sim.sets.forEach(function (st) {
      var n = worn.filter(function (w) { return st.items.indexOf(w.gid) >= 0 && !(w.slot === 1 && st.hand2 && st.hand2.indexOf(w.gid) < 0); }).length;   // 둘째 무기 칸의 세트 무기는 게임이 세지 않는다
      var b = st.one && n >= 1 ? st.one : st.need && n >= st.need[1] ? st.three : st.need && n >= st.need[0] ? st.two : null;
      if (!n) return;
      sets.push({ st: st, n: n, b: b });
      if (b) Object.keys(b).forEach(function (k) { setSum[k] += b[k]; });
    });
    var tot = {};
    Object.keys(eq).forEach(function (k) { tot[k] = (base[k] || 0) + eq[k] + setSum[k]; });
    // 활·화살 세트: 활 요정이 활과 화살을 함께 끼면 공격 +15%
    var bow = null;
    if (state.job === "elfbow" && sim.bowSet) {
      var hasBow = worn.some(function (w) { return sim.bowSet.bows.indexOf(w.gid) >= 0; });
      var hasArr = worn.some(function (w) { return sim.bowSet.arrows.indexOf(w.gid) >= 0; });
      if (hasBow && hasArr) { bow = Math.floor(tot.atk * sim.bowSet.pct / 100); tot.atk += bow; }
    }
    return { base: base, eq: eq, setSum: setSum, tot: tot, fxs: fxs, specs: specOrder.map(function (t) { return specs[t]; }), sets: sets, bow: bow, worn: worn, bonuses: bonuses, who: who };
  }

  // ── 그리기 ──
  function opt(v, t, sel) { return '<option value="' + esc(v) + '"' + (sel ? " selected" : "") + ">" + esc(t) + "</option>"; }
  function fxOptions(sel) {
    return '<option value="">효과 전체</option>' + ctx.FX_KINDS.map(function (g) {
      return '<optgroup label="' + g[1] + '">' + ctx.fxList(g[0]).map(function (e) { return opt("e:" + e.name, e.name, sel === "e:" + e.name); }).join("") + "</optgroup>";
    }).join("") + '<optgroup label="특성">' + ctx.spList.map(function (e) { return opt("s:" + e.key, ctx.spLabel(e), sel === "s:" + e.key); }).join("") + "</optgroup>";
  }
  function statText(it, plus) {
    var s = statsAt(it, plus);
    return STATS.filter(function (k) { return s[k[0]]; }).map(function (k) { return k[1] + s[k[0]]; }).join(" ");
  }
  function bonusText(b) {
    var t = Object.keys(STAT_KO).filter(function (k) { return b[k]; }).map(function (k) { return STAT_KO[k] + " +" + b[k]; });
    if (b.skills) t.push("기술 습득 " + b.skills.join(", "));
    return t.join(", ");
  }
  function fmt(b) { return b ? Object.keys(b).map(function (k) { return STAT_KO[k] + " +" + b[k]; }).join(", ") : ""; }
  function img(dir, id, ext) { return "assets/img/" + dir + "/" + id + (ext || ".png"); }

  function charsHtml() {
    return CHARS.map(function (c) {
      var on = c.id === state.ch;
      return '<button type="button" class="sim-ch' + (on ? " is-on" : "") + '" data-ch="' + c.id + '" data-job="' + c.job + '" aria-pressed="' + on + '" title="' + esc(c.title) + '">' +
        '<img src="' + img("face", c.id) + '" alt="" width="48" height="48"><span>' + esc(c.label) + "</span></button>";
    }).join("");
  }
  function figureHtml() {
    var job = byKey(state.job), nm = charName(state.ch);
    return '<img class="px sim-fig__img" src="' + img("sprite", state.ch, "_0.png") + '" alt="' + esc(nm || job.name) + '">' +
      '<p class="sim-fig__name pixel">' + esc(nm || job.name) + '</p><p class="dim small">' + esc(job.name) + " Lv " + state.level + "</p>";
  }
  function eqHtml() {
    var job = byKey(state.job);
    return SLOTS.map(function (sd, i) {
      var name = i === 1 && job.twoWeapon ? "무기2·방패" : i === 0 && job.twoWeapon ? "무기" : sd.name;
      if (blocked(i)) return '<div class="sim-row is-off" data-i="' + i + '"><span class="sim-row__slot pixel">' + name + '</span><span class="sim-row__item dim">양손 무기로 막힘</span></div>';
      var sl = state.slots[i], cur = sl && ctx.byId[sl.id], plus = "";
      if (cur && cur.maxPlus) {
        var po = "";
        for (var p = 0; p <= cur.maxPlus; p++) po += opt(p, "+" + p, sl.plus === p);
        plus = '<select class="sim-plus" data-i="' + i + '" aria-label="' + name + ' 강화 단계">' + po + "</select>";
      }
      return '<div class="sim-row" data-i="' + i + '"><button type="button" class="sim-row__btn" data-i="' + i + '"><span class="sim-row__slot pixel">' + name + "</span>" +
        (cur ? '<span class="sim-row__item">' + esc(cur.name) + (sl.plus ? ' <b class="gold">+' + sl.plus + "</b>" : "") + "</span>" : '<span class="sim-row__item dim">없음</span>') + "</button>" + plus + "</div>";
    }).join("");
  }
  function statsHtml(r) {
    var rows = ["hp", "mp"].concat(STATS.map(function (s) { return s[0]; })).map(function (k) {
      var ch = r.tot[k] !== r.base[k];
      return "<tr><th>" + STAT_KO[k] + '</th><td class="num dim">' + r.base[k] + '</td><td class="sim-arrow dim">→</td><td class="num' + (ch ? " is-up" : "") + '">' + r.tot[k] + "</td></tr>";
    }).join("");
    return '<table class="sim-stats"><tbody>' + rows + "</tbody></table>";
  }
  function fxLine(x) {
    return '<li class="sim-fx-row"><span class="fx ' + (ctx.FX_CLS[x.f.kind] || "") + '">◆' + (x.f.kind === "기술" ? "기술 " : "") + esc(x.f.name) + "</span> " +
      '<span class="sim-fx-row__t">' + esc(x.f.text) + '</span> <span class="dim small">' + esc(x.it.name) + "</span></li>";
  }
  function summaryHtml(r) {
    var setRows = r.sets.map(function (s) {
      var st = s.st, single = !!st.one;
      var b = s.b ? fmt(s.b) : "효과 없음";
      var label = single ? "장착" : s.n + "벌";
      return '<li><b class="pixel">' + esc(st.name) + '</b> <span class="dim">' + label + ":</span> " + esc(b) + (single ? "" : ' <span class="dim small">(' + st.need[0] + "벌 " + esc(fmt(st.two)) + " / " + st.need[1] + "벌 " + esc(fmt(st.three)) + ")</span>") + "</li>";
    });
    if (r.bow != null) setRows.push('<li><b class="pixel">' + esc(sim.bowSet.name) + '</b> <span class="dim">공격 +' + sim.bowSet.pct + "%:</span> 공격 +" + r.bow + "</li>");
    var specs = r.specs.map(function (s) {
      return '<span class="spec' + (s.tip ? "" : " spec--plain") + '"' + (s.tip ? ' title="' + esc(s.tip) + '"' : "") + ">" + esc(s.t) + (s.n > 1 ? " ×" + s.n : "") + "</span>";
    }).join("");
    var bon = r.bonuses.map(function (b) { return '<p class="sim-bonus"><b class="pixel">' + esc(r.who) + " 착용 보너스:</b> " + esc(bonusText(b)) + "</p>"; }).join("");
    return '<section class="win win--plain"><h3 class="pixel">특수 효과 <span class="dim">' + r.fxs.length + "</span></h3>" +
      bon + (r.fxs.length ? '<ul class="sim-fxs">' + r.fxs.map(fxLine).join("") + "</ul>" : bon ? "" : '<p class="dim">없음</p>') + "</section>" +
      '<div class="sim-res__grid"><section class="win win--plain"><h3 class="pixel">특성 <span class="dim">' + r.specs.length + "</span></h3>" +
      (specs ? '<span class="specs">' + specs + "</span>" : '<p class="dim">없음</p>') + "</section>" +
      '<section class="win win--plain"><h3 class="pixel">세트 <span class="dim">' + r.sets.length + "</span></h3>" +
      (setRows.length ? '<ul class="sim-sets">' + setRows.join("") + "</ul>" : '<p class="dim">없음</p>') + "</section></div>";
  }
  function drawChars() { els.chars.innerHTML = charsHtml(); els.elf.hidden = faceKey(state.job) !== "elf"; els.elfBtns[0].classList.toggle("is-on", state.job === "elf"); els.elfBtns[1].classList.toggle("is-on", state.job === "elfbow"); }
  function drawEq() { els.eq.innerHTML = eqHtml(); }
  function drawResult() {
    var r = compute();
    els.stats.innerHTML = statsHtml(r);
    els.res.innerHTML = summaryHtml(r);
  }
  function buildAll() {
    els.level.value = state.level;
    drawChars(); els.fig.innerHTML = figureHtml(); drawEq(); drawResult();
  }
  function setLevel(v) {
    var n = Math.max(1, Math.min(sim.levelMax, parseInt(v, 10) || 1));
    state.level = n; els.level.value = n;
    els.fig.innerHTML = figureHtml(); drawResult(); save();
  }
  function pickChar(id, job) {
    var keep = state.job === job ? state.slots : null;      // 같은 직업(남↔녀)이면 장비를 그대로
    var lv = state.level;
    state = freshState(job, id); state.level = lv;
    if (keep) state.slots = keep;
    buildAll(); save();
  }
  function pickJob(job) {                                     // 요정 근접↔활
    var lv = state.level, ch = state.ch;
    state = freshState(job, ch); state.level = lv;
    buildAll(); save();
  }

  // ── 장비 찾기 창 ──
  var dlg, dlgSlot = -1;
  function listHtml() {
    var i = dlgSlot, job = byKey(state.job), list = candidates(i), cur = state.slots[i];
    var show = list.slice(0, 120);
    var rows = show.map(function (it) {
      var ok = canWear(it, job), on = cur && cur.id === it.id;
      var fx = (it.effects || []).slice(0, 4).map(function (f) { return '<span class="fx ' + (ctx.FX_CLS[f.kind] || "") + '">◆' + esc(f.name) + "</span>"; }).join(" ");
      return '<li><button type="button" class="sim-pick' + (ok ? "" : " is-off") + (on ? " is-on" : "") + '" data-id="' + it.id + '"' + (ok ? "" : ' aria-disabled="true"') + '>' +
        '<span class="sim-pick__top"><b>' + esc(it.name) + "</b> " + ctx.badge(it.grade) + " " + ctx.handChip(it) + (ok ? "" : ' <span class="sim-pick__no">착용 불가</span>') + "</span>" +
        '<span class="sim-pick__st pixel">' + esc(statText(it, 0) || "능력치 없음") + (it.maxPlus ? ' <span class="dim">+' + it.maxPlus + "까지</span>" : "") + "</span>" +
        (fx ? '<span class="sim-pick__fx">' + fx + "</span>" : "") + "</button></li>";
    }).join("");
    return (list.length ? "<ul>" + rows + "</ul>" : '<p class="dim">없음</p>') + (list.length > show.length ? '<p class="dim small">' + (list.length - show.length) + "개 더. 이름으로 줄이세요.</p>" : "");
  }
  function openDlg(i) {
    dlgSlot = i; state.q[i] = ""; state.fx[i] = "";
    var job = byKey(state.job), name = i === 1 && job.twoWeapon ? "무기2·방패" : SLOTS[i].name;
    dlg.innerHTML = '<div class="map-dlg__head"><h2 class="pixel">' + name + ' 고르기</h2><button type="button" class="map-dlg__close" data-x aria-label="닫기">×</button></div>' +
      '<div class="sim-dlg__bar"><input type="search" class="sim-q" placeholder="이름" aria-label="이름 찾기"><select class="sim-fxsel" aria-label="효과로 거르기">' + fxOptions("") + "</select>" +
      '<button type="button" class="sim-reset" data-off' + (state.slots[i] ? "" : " disabled") + ">벗기</button></div>" +
      '<div class="sim-dlg__list" id="sim-list">' + listHtml() + "</div>";
    if (!dlg.open) dlg.showModal();
  }
  function redrawList() { dlg.querySelector("#sim-list").innerHTML = listHtml(); }
  function equip(id) {
    var it = ctx.byId[id], i = dlgSlot;
    if (!it || !slotAllows(i, it, byKey(state.job))) return;
    var old = state.slots[i];
    state.slots[i] = { id: it.id, plus: Math.min(old ? old.plus : 0, it.maxPlus || 0) };
    afterEquip(i);
  }
  function afterEquip(i) {
    if (i === 0 && blocked(1)) state.slots[1] = null;
    dlg.close(); drawEq(); drawResult(); save();
  }

  function mount(c, el) {
    ctx = c; root = el; sim = ctx.d.sim;
    if (!sim) { el.innerHTML = '<p class="dim">자료가 없다.</p>'; return; }
    sim.jobs.forEach(function (j) {
      if (j.key === "elfbow" || j.key === "monster") return;
      ["m", "f"].forEach(function (g) {
        var id = charOf(j.key, g), nm = charName(id);
        CHARS.push({ id: id, job: j.key, label: nm || j.name, title: (nm ? nm + " · " : "") + j.name });
      });
    });
    CHARS.push({ id: "monster", job: "monster", label: charName("monster") || "몬스터", title: "몬스터" });
    el.innerHTML = '<div class="win win--plain sim-bar"><div class="sim-chars" id="sim-chars"></div>' +
      '<div class="sim-bar__side"><label class="sim-f">Lv <input type="number" id="sim-level" min="1" max="' + sim.levelMax + '" value="1" inputmode="numeric"></label>' +
      '<span class="sim-elf" id="sim-elf" hidden><button type="button" data-job="elf">근접</button><button type="button" data-job="elfbow">활</button></span></div></div>' +
      '<div class="sim-main"><div class="win win--plain sim-fig" id="sim-fig"></div>' +
      '<div class="sim-side"><div class="win sim-eq" id="sim-eq"></div><div class="win win--plain sim-st"><h3 class="pixel">능력치 <span class="dim">기본 → 합계</span></h3><div id="sim-stats"></div></div></div></div>' +
      '<div class="sim-res" id="sim-res"></div>' +
      '<div class="sim-acts"><button type="button" class="sim-reset" id="sim-reset">처음으로</button><button type="button" class="sim-reset" id="sim-copy">링크 복사</button></div>';
    dlg = document.createElement("dialog");
    dlg.className = "map-dlg sim-dlg win";
    document.body.appendChild(dlg);
    els = { chars: el.querySelector("#sim-chars"), level: el.querySelector("#sim-level"), fig: el.querySelector("#sim-fig"), eq: el.querySelector("#sim-eq"),
      stats: el.querySelector("#sim-stats"), res: el.querySelector("#sim-res"), elf: el.querySelector("#sim-elf"), elfBtns: el.querySelectorAll("#sim-elf button") };
    if (!state) state = freshState();
    buildAll();
    els.chars.addEventListener("click", function (e) {
      var b = e.target.closest(".sim-ch");
      if (b) pickChar(b.dataset.ch, b.dataset.job === "elf" && state.job === "elfbow" ? "elfbow" : b.dataset.job);
    });
    els.elf.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b && b.dataset.job !== state.job) pickJob(b.dataset.job); });
    els.level.addEventListener("input", function () { if (els.level.value !== "") setLevel(els.level.value); });
    els.level.addEventListener("change", function () { setLevel(els.level.value); });
    el.querySelector("#sim-reset").addEventListener("click", function () { var lv = state.level; state = freshState(state.job, state.ch); state.level = lv; buildAll(); ctx.setHash("sim"); });
    el.querySelector("#sim-copy").addEventListener("click", function () {
      var b = this, url = location.href;
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { b.textContent = "복사됨"; setTimeout(function () { b.textContent = "링크 복사"; }, 1500); });
    });
    els.eq.addEventListener("click", function (e) {
      var b = e.target.closest(".sim-row__btn");
      if (b) openDlg(+b.dataset.i);
    });
    els.eq.addEventListener("change", function (e) {
      var t = e.target;
      if (t.classList.contains("sim-plus")) { var i = +t.closest(".sim-row").dataset.i; state.slots[i].plus = +t.value; drawEq(); drawResult(); save(); }
    });
    dlg.addEventListener("click", function (e) {
      var t = e.target;
      if (t === dlg || t.closest("[data-x]")) { dlg.close(); return; }
      if (t.closest("[data-off]")) { state.slots[dlgSlot] = null; afterEquip(dlgSlot); return; }
      var p = t.closest(".sim-pick");
      if (p && !p.classList.contains("is-off")) equip(+p.dataset.id);
    });
    dlg.addEventListener("input", function (e) {
      if (e.target.classList.contains("sim-q")) {
        var t = e.target; state.q[dlgSlot] = t.value; clearTimeout(t._tm); t._tm = setTimeout(redrawList, 150);
      }
    });
    dlg.addEventListener("change", function (e) {
      if (e.target.classList.contains("sim-fxsel")) { state.fx[dlgSlot] = e.target.value; redrawList(); }
    });
    if (pendingHash != null) { fromHash(pendingHash); pendingHash = null; }
  }

  var pendingHash = null;
  window.ItemSim = {
    mount: mount,
    fromHash: function (h) {
      if (!sim || !els.eq) { pendingHash = h; return; }
      fromHash(h);
    },
    shown: function () { if (state && els.eq) save(); }
  };
})();

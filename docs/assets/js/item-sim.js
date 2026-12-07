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
  function candidates(idx) {
    var job = byKey(state.job), q = (state.q[idx] || "").trim().toLowerCase(), fx = state.fx[idx] || "";
    return allEquip().filter(function (it) {
      if (!slotAllows(idx, it, job)) return false;
      if (q && it.name.toLowerCase().indexOf(q) < 0) return false;
      if (fx && !(fx.charAt(0) === "e" ? (it.effects || []).some(function (f) { return f.name === fx.slice(2); }) :
        (it.specs || []).some(function (sp) { return ctx.specKey(sp.t) === fx.slice(2); }))) return false;
      return true;
    });
  }

  // ── 상태 ↔ 해시: sim=직업,레벨,칸5개(id:강화) ──
  function toHash() {
    return "sim=" + [state.job, state.level].concat(state.slots.map(function (s) { return s ? s.id + ":" + s.plus : ""; })).join(",");
  }
  function fromHash(h) {
    if (!sim) return;
    var p = h.split(",");
    var job = byKey(p[0]) ? p[0] : sim.jobs[0].key;
    state = freshState(job);
    var lv = parseInt(p[1], 10);
    if (lv >= 1 && lv <= sim.levelMax) state.level = lv;
    for (var i = 0; i < SLOTS.length; i++) {
      var m = /^(\d+):(\d+)$/.exec(p[2 + i] || "");
      if (!m) continue;
      var it = ctx.byId[+m[1]];
      if (it && slotAllows(i, it, byKey(job)) && +m[2] <= (it.maxPlus || 0)) state.slots[i] = { id: it.id, plus: +m[2] };
    }
    if (blocked(1)) state.slots[1] = null;
    if (els.job) buildAll();
  }
  function freshState(job) {
    return { job: job || sim.jobs[0].key, level: 1, slots: [null, null, null, null, null], q: ["", "", "", "", ""], fx: ["", "", "", "", ""] };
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
      fxAt(it, sl.plus).forEach(function (f) { fxs.push({ f: f, it: it }); });
      specsAt(it, sl.plus).forEach(function (sp) {
        if (!specs[sp.t]) { specs[sp.t] = { t: sp.t, tip: sp.tip, n: 0 }; specOrder.push(sp.t); }
        specs[sp.t].n++;
      });
    });
    // 세트: 같은 세트 장비를 낀 벌 수 (두 벌·세 벌은 합계, 한 벌짜리는 낀 것만으로)
    var sets = [], setSum = { hp: 0, mp: 0, atk: 0, def: 0, spi: 0, agi: 0 };
    sim.sets.forEach(function (st) {
      var n = worn.filter(function (w) { return st.items.indexOf(w.gid) >= 0; }).length;
      var b = st.one && n >= 1 ? st.one : n >= 3 && st.three ? st.three : n >= 2 && st.two ? st.two : null;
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
    return { base: base, eq: eq, setSum: setSum, tot: tot, fxs: fxs, specs: specOrder.map(function (t) { return specs[t]; }), sets: sets, bow: bow, worn: worn };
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
    var t = STATS.filter(function (k) { return s[k[0]]; }).map(function (k) { return k[1] + s[k[0]]; }).join(" ");
    return t;
  }
  function slotHtml(i) {
    var sl = state.slots[i], sd = SLOTS[i], job = byKey(state.job);
    var name = i === 1 && job.twoWeapon ? "방패·무기" : sd.name;
    if (blocked(i)) return '<div class="sim-slot win win--plain is-off" data-i="' + i + '"><h3 class="pixel">' + name + '</h3><p class="dim">양손 무기로 막힘</p></div>';
    var list = candidates(i), cur = sl && ctx.byId[sl.id];
    var shown = list.slice(0, 300);
    if (cur && shown.indexOf(cur) < 0) shown.unshift(cur);
    var opts = '<option value="">비움</option>' + shown.map(function (it) { return opt(it.id, it.name + "  " + statText(it, 0), cur && cur.id === it.id); }).join("");
    var plusSel = "";
    if (cur && cur.maxPlus) {
      var po = "";
      for (var p = 0; p <= cur.maxPlus; p++) po += opt(p, "+" + p, sl.plus === p);
      plusSel = '<select class="sim-plus" data-i="' + i + '" aria-label="강화 단계">' + po + "</select>";
    }
    var sum = cur ? '<p class="sim-slot__sum">' + ctx.badge(cur.grade) + " " + ctx.handChip(cur) + ' <b class="pixel">' + esc(statText(cur, sl.plus) || "능력치 없음") + "</b></p>" : "";
    return '<div class="sim-slot win win--plain" data-i="' + i + '"><h3 class="pixel">' + name + ' <span class="dim">' + list.length + "</span></h3>" +
      '<div class="sim-slot__pick"><input type="search" class="sim-q" data-i="' + i + '" value="' + esc(state.q[i]) + '" placeholder="이름" aria-label="' + name + ' 찾기">' +
      '<select class="sim-fx" data-i="' + i + '" aria-label="' + name + ' 효과로 거르기">' + fxOptions(state.fx[i]) + "</select></div>" +
      '<div class="sim-slot__pick"><select class="sim-item" data-i="' + i + '" aria-label="' + name + '">' + opts + "</select>" + plusSel + "</div>" + sum +
      (cur ? '<button type="button" class="item-name sim-open" data-item="' + cur.id + '">자세히</button>' : "") + "</div>";
  }
  function fxLine(x) {
    return '<li class="sim-fx-row"><span class="fx ' + (ctx.FX_CLS[x.f.kind] || "") + '">◆' + (x.f.kind === "기술" ? "기술 " : "") + esc(x.f.name) + "</span> " +
      '<span class="sim-fx-row__t">' + esc(x.f.text) + '</span> <span class="dim small">' + esc(x.it.name) + "</span></li>";
  }
  function resultHtml() {
    var r = compute(), rows = "";
    rows += '<tr><th></th><th class="num">기본</th><th class="num">장비</th><th class="num">합계</th></tr>';
    ["hp", "mp"].concat(STATS.map(function (s) { return s[0]; })).forEach(function (k) {
      var extra = r.eq[k] + r.setSum[k] + (k === "atk" && r.bow ? r.bow : 0);
      rows += "<tr><th>" + STAT_KO[k] + '</th><td class="num">' + r.base[k] + '</td><td class="num">' + (extra ? (extra > 0 ? "+" : "") + extra : "–") + '</td><td class="num"><b>' + r.tot[k] + "</b></td></tr>";
    });
    var setRows = r.sets.map(function (s) {
      var st = s.st, single = !!st.one;
      var b = s.b ? Object.keys(s.b).map(function (k) { return STAT_KO[k] + " +" + s.b[k]; }).join(", ") : "효과 없음";
      var label = single ? "장착" : s.n + "벌";
      return '<li><b class="pixel">' + esc(st.name) + '</b> <span class="dim">' + label + ":</span> " + esc(b) + (single ? "" : ' <span class="dim small">(2벌 ' + esc(fmt(st.two)) + " / 3벌 " + esc(fmt(st.three)) + ")</span>") + "</li>";
    });
    if (r.bow != null) setRows.push("<li><b class=\"pixel\">" + esc(sim.bowSet.name) + '</b> <span class="dim">공격 +' + sim.bowSet.pct + "%:</span> 공격 +" + r.bow + "</li>");
    var specs = r.specs.map(function (s) {
      return '<span class="spec' + (s.tip ? "" : " spec--plain") + '"' + (s.tip ? ' title="' + esc(s.tip) + '"' : "") + ">" + esc(s.t) + (s.n > 1 ? " ×" + s.n : "") + "</span>";
    }).join("");
    return '<div class="sim-res__grid">' +
      '<section class="win win--plain"><h3 class="pixel">능력치</h3><table class="table sim-stats"><tbody>' + rows + "</tbody></table></section>" +
      '<section class="win win--plain"><h3 class="pixel">세트 <span class="dim">' + r.sets.length + "</span></h3>" +
      (setRows.length ? '<ul class="sim-sets">' + setRows.join("") + "</ul>" : '<p class="dim">없음</p>') + "</section></div>" +
      '<section class="win win--plain"><h3 class="pixel">특수 효과 <span class="dim">' + r.fxs.length + "</span></h3>" +
      (r.fxs.length ? '<ul class="sim-fxs">' + r.fxs.map(fxLine).join("") + "</ul>" : '<p class="dim">없음</p>') + "</section>" +
      '<section class="win win--plain"><h3 class="pixel">특성 <span class="dim">' + r.specs.length + "</span></h3>" +
      (specs ? '<span class="specs">' + specs + "</span>" : '<p class="dim">없음</p>') + "</section>";
  }
  function fmt(b) { return b ? Object.keys(b).map(function (k) { return STAT_KO[k] + " +" + b[k]; }).join(", ") : ""; }

  function buildAll() {
    els.job.innerHTML = sim.jobs.map(function (j) { return opt(j.key, j.name, j.key === state.job); }).join("");
    els.level.value = state.level;
    els.lvRange.value = state.level;
    drawSlots(); drawResult();
  }
  function drawSlots() { els.slots.innerHTML = SLOTS.map(function (s, i) { return slotHtml(i); }).join(""); }
  function drawResult() { els.res.innerHTML = resultHtml(); }
  function redrawSlot(i) {
    var d = document.createElement("div");
    d.innerHTML = slotHtml(i);
    var old = els.slots.querySelector('.sim-slot[data-i="' + i + '"]');
    old.parentNode.replaceChild(d.firstChild, old);
  }

  function setLevel(v) {
    var n = Math.max(1, Math.min(sim.levelMax, parseInt(v, 10) || 1));
    state.level = n; els.level.value = n; els.lvRange.value = n;
    drawResult(); save();
  }

  function mount(c, el) {
    ctx = c; root = el; sim = ctx.d.sim;
    if (!sim) { el.innerHTML = '<p class="dim">자료가 없다.</p>'; return; }
    el.innerHTML = '<div class="win win--plain sim-bar">' +
      '<label class="sim-f">직업 <select id="sim-job"></select></label>' +
      '<label class="sim-f">레벨 <input type="number" id="sim-level" min="1" max="' + sim.levelMax + '" value="1" inputmode="numeric"></label>' +
      '<input type="range" id="sim-lv" min="1" max="' + sim.levelMax + '" value="1" aria-label="레벨">' +
      '<button type="button" class="sim-reset" id="sim-reset">처음으로</button>' +
      '<button type="button" class="sim-reset" id="sim-copy">링크 복사</button></div>' +
      '<div class="sim-slots" id="sim-slots"></div><div class="sim-res" id="sim-res"></div>';
    els = { job: el.querySelector("#sim-job"), level: el.querySelector("#sim-level"), lvRange: el.querySelector("#sim-lv"), slots: el.querySelector("#sim-slots"), res: el.querySelector("#sim-res") };
    if (!state) state = freshState();
    buildAll();
    els.job.addEventListener("change", function () {
      var lv = state.level;
      state = freshState(els.job.value); state.level = lv;
      buildAll(); save();
    });
    els.level.addEventListener("input", function () { if (els.level.value !== "") setLevel(els.level.value); });
    els.level.addEventListener("change", function () { setLevel(els.level.value); });
    els.lvRange.addEventListener("input", function () { setLevel(els.lvRange.value); });
    el.querySelector("#sim-reset").addEventListener("click", function () { state = freshState(state.job); buildAll(); ctx.setHash("sim"); });
    el.querySelector("#sim-copy").addEventListener("click", function () {
      var b = this, url = location.href;
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { b.textContent = "복사됨"; setTimeout(function () { b.textContent = "링크 복사"; }, 1500); });
    });
    els.slots.addEventListener("input", function (e) {
      var t = e.target, i = +t.dataset.i;
      if (t.classList.contains("sim-q")) {
        state.q[i] = t.value;
        clearTimeout(t._tm);
        t._tm = setTimeout(function () { redrawSlot(i); var q = els.slots.querySelector('.sim-q[data-i="' + i + '"]'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 160);
      }
    });
    els.slots.addEventListener("change", function (e) {
      var t = e.target, i = +t.dataset.i;
      if (t.classList.contains("sim-fx")) { state.fx[i] = t.value; redrawSlot(i); return; }
      if (t.classList.contains("sim-item")) {
        var it = t.value ? ctx.byId[+t.value] : null;
        state.slots[i] = it ? { id: it.id, plus: Math.min(state.slots[i] ? state.slots[i].plus : 0, it.maxPlus || 0) } : null;
        if (i === 0 && blocked(1)) state.slots[1] = null;
        if (i === 0) { redrawSlot(0); redrawSlot(1); } else redrawSlot(i);
        drawResult(); save(); return;
      }
      if (t.classList.contains("sim-plus")) { state.slots[i].plus = +t.value; redrawSlot(i); drawResult(); save(); }
    });
    els.slots.addEventListener("click", function (e) {
      var b = e.target.closest(".sim-open");
      if (b) ctx.openItem(+b.dataset.item);
    });
    if (pendingHash != null) { fromHash(pendingHash); pendingHash = null; }
  }

  var pendingHash = null;
  window.ItemSim = {
    mount: mount,
    fromHash: function (h) {
      if (!sim) { pendingHash = h; return; }
      fromHash(h);
    },
    shown: function () { if (state && els.job) save(); }
  };
})();

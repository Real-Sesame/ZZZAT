// 자동 편성 엔진 — 화면과 분리된 순수 함수.
// 점수 수치는 src/data/builder-rules.json에서 읽으므로, 수치를 바꿔도 이 파일은 고칠 필요가 없다.

const ROLE = { attack: 'dps', anomaly: 'dps', rupture: 'dps', armorer: 'dps', stun: 'stun', support: 'support', defense: 'support' };
export const roleOf = u => ROLE[u.spec] || 'support';

const phaseNum = v => { const m = String(v || '').match(/(\d+)\.(\d+)(?:\.(\d+))?/); return m ? +m[1] * 10000 + +m[2] * 100 + +(m[3] || 0) : 0; };
const verNum = v => { const m = String(v || '').match(/(\d+)\.(\d+)/); return m ? +m[1] + +m[2] / 10 : 0; };
export function power(u, P) {
  if (u.tier && P.tier[u.tier] != null) return P.tier[u.tier];
  let s = u.rank === 'S' ? P.rankS : P.rankA;
  const v = verNum(u.ver);
  for (const [g, b] of P.gen) if (v >= verNum(g)) { s += b; break; }
  return s;
}

// 추가 능력 발동 여부와 발동시켜 준 동료
export function abilityState(u, team) {
  const s = u.syn || {};
  const by = [];
  for (const t of team) {
    if (t.id === u.id) continue;
    const why = [];
    if (s.attr && t.attr === u.attr) why.push('attr');
    if (s.faction && u.faction !== 'unknown' && t.faction === u.faction) why.push('faction');
    if ((s.specs || []).includes(t.spec)) why.push('spec');
    if (s.parry && t.parry) why.push('parry');
    if (why.length) by.push({ id: t.id, why });
  }
  return { on: by.length > 0, by };
}

function pickMain(team, fixedMain, P) {
  if (fixedMain) { const f = team.find(u => u.id === fixedMain); if (f) return f; }
  const dps = team.filter(u => roleOf(u) === 'dps');
  const pool = dps.length ? dps : team.filter(u => roleOf(u) === 'stun');
  if (!pool.length) return null;
  return pool.slice().sort((a, b) => power(b, P) - power(a, P) || (b.rank === 'S') - (a.rank === 'S'))[0];
}


// ---- 실전 데이터 · 돌파 · 엔진 반영: 추정 점수(h)와 실전 통계를 '기대 점수(이 방 상위 조합 = 100)' 하나로 합침 ----
// team: 에이전트 객체 3개(첫 번째가 메인), d: 이 방 실전 통계, o: 전체(최신) 인기 통계
// ctx.mult: {gid: 배율} — 돌파 · 엔진 보정(1 = 평균 유저), ctx.newest: 이 방 과거 기록 중 최신 버전(숫자)
export const teamKey = gids => { const [a, b, c] = gids.slice().sort((x, y) => x - y); return a * 1e8 + b * 1e4 + c; };
export function combine(h, team, d, o, ctx, D) {
  const mult = ctx.mult || {};
  let m = 1;
  team.forEach((u, i) => { const f = mult[u.gid] || 1; m *= 1 + (i === 0 ? D.wMain : D.wSub) * (f - 1); });
  const pop = x => Math.min(D.popMax, D.popK * Math.log(1 + (x || 0)));
  const est = Math.max(0, h) / D.heurScale * D.heurCap;
  const blend = (base, x) => { const trust = Math.min(1, Math.max(x.app || 0, x.app1 || 0) / D.trustApp); return [trust * base + (1 - trust) * Math.max(est, base * D.lowSampleFloor), trust]; };
  if (d) {
    let rel = d.rel || d.rel1;
    // 이 방 기록이 최신 기간보다 오래됐으면 최신 전체 통계와 섞음(메타 변화 반영). 최신 통계에 없으면 지금은 거의 안 쓰는 조합
    if (ctx.stale) rel = o ? (1 - D.staleBlend) * rel + D.staleBlend * (o.rel || o.rel1) : rel * D.staleMissing;
    const [v, trust] = blend(100 * rel * (D.confBase + (1 - D.confBase) * (d.conf ?? 1)) + pop(d.app), d);
    return { score: Math.round(v * m + D.tiebreak * h), src: 'stage', mult: m, trust };
  }
  if (o && !d) {
    // 이 방 과거 기록이 이 에이전트 출시 전 기간뿐이면(그때는 쓸 수 없던 조합) 최신 전체 통계를 거의 그대로 믿음
    const isNew = ctx.newest > 0 && team.some(u => verNum(u.ver) > ctx.newest);
    const rel = o.rel || o.rel1;
    // 전체 통계는 이 방 버프를 모르므로, 메인 특성이 이 방 버프 대상이 아니면 조금 깎음
    const fs = ((ctx.stage || {}).favor || {}).specs || [];
    const fit = fs.length && !fs.includes(team[0].spec) ? D.offBuff : 1;
    const [v, trust] = blend((100 * rel * (isNew ? D.overallNew : D.overallFactor) + (isNew ? pop(o.app) : pop(o.app) / 2)) * fit, o);
    return { score: Math.round(v * m + D.tiebreak * h), src: 'overall', mult: m, trust, isNew };
  }
  return { score: Math.round(est * m), src: 'heur', mult: m };
}

// 이번 기간 커뮤니티 추천: 실전 통계가 아직 없는 신규 조합도 위로 오도록 하한(floor)을 두고 소폭 가점
export const pickScore = (sc, tier, P) => Math.round(Math.max(sc, tier === 'best' ? P.bestFloor : P.altFloor) + (tier === 'best' ? P.best : P.alt));

// 화면용 배치: 1번 메인, 2번 격파, 그다음 딜러, 방어, 지원 순
const SLOT = { stun: 0, attack: 1, anomaly: 1, rupture: 1, armorer: 1, defense: 2, support: 3 };
export const arrange = (main, others) => [main, ...others.slice().sort((a, b) => (SLOT[a.spec] ?? 2) - (SLOT[b.spec] ?? 2))];

// team: 에이전트 3명. ctx: { rules, stage: {weak, resist, favor, avoid}, presets, fixedMain, data, overall, dupes }
export function scoreTeam(team, ctx) {
  const { rules, stage = {}, presets = [], fixedMain } = ctx;
  const S = rules.scoring;
  const main = pickMain(team, fixedMain, S.power);
  if (!main) return null;
  const allies = team.filter(u => u !== main);
  const reasons = [];
  let score = 0;
  const add = (v, t, k, x) => { score += v; if (k) reasons.push({ t, k, v: x }); };

  // 1) 구성
  const C = S.composition;
  const dps = team.filter(u => roleOf(u) === 'dps');
  const stun = team.filter(u => roleOf(u) === 'stun').length;
  const sup = team.filter(u => roleOf(u) === 'support').length;
  const anom = team.filter(u => u.spec === 'anomaly');
  let archetype = '';
  if (dps.length === 0) add(C.noDps, 'bad', 'noDps');
  else if (dps.length >= 3) {
    // 이상 3명(속성 2종 이상)은 무질서를 계속 돌리는 정식 조합(예: 레미엘 · 피닉스 · 벨리나)
    if (anom.length === 3 && new Set(anom.map(u => u.attr)).size >= 2) { add(C.disorder, 'good', 'anomTrio'); archetype = 'disorder'; }
    else add(C.threeDps, 'bad', 'threeDps');
  }
  else if (dps.length === 2) {
    if (anom.length === 2) {
      if (anom[0].attr !== anom[1].attr) { add(C.disorder, 'good', 'disorder'); archetype = 'disorder'; }
      else { add(C.sameAttrAnomaly, 'warn', 'sameAnom'); archetype = 'anomaly'; }
    } else if (dps.some(u => (u.syn?.specs || []).includes('attack') && u.spec === 'attack') && dps.every(u => u.spec === 'attack')) {
      add(C.doubleAttackWanted, 'good', 'dblAtk'); archetype = 'double';
    } else add(C.twoDps, 'bad', 'twoDps');
    if (stun + sup === 0) add(C.noSupportRole, 'bad', 'noSup');
  } else {
    if (stun === 1 && sup === 1) { add(C.stunTeam, 'good', 'stunTeam'); archetype = 'stun'; }
    else if (sup === 2) { add(C.hyper, 'good', 'hyper'); archetype = 'hyper'; }
    else if (stun === 2) { add(C.doubleStun, 'warn', 'dblStun'); archetype = 'dblstun'; }
  }
  if (roleOf(main) !== 'dps') add(-12, 'bad', 'stunMain');

  // 2) 추가 능력
  const A = S.ability;
  const abil = {};
  for (const u of team) {
    const st = abilityState(u, team);
    abil[u.id] = st;
    if (u === main) add(st.on ? A.mainOn : A.mainOff, st.on ? 'good' : 'bad', st.on ? 'aaMainOn' : 'aaMainOff', u.id);
    else score += st.on ? A.subOn : A.subOff;
  }
  const off = team.filter(u => u !== main && !abil[u.id].on);
  if (off.length) reasons.push({ t: 'warn', k: 'aaSubOff', v: off.map(u => u.id) });

  // 3) 약점 · 저항
  const G = S.stage;
  const weak = stage.weak || [], resist = stage.resist || [];
  const second = archetype === 'disorder' || archetype === 'anomaly' || archetype === 'double' ? allies.find(u => roleOf(u) === 'dps') : null;
  const hit = (u, wW, wR, tag) => {
    if (weak.includes(u.attr)) add(wW, 'good', tag ? 'weak' : '', u.attr);
    if (resist.includes(u.attr)) add(wR, 'bad', tag ? 'resist' : '', u.attr);
  };
  hit(main, G.mainWeak, G.mainResist, true);
  if (second) hit(second, Math.round(G.mainWeak / 2), Math.round(G.mainResist / 2), true);
  for (const u of allies) if (u !== second) hit(u, G.subWeak, G.subResist, false);

  // 4) 콘텐츠 버프
  const B = S.buff;
  const fav = stage.favor || {}, avoid = stage.avoid || {};
  if ((fav.specs || []).includes(main.spec)) add(B.mainSpec, 'good', 'favSpec', main.spec);
  if ((fav.attrs || []).includes(main.attr)) add(B.mainAttr, 'good', 'favAttr', main.attr);
  for (const u of allies) if ((fav.specs || []).includes(u.spec) && roleOf(u) === 'dps') score += B.subSpec;
  if ((avoid.specs || []).includes(main.spec)) add(B.avoidMain, 'bad', 'avoid', main.spec);

  // 5) 전투력 추정
  const P = S.power;
  for (const u of team) score += Math.round(power(u, P) * (u === main ? P.mainWeight : 1));

  // 6) 추천 편성과 일치
  const ids = team.map(u => u.id).sort().join();
  for (const p of presets) {
    const variants = [p.members, ...(p.swaps || []).map(s => p.members.map(x => (x === s.out ? s.in : x)))];
    if (variants.some(v => v.slice().sort().join() === ids)) { add(S.presetMatch, 'good', 'preset', p.name); break; }
  }

  const ord = arrange(main, allies);
  const k = teamKey(ord.map(u => u.gid));
  const d = ctx.data ? ctx.data.get(k) : null;
  const o = ctx.overall ? ctx.overall.get(k) : null;
  const c = combine(score, ord, d || null, o || null, ctx, S.data);
  const pk = ctx.picks ? ctx.picks.get(k) : null;
  if (pk) { c.score = pickScore(c.score, pk, S.picks); reasons.unshift({ t: 'good', k: pk === 'best' ? 'pickBest' : 'pickAlt' }); }
  if (c.src === 'stage') reasons.unshift({ t: c.trust >= 0.5 ? 'good' : 'warn', k: c.trust >= 0.5 ? 'data' : 'dataLow', v: d });
  else if (c.src === 'overall') reasons.unshift({ t: c.isNew ? 'good' : 'warn', k: c.isNew ? 'dataNew' : 'dataAll', v: o });
  else reasons.unshift({ t: 'warn', k: 'noData' });
  if (c.src === 'stage' && ctx.stale) reasons.push({ t: o ? 'good' : 'warn', k: o ? 'staleMix' : 'staleGone', v: o });
  if (Math.abs(c.mult - 1) >= 0.01) reasons.push({ t: c.mult > 1 ? 'good' : 'bad', k: 'mult', v: c.mult });
  return { team: ord, main, score: c.score, heur: score, src: c.src, stat: d || o || null, mult: c.mult, reasons, abil, archetype };
}

// ---- 빠른 채점: 전체 조합(수만 개)을 숫자로만 채점하고, 상위 후보만 scoreTeam으로 자세히 다시 계산 ----
const ROLE_N = { dps: 0, stun: 1, support: 2 };
export function prepare(list, rules, presets) {
  const P = rules.scoring.power;
  const n = list.length;
  const role = new Int8Array(n), pow = new Float64Array(n), isS = new Int8Array(n), anom = new Int8Array(n), atk = new Int8Array(n), wantAtk = new Int8Array(n);
  const act = new Uint8Array(n * n);
  list.forEach((u, i) => {
    role[i] = ROLE_N[roleOf(u)]; pow[i] = power(u, P); isS[i] = u.rank === 'S' ? 1 : 0;
    anom[i] = u.spec === 'anomaly' ? 1 : 0; atk[i] = u.spec === 'attack' ? 1 : 0;
    wantAtk[i] = (u.syn?.specs || []).includes('attack') ? 1 : 0;
    list.forEach((t, j) => { if (i !== j) act[i * n + j] = abilityState(u, [u, t]).on ? 1 : 0; });
  });
  const preset = new Set();
  const pos = Object.fromEntries(list.map((u, i) => [u.id, i]));
  for (const p of presets) {
    const variants = [p.members, ...(p.swaps || []).map(s => p.members.map(x => (x === s.out ? s.in : x)))];
    for (const v of variants) if (v.every(x => x in pos)) preset.add(v.map(x => pos[x]).sort((a, b) => a - b).join());
  }
  const gid = list.map(u => u.gid);
  return { list, n, role, pow, isS, anom, atk, wantAtk, act, preset, pos, gid };
}

// 반환: 점수(숫자) 또는 null. scoreTeam과 같은 규칙.
export function fastScore(X, t, ctx) {
  const { list, role, pow, isS, anom, atk, wantAtk, act, n } = X;
  const S = ctx.rules.scoring, C = S.composition, A = S.ability, G = S.stage, B = S.buff, P = S.power;
  const fm = ctx.fixedIdx;
  let main = -1;
  if (fm >= 0 && (t[0] === fm || t[1] === fm || t[2] === fm)) main = fm;
  let nd = 0, ns = 0, np = 0;
  for (let k = 0; k < 3; k++) { const r = role[t[k]]; if (r === 0) nd++; else if (r === 1) ns++; else np++; }
  if (main < 0) {
    const want = nd ? 0 : 1;
    let bp = -1e9;
    for (let k = 0; k < 3; k++) { const i = t[k]; if (role[i] !== want) continue; const v = pow[i] * 2 + isS[i]; if (v > bp) { bp = v; main = i; } }
    if (main < 0) return null;
  }
  let score = 0, arch = 0; // 1 disorder/anomaly/double (second dps counts)
  if (nd === 0) score += C.noDps;
  else if (nd >= 3) {
    if (anom[t[0]] && anom[t[1]] && anom[t[2]] && !(list[t[0]].attr === list[t[1]].attr && list[t[1]].attr === list[t[2]].attr)) { score += C.disorder; arch = 1; }
    else score += C.threeDps;
  }
  else if (nd === 2) {
    let a1 = -1, a2 = -1, allAtk = true, anyWant = false;
    for (let k = 0; k < 3; k++) { const i = t[k]; if (role[i] !== 0) continue; if (anom[i]) { if (a1 < 0) a1 = i; else a2 = i; } if (!atk[i]) allAtk = false; else if (wantAtk[i]) anyWant = true; }
    if (a2 >= 0) { score += list[a1].attr !== list[a2].attr ? C.disorder : C.sameAttrAnomaly; arch = 1; }
    else if (allAtk && anyWant) { score += C.doubleAttackWanted; arch = 1; }
    else score += C.twoDps;
    if (ns + np === 0) score += C.noSupportRole;
  } else {
    if (ns === 1 && np === 1) score += C.stunTeam;
    else if (np === 2) score += C.hyper;
    else if (ns === 2) score += C.doubleStun;
  }
  if (role[main] !== 0) score += -12;
  for (let k = 0; k < 3; k++) {
    const i = t[k], o1 = t[(k + 1) % 3], o2 = t[(k + 2) % 3];
    const on = act[i * n + o1] || act[i * n + o2];
    score += i === main ? (on ? A.mainOn : A.mainOff) : (on ? A.subOn : A.subOff);
  }
  const st = ctx.stage || {}, weak = st.weak || [], resist = st.resist || [];
  let second = -1;
  if (arch) for (let k = 0; k < 3; k++) if (t[k] !== main && role[t[k]] === 0) { second = t[k]; break; }
  for (let k = 0; k < 3; k++) {
    const i = t[k], at = list[i].attr;
    const w = i === main ? G.mainWeak : i === second ? Math.round(G.mainWeak / 2) : G.subWeak;
    const r = i === main ? G.mainResist : i === second ? Math.round(G.mainResist / 2) : G.subResist;
    if (weak.includes(at)) score += w;
    if (resist.includes(at)) score += r;
  }
  const fav = st.favor || {}, avoid = st.avoid || {}, fs = fav.specs || [], fa = fav.attrs || [];
  const mu = list[main];
  if (fs.includes(mu.spec)) score += B.mainSpec;
  if (fa.includes(mu.attr)) score += B.mainAttr;
  for (let k = 0; k < 3; k++) { const i = t[k]; if (i !== main && role[i] === 0 && fs.includes(list[i].spec)) score += B.subSpec; }
  if ((avoid.specs || []).includes(mu.spec)) score += B.avoidMain;
  for (let k = 0; k < 3; k++) { const i = t[k]; score += Math.round(pow[i] * (i === main ? P.mainWeight : 1)); }
  const key = t.slice().sort((a, b) => a - b).join();
  if (X.preset.has(key)) score += S.presetMatch;
  // 메인을 맨 앞으로 놓고 실전 데이터 · 돌파 반영
  const ord = arrange(list[main], t.filter(i => i !== main).map(i => list[i]));
  const k = teamKey(ord.map(u => u.gid));
  const d = ctx.data ? ctx.data.get(k) : null;
  const o = ctx.overall ? ctx.overall.get(k) : null;
  const pk = ctx.picks ? ctx.picks.get(k) : null;
  const sc = combine(score, ord, d || null, o || null, ctx, S.data).score;
  return pk ? pickScore(sc, pk, S.picks) : sc;
}

// opts: { parties, stages[], fixedMains[], pinned[] (id 배열 또는 null) }
export function buildParties(data, ownedIds, opts = {}) {
  const { rules, characters, teams } = data;
  const all = characters.list;
  const byId = Object.fromEntries(all.map(c => [c.id, c]));
  const owned = new Set(ownedIds);
  const N = Math.max(1, Math.min(rules.maxParties, opts.parties || 1));
  const size = rules.partySize;
  const toMap = list => { const m = new Map(); for (const t of list || []) if (t.ids && t.ids.length === 3) m.set(teamKey(t.ids), t); return m; };
  const dataMaps = (opts.usageStages || []).map(toMap);
  const overallMap = toMap(opts.usageOverall);
  const byIdG = Object.fromEntries(all.map(c => [c.id, c.gid]));
  const pickMaps = (opts.picks || []).map(st => { const m = new Map(); if (!st) return m; for (const tier of ['alt', 'best']) for (const ids of st[tier] || []) { const g = ids.map(x => byIdG[x]); if (g.every(Boolean)) m.set(teamKey(g), tier); } return m; });
  const ctxOf = i => ({ rules, stage: (opts.stages || [])[i] || {}, presets: teams.list, fixedMain: (opts.fixedMains || [])[i] || '', data: dataMaps[i] || null, overall: overallMap, picks: pickMaps[i] || null, mult: opts.mult || {}, newest: verNum((opts.stageNewest || [])[i] || ''), stale: phaseNum((opts.stageNewest || [])[i]) > 0 && phaseNum(opts.overallNewest) > phaseNum((opts.stageNewest || [])[i]) });

  const parties = Array(N).fill(null);
  const used = new Set();
  for (let i = 0; i < N; i++) {
    const pin = (opts.pinned || [])[i];
    if (!pin || pin.length !== size) continue;
    const team = pin.map(id => byId[id]).filter(c => c && owned.has(c.id) && !used.has(c.id));
    if (team.length !== size) continue;
    const ctx = ctxOf(i);
    const r = scoreTeam(team, { ...ctx, fixedMain: team.some(u => u.id === ctx.fixedMain) ? ctx.fixedMain : '' }) || scoreTeam(team, { ...ctx, fixedMain: pin[0] });
    if (!r) continue;
    r.pinned = true;
    parties[i] = r; team.forEach(u => used.add(u.id));
  }

  const X = data._prep && data._prep.list === all ? data._prep : (data._prep = prepare(all, rules, teams.list));
  const poolIdx = [];
  all.forEach((c, i) => { if (owned.has(c.id) && !used.has(c.id)) poolIdx.push(i); });
  const open = parties.map((p, i) => (p ? -1 : i)).filter(i => i >= 0);
  const K = open.length >= 3 ? 60 : open.length === 2 ? 150 : 400;
  const ranked = {};
  let total = 0;
  for (const i of open) {
    const ctx = ctxOf(i);
    ctx.fixedIdx = ctx.fixedMain && ctx.fixedMain in X.pos ? X.pos[ctx.fixedMain] : -1;
    const keep = []; let floor = -Infinity;
    const m = poolIdx.length, t = [0, 0, 0];
    for (let a = 0; a < m; a++) for (let b = a + 1; b < m; b++) for (let c = b + 1; c < m; c++) {
      t[0] = poolIdx[a]; t[1] = poolIdx[b]; t[2] = poolIdx[c];
      if (ctx.fixedIdx >= 0 && t[0] !== ctx.fixedIdx && t[1] !== ctx.fixedIdx && t[2] !== ctx.fixedIdx) continue;
      const sc = fastScore(X, t, ctx);
      if (sc === null) continue;
      total++;
      if (keep.length < K * 2 || sc > floor) {
        keep.push([sc, t[0], t[1], t[2]]);
        if (keep.length >= K * 4) { keep.sort((x, y) => y[0] - x[0]); keep.length = K * 2; floor = keep[keep.length - 1][0]; }
      }
    }
    keep.sort((x, y) => y[0] - x[0]);
    ranked[i] = keep.slice(0, K).map(([, a, b, c]) => scoreTeam([all[a], all[b], all[c]], ctx)).filter(Boolean).sort((x, y) => y.score - x.score);
  }

  // 겹치지 않는 조합 중 점수 합이 가장 큰 것 (가지치기 탐색)
  let best = null, bestSum = -Infinity;
  const pick = (idx, chosen, sum, usedIds) => {
    if (idx === open.length) { if (sum > bestSum) { bestSum = sum; best = chosen.slice(); } return; }
    const list = ranked[open[idx]];
    let any = false;
    const restMax = open.slice(idx + 1).reduce((s, j) => s + Math.max(0, (ranked[j][0] || { score: 0 }).score), 0);
    for (const r of list) {
      if (r.team.some(u => usedIds.has(u.id))) continue;
      if (sum + r.score + restMax <= bestSum) break;
      any = true;
      chosen.push(r); pick(idx + 1, chosen, sum + r.score, new Set([...usedIds, ...r.team.map(u => u.id)])); chosen.pop();
    }
    if (!any) { chosen.push(null); pick(idx + 1, chosen, sum, usedIds); chosen.pop(); }
  };
  if (open.length) pick(0, [], 0, new Set());
  if (best) open.forEach((i, j) => { parties[i] = best[j]; });

  const alts = parties.map((p, i) => {
    if (!p) return [];
    const others = new Set(parties.filter((q, j) => q && j !== i).flatMap(q => q.team.map(u => u.id)));
    const mine = p.team.map(u => u.id).sort().join();
    const out = [];
    for (const r of ranked[i] || []) {
      if (r.team.some(u => others.has(u.id))) continue;
      if (r.team.map(u => u.id).sort().join() === mine) continue;
      out.push(r); if (out.length >= 3) break;
    }
    return out;
  });

  return { parties, alts, total };
}

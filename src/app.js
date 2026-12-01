import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import '@fontsource/black-han-sans/400.css';
import './styles/app.css';
import meta from './data/meta.json';
import characters from './data/characters.json';
import teams from './data/teams.json';
import guide from './data/guide.json';
import contents from './data/contents.json';
import rules from './data/builder-rules.json';
import usage from './data/usage.json';
import picks from './data/picks.json';
import { buildParties, abilityState, roleOf, power, arrange } from './builder.js';
const GID = {}; // gid → 에이전트

const DATA = { characters, teams, rules };
const BASE = import.meta.env.BASE_URL; // '/ZZZAT/'
const STORE = 'zzzat-v1';
const SITE_NAME = meta.name;

// ---------- 도우미 ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const L = meta.labels;
const ATTRS = meta.attrs;
const AT = Object.fromEntries(ATTRS.map(a => [a.id, a]));
const FAC = Object.fromEntries(meta.factions.map(f => [f.id, f]));
const ALL = characters.list;
const CH = Object.fromEntries(ALL.map(c => [c.id, c]));
const SRC = Object.fromEntries(meta.sources.map(s => [s.id, s]));
ALL.forEach(c => { GID[c.gid] = c; });
const usageFor = modeId => {
  const st = (usage.stages || {})[modeId];
  const ov = modeId === 'free' ? [...((usage.overall || {}).deadly || []), ...((usage.overall || {}).shiyu || [])] : (usage.overall || {})[modeId] || [];
  return { stages: st ? st.map(x => x.teams || []) : [], overall: ov, meta: st || [] };
};
// 돌파 · 엔진 배율: 캐릭터별 '그 돌파(엔진)일 때 평균 점수 ÷ 전체 유저 평균'. 데이터가 없으면 1
const AG = usage.agents || {};
function factorMs(a, key, m, rank) {
  if (rank !== 'S') return 1; // A급은 대부분 6돌까지 쉽게 모여 돌파별 통계가 들쭉날쭉 → 반영 안 함
  const r = (a.ms || {})[key] || [], mp = a.mp || [];
  const ok = k => r[k] > 0 && (mp[k] || 0) >= 1; // 그 돌파 유저가 1% 이상일 때만 믿음
  let num = 0, den = 0;
  r.forEach((v, k) => { if (v > 0 && (mp[k] || 0) > 0) { num += v * mp[k]; den += mp[k]; } });
  if (!den) return 1;
  let rm = ok(m) ? r[m] : 0;
  for (let k = m; !rm && k >= 0; k--) if (ok(k)) rm = r[k];
  for (let k = m; !rm && k < 7; k++) if (ok(k)) rm = r[k];
  return rm ? rm / (num / den) : 1;
}
function factorEng(a, key, choice) {
  if (!choice) return 1;
  const D = rules.scoring.data;
  if (choice === '__none') return D.engNone;
  const col = key === 'sd' ? 2 : 3;
  const es = (a.e || []).filter(e => e[col] > 0);
  const den = es.reduce((x, e) => x + e[1], 0);
  if (!den) return 1;
  const ref = es.reduce((x, e) => x + e[col] * e[1], 0) / den;
  const e = (a.e || []).find(x => x[0] === choice);
  return e && e[col] > 0 ? e[col] / ref : D.engNoData;
}
function multFor(modeId) {
  const D = rules.scoring.data, out = {};
  const keys = modeId === 'deadly' ? ['da'] : modeId === 'shiyu' ? ['sd'] : ['da', 'sd'];
  for (const id of state.owned) {
    const c = CH[id], a = AG[c.gid];
    if (!a) continue;
    const f = keys.reduce((x, k) => x + factorMs(a, k, dupe(id), c.rank) * factorEng(a, k, state.engines[id]), 0) / keys.length;
    if (Math.abs(f - 1) > 0.001) out[c.gid] = Math.max(D.multMin, Math.min(D.multMax, f));
  }
  return out;
}
const mainOf = cs => { const d = cs.filter(c => roleOf(c) === 'dps'); const pool = d.length ? d : cs; return pool.slice().sort((a, b) => power(b, rules.scoring.power) - power(a, rules.scoring.power))[0]; };
const ordered = cs => { const m = mainOf(cs); return arrange(m, cs.filter(c => c !== m)); };
// 이번 기간 커뮤니티 추천: contents의 시작일과 같을 때만 적용(기간이 바뀌면 자동으로 꺼짐)
const activePicks = modeId => { const p = picks[modeId], m = MODE[modeId]; return p && m && p.start && p.start === m.start ? p : null; };
const hasUsage = () => Object.keys(usage.overall || {}).some(k => (usage.overall[k] || []).length);
const MODES = contents.modes;
const MODE = Object.fromEntries(MODES.map(m => [m.id, m]));
const SPEC_ICON = { attack: 'IconAttackType', stun: 'IconStun', anomaly: 'IconAnomaly', support: 'IconSupport', defense: 'IconDefense', rupture: 'IconRupture' };
const href = p => BASE + p.replace(/^\//, '');
const icon = name => name ? `<img class="ico" src="${href('img/icons/' + name + '.webp')}" alt="" loading="lazy">` : '';
const attr = id => AT[id] ? `<span class="at" style="--c:${AT[id].color}">${icon(AT[id].icon)}${AT[id].name}</span>` : '';
const attrs = ids => (ids || []).map(attr).join(' ');
const spec = s => `<span class="sp ${s}">${icon(SPEC_ICON[s])}${L.spec[s] || s}</span>`;
const fac = id => `<span class="fc">${esc((FAC[id] || FAC.unknown).name)}</span>`;
const conf = c => c ? `<span class="conf ${c}" title="정보 출처 신뢰도">${L.confidence[c]}</span>` : '';
const rank = r => `<span class="rk r${r}">${r}</span>`;
const srcLinks = ids => (ids || []).map(id => SRC[id] ? `<a href="${esc(SRC[id].url)}" target="_blank" rel="noopener">${esc(SRC[id].name)}</a>` : '').filter(Boolean).join(' · ');
const nm = id => (CH[id] ? CH[id].name : id);
const link = x => `<a class="chip" href="${href('agent/' + x.id)}" data-link>${esc(x.name)}</a>`;

let IMGIDX = { agents: {} };
async function loadImages() {
  try { const r = await fetch(href('img/index.json'), { cache: 'no-cache' }); if (r.ok) IMGIDX = await r.json(); } catch (e) { /* 이미지 없음 */ }
}
const imgOf = c => (IMGIDX.agents && IMGIDX.agents[c.id]) ? href(IMGIDX.agents[c.id]) : '';
const pf = (c, size = '') => {
  const color = AT[c.attr] ? AT[c.attr].color : 'var(--acc)';
  const src = imgOf(c);
  const inner = src ? `<img src="${src}" alt="" loading="lazy" decoding="async">` : `<span class="ini">${esc(c.name.replace(/[·&]/g, '').slice(0, 2))}</span>`;
  return `<div class="pf ${size}${src ? ' has-img' : ''}${c.upcoming ? ' up' : ''}" style="--c:${color}">${inner}<i class="pf-at">${icon(AT[c.attr]?.icon)}</i>${c.rank === 'S' ? '<i class="pf-s">S</i>' : ''}${c.upcoming ? '<i class="pf-up">예정</i>' : ''}</div>`;
};
const condText = c => {
  const s = c.syn || {}; const parts = [];
  if (s.attr) parts.push(`같은 속성(${AT[c.attr]?.name})`);
  if (s.faction) parts.push(`같은 진영(${(FAC[c.faction] || FAC.unknown).name})`);
  if (s.specs && s.specs.length) parts.push(s.specs.map(x => L.spec[x]).join(' · ') + ' 동료');
  if (s.parry) parts.push('패링 지원 가능 동료');
  return parts.join(' 또는 ') || '조건 없음';
};
const verKey = v => { const m = String(v || '').match(/(\d+)\.(\d+)/); return m ? +m[1] * 100 + +m[2] : 9999; };
const byRelease = (a, b) => verKey(a.ver) - verKey(b.ver) || a.gid - b.gid; // 오래된 출시 → 최신 → 출시 예정
const enablers = c => ALL.filter(t => t.id !== c.id && abilityState(c, [c, t]).on);

// ---------- 상태 ----------
const blankFree = () => [0, 1, 2].map(() => ({ weak: '', resist: '', spec: '' }));
const defaults = { owned: ALL.filter(c => !c.upcoming).map(c => c.id), dupes: {}, engines: {}, parties: 3, mode: 'deadly', buffs: {}, free: blankFree(), mains: ['', '', ''], pinned: [null, null, null] };
let state = structuredClone(defaults);
try { Object.assign(state, JSON.parse(localStorage.getItem(STORE) || '{}')); } catch (e) { /* 저장소 못 씀 */ }
state.owned = (state.owned || []).filter(id => CH[id]);
if (!state.dupes || typeof state.dupes !== 'object') state.dupes = {};
if (!state.engines || typeof state.engines !== 'object') state.engines = {};
state.parties = 3;
const dupe = id => Math.max(0, Math.min(6, +state.dupes[id] || 0));
if (!MODE[state.mode]) state.mode = 'deadly';
if (!Array.isArray(state.free) || state.free.length !== 3) state.free = blankFree();
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* 무시 */ } };

function stagesOf(modeId) {
  const m = MODE[modeId];
  if (m.id === 'free') return state.free.map((f, i) => ({ name: `${i + 1}파티`, weak: f.weak ? [f.weak] : [], resist: f.resist ? [f.resist] : [], favor: { specs: f.spec ? [f.spec] : [], attrs: [] } }));
  const b = (m.buffs || []).find(x => x.id === (state.buffs[m.id] || (m.buffs[0] || {}).id));
  return m.stages.map(s => ({ ...s, favor: { specs: [...((s.favor || {}).specs || []), ...(b ? b.favor.specs : [])], attrs: [...((s.favor || {}).attrs || []), ...(b ? b.favor.attrs : [])] } }));
}
const isStale = m => !!(m && m.end && Date.now() > new Date(m.end + 'T05:00:00+08:00').getTime());
const modeBadge = m => m.id === 'free' ? '' : `${m.auto ? '<span class="chip ok" title="공개 게임 데이터에서 자동 갱신">자동 갱신</span>' : ''}${isStale(m) ? '<span class="chip bad" title="데이터 기간이 지났습니다. 다음 자동 갱신(3시간마다) 전까지는 자유 편성을 쓰세요.">기간 지남 · 갱신 대기</span>' : ''}`;
const wr = s => `${(s.weak || []).length ? `<span class="wk">약점 ${attrs(s.weak)}</span>` : ''}${(s.resist || []).length ? `<span class="rs">저항 ${attrs(s.resist)}</span>` : ''}`;

// ---------- 홈 ----------
const views = {};
views.home = () => {
  const top = teams.list.filter(t => t.top);
  return `
  <div class="hero">
    <span class="chip acc">${esc(contents.live || meta.gameVersion)} 버전 · 자동 갱신 ${esc(contents.updated || characters.updated || meta.updated)}</span>
    <h1>보유 에이전트만 체크하면<br><em>강습전 · 시유 3파티</em>를 한 번에</h1>
    <p class="note" style="margin:0">젠레스 존 제로 엔드 콘텐츠 자동 편성 · 추가 능력 발동 체크 · 약점 속성 · 에이전트 도감</p>
    <div class="row"><a class="btn primary" href="${href('builder')}" data-link>⚡ 자동 편성</a><a class="btn" href="${href('content')}" data-link>이번 콘텐츠 보기</a></div>
  </div>

  <div class="sec-h"><h2>지금 진행 중인 콘텐츠</h2><a class="btn sm" href="${href('content')}" data-link>자세히</a></div>
  <div class="grid two">${MODES.filter(m => m.id !== 'free').map(m => `
    <a class="card mode-card" href="${href('builder?mode=' + m.id)}" data-link>
      <div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(m.name)} ${modeBadge(m)}</h3><span class="note">${esc(m.period)} · ${esc(m.version)}</span></div>
      <ol class="stage-mini">${m.stages.map(s => `<li><b>${esc(s.name)}</b><span class="chips">${wr(s)}</span></li>`).join('')}</ol>
      <span class="btn sm primary">이 콘텐츠로 3파티 짜기 →</span>
    </a>`).join('')}</div>

  <div class="sec-h"><h2>사용 순서</h2></div>
  <div class="card"><ol class="steps">
    <li><div><b>보유 에이전트 체크</b><span class="note">파티 편성 화면의 보유 에이전트에서 가진 에이전트만 남깁니다. 브라우저에 저장됩니다.</span></div></li>
    <li><div><b>콘텐츠 고르기</b><span class="note">위험한 강습전 · 시유 방어전을 고르면 방마다 약점 · 저항 · 버프가 자동으로 들어갑니다. 자유 편성은 직접 고릅니다.</span></div></li>
    <li><div><b>교체 · 고정</b><span class="note">에이전트 아래 칸으로 직접 바꾸면 그 파티는 고정되고 나머지 파티가 다시 계산됩니다.</span></div></li>
  </ol></div>

  <div class="sec-h"><h2>추천 편성</h2><a class="btn sm" href="${href('builder')}" data-link>내 에이전트로 짜기</a></div>
  <div class="grid">${top.map(presetCard).join('')}</div>
  <div class="card notice">ⓘ ${esc(meta.dataBasis)}</div>`;
};

function presetCard(t) {
  return `<div class="card team">
    <div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(t.name)}</h3>${conf(t.confidence)}</div>
    <div class="team-m">${t.members.map((id, i) => { const c = CH[id]; const st = abilityState(c, t.members.map(x => CH[x])); return `<a class="mem${i === 0 ? ' main' : ''}" href="${href('agent/' + id)}" data-link>${pf(c)}<b>${esc(c.name)}</b><span class="slot">${i === 0 ? '메인 · ' : ''}${L.spec[c.spec]}</span><span class="aa ${st.on ? 'on' : 'off'}">${st.on ? '추가 능력 ✓' : '추가 능력 ✗'}</span></a>`; }).join('')}</div>
    <p class="note" style="margin:0">${esc(t.note)}</p>
    ${t.swaps && t.swaps.length ? `<div class="chips">${t.swaps.map(s => `<span class="chip">${esc(nm(s.out))} → ${esc(nm(s.in))}</span>`).join('')}</div>` : ''}
  </div>`;
}

// ---------- 파티 편성 ----------
const REASON = {
  noDps: () => '딜러 없음', threeDps: () => '딜러 3명', twoDps: () => '딜러 2명(손해)', noSup: () => '격파 · 보조 없음',
  disorder: () => '무질서(다른 속성 이상 2명)', anomTrio: () => '이상 3명 무질서', sameAnom: () => '같은 속성 이상 2명', dblAtk: () => '더블 강공(추가 능력 조건)',
  stunTeam: () => '딜러 + 격파 + 보조 정석', hyper: () => '딜러 + 보조 2', dblStun: () => '격파 2명', stunMain: () => '딜러가 없어 격파가 메인',
  aaMainOn: v => `${nm(v)} 추가 능력 발동`, aaMainOff: v => `${nm(v)} 추가 능력 꺼짐`, aaSubOff: v => `추가 능력 꺼짐: ${v.map(nm).join('·')}`,
  weak: v => `약점 ${AT[v].name}`, resist: v => `저항 ${AT[v].name}`,
  favSpec: v => `버프 대상 ${L.spec[v]}`, favAttr: v => `버프 속성 ${AT[v].name}`, avoid: v => `불리: ${L.spec[v]}`,
  preset: v => `추천 편성: ${v}`,
  data: v => `실전 ${v.phase} · 사용률 ${v.app}% · 평균 ${Number(v.score).toLocaleString()}점${v.score1 ? ` (1돌 ${Number(v.score1).toLocaleString()})` : ''}`,
  dataAll: v => `이 보스 기록 없음 · 전체 인기 조합(사용률 ${v.app}%)`,
  dataLow: v => `실전 기록 있으나 표본 적음(사용률 ${v.app}%) · 추정 반영`,
  noData: () => '실전 기록 없음 · 추정 점수', pickBest: () => '커뮤니티 추천 · 베스트', pickAlt: () => '커뮤니티 추천 · 차선책', dataNew: v => `이 보스 과거 기록이 출시 전뿐 → 최신 전체 통계(${v.phase} 사용률 ${v.app}% · 평균 ${Number(v.score).toLocaleString()}점)`, mult: v => `돌파 · 엔진 보정 ×${v.toFixed(2)}`, staleMix: v => `최신 ${v.phase} 통계와 합산(사용률 ${v.app}%)`, staleGone: () => '최신 기간엔 거의 안 쓰는 조합'
};
const WHY = { attr: '같은 속성', faction: '같은 진영', spec: '특성 조건', parry: '패링 지원' };

views.builder = (q) => {
  if (q.get('o')) { const pairs = q.get('o').split('.').map(x => x.split('~')); state.owned = pairs.map(p => p[0]).filter(id => CH[id]); state.dupes = {}; pairs.forEach(([id, m]) => { if (CH[id] && +m > 0) state.dupes[id] = Math.min(6, +m); }); state.pinned = [null, null, null]; }
  if (q.get('mode') && MODE[q.get('mode')]) { if (state.mode !== q.get('mode')) { state.pinned = [null, null, null]; state.mains = ['', '', '']; } state.mode = q.get('mode'); }
  if (q.get('main') && CH[q.get('main')]) { const m = q.get('main'); state.mains = [m, '', '']; state.pinned = [null, null, null]; if (!state.owned.includes(m)) state.owned.push(m); }
  save();
  const m = MODE[state.mode];
  const byRank = r => ALL.filter(c => c.rank === r).sort((a, b) => ATTRS.findIndex(x => x.id === a.attr) - ATTRS.findIndex(x => x.id === b.attr));
  return `
  <div class="page-h"><h1>파티 편성</h1><p>보유 에이전트 · 돌파 · 엔진으로 겹치지 않는 <b>3파티</b>를 짭니다. <b>그 보스에서 실제로 많이 쓰이고 점수가 잘 나온 조합</b>(Prydwen 통계)이 기준이고, 돌파 · 엔진은 캐릭터별 실제 평균 점수 차이만큼 보정합니다. 통계에 없는 조합만 추가 능력 · 구성 · 약점으로 추정합니다. 배치는 1번 메인 · 2번 격파 · 3번 지원 순입니다.</p></div>
  <div class="card filters">
    <div class="seg" id="b-mode" role="tablist" aria-label="콘텐츠">${MODES.map(x => `<button data-v="${x.id}" aria-pressed="${x.id === state.mode}">${esc(x.name)}</button>`).join('')}</div>
    <span class="note" id="b-mode-info">${m.period ? `${esc(m.period)} · ${esc(m.version)}` : ''}</span>${modeBadge(m)}
    ${m.buffs ? `<select id="b-buff" aria-label="강습전 버프">${m.buffs.map(b => `<option value="${b.id}" ${(state.buffs[m.id] || m.buffs[0].id) === b.id ? 'selected' : ''}>버프: ${esc(b.name)}</option>`).join('')}</select>` : ''}
  </div>
  <div class="card filters">
    <span class="note">강습전 · 시유 모두 3파티 기준</span>
    <span style="flex:1"></span>
    <button class="btn sm" id="b-reset">고정 모두 해제</button>
    <button class="btn sm" id="b-share">공유 링크</button>
    <button class="btn sm" id="b-copy">편성 텍스트 복사</button>
  </div>
  <details class="card roster-box" ${state.owned.length ? '' : 'open'}>
    <summary class="row" style="justify-content:space-between"><b>보유 에이전트 <span class="note" id="b-count">${state.owned.length}/${ALL.length}</span></b><span class="note">눌러서 편집 · 출시순</span></summary>
    <div class="rost-f" id="b-rf">
      <div class="chips"><span class="note">등급</span>${[['S', 'S급'], ['A', 'A급']].map(([v, t]) => `<button class="fchip" data-rf="rank" data-v="${v}" aria-pressed="${rf.rank.includes(v)}">${t}</button>`).join('')}
        <span class="note">출시</span>${[['released', '출시됨'], ['upcoming', '출시 예정']].map(([v, t]) => `<button class="fchip" data-rf="rel" data-v="${v}" aria-pressed="${rf.rel.includes(v)}">${t}</button>`).join('')}</div>
      <div class="chips"><span class="note">역할</span>${Object.entries(L.spec).map(([v, t]) => `<button class="fchip" data-rf="spec" data-v="${v}" aria-pressed="${rf.spec.includes(v)}">${icon(SPEC_ICON[v])}${t}</button>`).join('')}</div>
      <div class="chips"><span class="note">속성</span>${ATTRS.map(a => `<button class="fchip" data-rf="attr" data-v="${a.id}" aria-pressed="${rf.attr.includes(a.id)}" style="--c:${a.color}">${icon(a.icon)}${a.name}</button>`).join('')}</div>
      <div class="row" style="justify-content:flex-end"><button class="btn sm" data-rf-reset>필터 초기화</button><button class="btn sm" data-act="all">출시된 전원 선택</button><button class="btn sm" data-act="shown">보이는 것 선택</button><button class="btn sm" data-act="unshown">보이는 것 해제</button><button class="btn sm" data-act="none">전부 해제</button></div>
    </div>
    <div class="roster" id="b-roster">${ALL.slice().sort(byRelease).map(rosterItem).join('')}</div>
    <p class="note" id="b-rcount" style="margin:6px 0 0"></p>
  </details>
  <details class="card train-box" id="b-train"><summary class="row" style="justify-content:space-between"><b>육성 설정 · 돌파 · 엔진</b><span class="note">돌파 기본 0돌 · 엔진 미설정은 평균 유저 기준 · 실제 평균 점수 차이로 보정</span></summary><div id="b-train-list"></div></details>
  <div id="b-out"></div>`;
};
function trainHtml() {
  const list = ALL.filter(c => state.owned.includes(c.id)).sort((a, b) => (b.rank === 'S') - (a.rank === 'S') || (roleOf(a) === 'dps' ? 0 : 1) - (roleOf(b) === 'dps' ? 0 : 1) || b.gid - a.gid);
  if (!list.length) return '<p class="note">보유 에이전트를 먼저 체크하세요.</p>';
  return `<div class="train">${list.map(c => {
    const a = AG[c.gid] || {};
    const es = (a.e || []);
    const msAvg = (a.ms || {}).da || [];
    return `<div class="tr"><a href="${href('agent/' + c.id)}" data-link>${pf(c, 'xs')}</a><b>${esc(c.name)}</b>
      <select data-ms="${c.id}" aria-label="${esc(c.name)} 돌파">${[0, 1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${dupe(c.id) === n ? 'selected' : ''}>${n}돌${(a.mp || [])[n] ? ` (${a.mp[n]}%)` : ''}</option>`).join('')}</select>
      <select data-eng="${c.id}" aria-label="${esc(c.name)} 엔진"><option value="">엔진: 평균(미설정)</option>${es.map(e => `<option value="${esc(e[0])}" ${state.engines[c.id] === e[0] ? 'selected' : ''}>${e[4] ? 'S ' : ''}${esc(e[0])} · ${e[1]}%</option>`).join('')}<option value="__none" ${state.engines[c.id] === '__none' ? 'selected' : ''}>그 외 엔진</option></select>
      ${(() => { const f = multFor(state.mode)[c.gid]; return f ? `<span class="note ${f >= 1 ? 'up' : 'down'}">×${f.toFixed(2)}</span>` : '<span class="note">×1.00</span>'; })()}</div>`;
  }).join('')}</div><p class="note" style="margin:8px 0 0">배율 = 그 돌파 · 엔진일 때 평균 점수 ÷ 전체 유저 평균(Prydwen 통계)이라, 0돌은 1보다 조금 낮게 나오는 게 정상입니다. 괄호 %는 그 돌파 유저 비율, 엔진 옆 %는 사용률. 파티 점수엔 메인 60% · 나머지 30%만 반영되고, A급 돌파는 통계가 들쭉날쭉해 반영하지 않습니다.</p>`;
}
let rf = { rank: [], rel: [], spec: [], attr: [] };
const rfMatch = c => (!rf.rank.length || rf.rank.includes(c.rank)) && (!rf.rel.length || rf.rel.includes(c.upcoming ? 'upcoming' : 'released')) && (!rf.spec.length || rf.spec.includes(c.spec)) && (!rf.attr.length || rf.attr.includes(c.attr));
function applyRf(root) {
  let n = 0;
  root.querySelectorAll('#b-roster label').forEach(l => { const c = CH[l.querySelector('input').value]; const ok = rfMatch(c); l.hidden = !ok; if (ok) n++; });
  root.querySelectorAll('[data-rf]').forEach(b => b.setAttribute('aria-pressed', rf[b.dataset.rf].includes(b.dataset.v)));
  const rc = $('#b-rcount', root); if (rc) rc.textContent = `${n}명 표시 · 오래된 출시 → 최신 → 출시 예정 순`;
}
const rosterItem = c => `<label title="${esc(c.name)} · ${L.spec[c.spec]} · ${AT[c.attr]?.name} · ${c.upcoming ? esc(c.ver) + ' 출시 예정' : esc(c.ver) + ' 출시'}"><input type="checkbox" value="${c.id}" ${state.owned.includes(c.id) ? 'checked' : ''}>${pf(c, 'sm')}<span>${esc(c.name)}${dupe(c.id) ? ` <small>${dupe(c.id)}돌</small>` : ''}</span></label>`;

let lastResult = null;
function renderBuild() {
  const out = $('#b-out'); if (!out) return;
  const N = 3;
  const mode = MODE[state.mode];
  const stages = stagesOf(state.mode);
  const U = usageFor(state.mode);
  const r = buildParties(DATA, state.owned, { parties: N, stages, fixedMains: state.mains, pinned: state.pinned, usageStages: U.stages, usageOverall: U.overall, picks: (activePicks(state.mode) || {}).stages || [], mult: multFor(state.mode), stageNewest: U.meta.map(m => m.newest || ''), overallNewest: ((usage.phases || {})[state.mode] || [])[0] || '' });
  const tl = $('#b-train-list'); if (tl && $('#b-train').open) tl.innerHTML = trainHtml();
  lastResult = r;
  const usedAll = new Set(r.parties.filter(Boolean).flatMap(p => p.team.map(u => u.id)));
  const ownedList = ALL.filter(c => state.owned.includes(c.id));
  let h = `<div class="sec-h"><h2>${esc(mode.name)} 편성 결과</h2><span class="note">${r.total.toLocaleString()}개 조합 채점 · 기대 점수 합계 <b class="score sm">${r.parties.reduce((s, p) => s + (p ? p.score : 0), 0)}</b> ${hasUsage() ? `<span class="conf official" title="Prydwen 통계 ${esc(usage.updated)}">실전 데이터</span>` : conf('estimate')}</span></div>`;
  if (mode.rule) h += `<p class="note" style="margin:0">${esc(mode.rule)}</p>`;
  h += `<div class="parties n${N}">`;
  for (let i = 0; i < N; i++) {
    const p = r.parties[i], st = stages[i] || {}, raw = mode.stages[i] || {};
    const msel = `<select data-main="${i}" aria-label="${i + 1}파티 메인 고정"><option value="">메인: 자동</option>${ownedList.filter(c => roleOf(c) === 'dps' || c.id === state.mains[i]).map(c => `<option value="${c.id}" ${state.mains[i] === c.id ? 'selected' : ''}>메인: ${esc(c.name)}</option>`).join('')}</select>`;
    const freeSel = mode.id === 'free' ? `<div class="row party-sel">
      <select data-free="${i}" data-k="weak" aria-label="약점"><option value="">약점: 무관</option>${ATTRS.map(a => `<option value="${a.id}" ${state.free[i].weak === a.id ? 'selected' : ''}>약점: ${a.name}</option>`).join('')}</select>
      <select data-free="${i}" data-k="resist" aria-label="저항"><option value="">저항: 무관</option>${ATTRS.map(a => `<option value="${a.id}" ${state.free[i].resist === a.id ? 'selected' : ''}>저항: ${a.name}</option>`).join('')}</select>
      <select data-free="${i}" data-k="spec" aria-label="유리한 특성"><option value="">버프 특성: 무관</option>${Object.entries(L.spec).map(([k, v]) => `<option value="${k}" ${state.free[i].spec === k ? 'selected' : ''}>버프: ${v}</option>`).join('')}</select></div>` : '';
    h += `<div class="card team party p${i + 1}${p && p.pinned ? ' pinned' : ''}">
      <h3 class="party-t"><span class="pno">${i + 1}</span>${esc(mode.id === 'free' ? `${i + 1}파티` : st.name || `${i + 1}파티`)}</h3>
      <div class="row party-bar"><div class="chips">${wr(st) || '<span class="note">약점 · 저항 무관</span>'}</div>
        <span class="row">${p ? `<span class="score" title="기대 점수: 이 방 상위 조합 = 100 기준">${p.score}</span>` : ''}<button class="btn sm pin" data-pin="${i}" aria-pressed="${!!(p && p.pinned)}" ${p ? '' : 'disabled'}>${p && p.pinned ? '📌 고정됨' : '📌 고정'}</button></span></div>
      ${raw.buff || raw.tip ? `<p class="note stage-tip">${raw.buff ? `<b>버프</b> ${esc(raw.buff)}<br>` : ''}${raw.tip ? esc(raw.tip) : ''}</p>` : ''}
      ${freeSel}
      <div class="row party-sel">${msel}</div>`;
    if (!p) { h += `<div class="empty">남은 에이전트로 파티를 만들 수 없습니다. 보유 에이전트를 늘리거나 파티 수를 줄여 주세요.</div>${picksHtml(i, usedAll, null)}${popularHtml(i, U, usedAll, null)}</div>`; continue; }
    h += `<div class="team-m">${p.team.map((u, j) => {
      const opts = ownedList.filter(c => c.id === u.id || !usedAll.has(c.id));
      const ab = p.abil[u.id];
      const mu = (st.weak || []).includes(u.attr) ? 'up' : (st.resist || []).includes(u.attr) ? 'down' : '';
      const tip = ab.on ? `켜 준 동료: ${ab.by.map(b => `${nm(b.id)}(${b.why.map(w => WHY[w]).join('·')})`).join(', ')}` : `조건: ${condText(u)}`;
      return `<div class="mem${j === 0 ? ' main' : ''}">
        <a href="${href('agent/' + u.id)}" data-link class="mem-a">${pf(u)}${mu ? `<span class="mu ${mu}">${mu === 'up' ? '▲' : '▼'}</span>` : ''}</a>
        <b>${esc(u.name)}</b><span class="slot">${j === 0 ? '메인 · ' : ''}${L.spec[u.spec]} · ${AT[u.attr]?.name}</span>${dupe(u.id) || state.engines[u.id] ? `<span class="slot gear">${dupe(u.id)}돌${state.engines[u.id] ? ' · ' + esc(state.engines[u.id] === '__none' ? '그 외 엔진' : state.engines[u.id]) : ''}</span>` : ''}
        <span class="aa ${ab.on ? 'on' : 'off'}" title="${esc(tip)}">${ab.on ? '추가 능력 ✓' : '추가 능력 ✗'}</span>
        <select class="swap" data-p="${i}" data-j="${j}" aria-label="${esc(u.name)} 교체">${opts.map(c => `<option value="${c.id}" ${c.id === u.id ? 'selected' : ''}>${c.id === u.id ? '교체…' : esc(c.name)}</option>`).join('')}</select>
      </div>`;
    }).join('')}</div>
    <div class="reasons">${p.reasons.map(z => `<span class="chip ${z.t === 'good' ? 'ok' : z.t === 'bad' ? 'bad' : 'warn'}">${esc(REASON[z.k] ? REASON[z.k](z.v) : z.k)}</span>`).join('')}</div>
    ${r.alts[i] && r.alts[i].length ? `<div class="alts"><span class="note">다른 후보</span>${r.alts[i].map((a, k) => `<button class="alt" data-alt="${i}:${k}">${a.team.map(u => esc(u.name)).join(' · ')} <b>${a.score}</b></button>`).join('')}</div>` : ''}
    ${picksHtml(i, usedAll, p)}
    ${popularHtml(i, U, usedAll, p)}
    </div>`;
  }
  h += `</div>
  ${mode.extra ? `<div class="card"><b>${esc(mode.extra.name)}</b> <span class="chips" style="display:inline-flex">${wr(mode.extra)}</span><p class="note" style="margin:4px 0 0">${esc(mode.extra.tip || '')} 역경 모드는 1파티 도전이라 위 3파티와 따로 짜면 됩니다.</p></div>` : ''}
  <p class="note">기대 점수는 그 방 상위 조합을 100으로 둔 비교값입니다. 실전 통계(Prydwen, ${esc(usage.updated || '-')})가 있는 조합은 그 평균 점수로, 없는 조합만 추가 능력 · 구성 · 약점 · 버프로 추정합니다. ▲▼는 그 방 적의 약점 · 저항, '추가 능력' 배지에 마우스를 올리면 누가 켜 줬는지 보입니다. 가중치는 <code>src/data/builder-rules.json</code>에서 바꿀 수 있습니다.</p>`;
  out.innerHTML = h;
}

function teamRow(i, cs, usedAll, p, extra) {
  const miss = cs.filter(c => !state.owned.includes(c.id));
  const busy = cs.filter(c => state.owned.includes(c.id) && usedAll.has(c.id) && !(p && p.team.some(u => u.id === c.id)));
  const cur = p && cs.map(c => c.id).sort().join() === p.team.map(u => u.id).sort().join();
  const can = !miss.length && !busy.length && !cur && cs.length === 3;
  return `<li class="${cur ? 'cur' : miss.length ? 'miss' : ''}"><span class="pop-m">${cs.map(c => `<span class="${state.owned.includes(c.id) ? '' : 'no'}" title="${esc(c.name)}">${pf(c, 'xs')}</span>`).join('')}</span>
    <span class="pop-t"><b>${cs.map(c => esc(c.name)).join(' · ')}</b>${extra || ''}
    ${miss.length ? `<span class="note bad">미보유: ${miss.map(c => esc(c.name) + (c.upcoming ? `(${esc(c.ver)} 출시 예정)` : '')).join(', ')}</span>` : busy.length ? `<span class="note warn">다른 파티 사용 중: ${busy.map(c => esc(c.name)).join(', ')}</span>` : ''}</span>
    ${cur ? '<span class="chip ok">현재 편성</span>' : can ? `<button class="btn sm" data-use="${i}:${cs.map(c => c.gid).join(',')}">이 조합 쓰기</button>` : ''}</li>`;
}
function picksHtml(i, usedAll, p) {
  const pk = activePicks(state.mode); const st = pk && pk.stages[i];
  if (!st) return '';
  const row = (ids, tier) => teamRow(i, ids.map(id => CH[id]).filter(Boolean), usedAll, p, `<span class="note"><span class="chip ${tier === 'best' ? 'ok' : ''}">${tier === 'best' ? '베스트' : '차선책'}</span>${st.notes && st.notes[ids.join(',')] ? ' ' + esc(st.notes[ids.join(',')]) : ''}</span>`);
  return `<details class="pop picks" open><summary><b>커뮤니티 추천</b> <span class="note">${esc(pk.source || '')}</span></summary><ol>
    ${(st.best || []).map(x => row(x, 'best')).join('')}${(st.alt || []).map(x => row(x, 'alt')).join('')}
    ${(st.upcoming || []).map(u => `<li class="miss"><span class="pop-m"></span><span class="pop-t"><b>${esc(u.names)}</b><span class="note"><span class="chip ${u.tier === 'best' ? 'ok' : ''}">${u.tier === 'best' ? '베스트' : '차선책'}</span> 출시 예정 에이전트 포함 · 출시되면 자동 편성에 들어감</span></span><span></span></li>`).join('')}
  </ol></details>`;
}
function popularHtml(i, U, usedAll, p) {
  const list = (U.stages[i] && U.stages[i].length ? U.stages[i] : []).slice(0, 8);
  const meta = U.meta[i];
  if (!list.length) return hasUsage() && state.mode !== 'free' ? `<p class="note pop-none">이 보스는 지난 기간 기록이 없어 전체 인기 조합으로 대신 계산합니다.</p>` : '';
  const mine = p ? p.team.map(u => u.gid).sort().join() : '';
  return `<details class="pop"><summary><b>이 보스 인기 조합 TOP ${list.length}</b> <span class="note">${meta && meta.matched ? esc(meta.matched.slice(0, 3).join(' · ')) + ' 기간 기록' : ''}</span></summary><ol>${list.map((t, k) => {
    const cs = ordered(t.ids.map(g => GID[g]).filter(Boolean));
    const miss = cs.filter(c => !state.owned.includes(c.id));
    const busy = cs.filter(c => state.owned.includes(c.id) && usedAll.has(c.id) && !(p && p.team.some(u => u.id === c.id)));
    const cur = cs.map(c => c.gid).sort().join() === mine;
    const can = !miss.length && !busy.length && !cur && cs.length === 3;
    return `<li class="${cur ? 'cur' : miss.length ? 'miss' : ''}"><span class="pop-m">${cs.map(c => `<span class="${state.owned.includes(c.id) ? '' : 'no'}" title="${esc(c.name)}">${pf(c, 'xs')}</span>`).join('')}</span>
      <span class="pop-t"><b>${cs.map(c => esc(c.name)).join(' · ')}</b><span class="note">사용률 ${t.app}% · 평균 ${Number(t.score).toLocaleString()}점${t.score1 ? ` · 1돌 ${Number(t.score1).toLocaleString()}` : ''} · ${esc(t.phase)}</span>
      ${miss.length ? `<span class="note bad">미보유: ${miss.map(c => esc(c.name)).join(', ')}</span>` : busy.length ? `<span class="note warn">다른 파티 사용 중: ${busy.map(c => esc(c.name)).join(', ')}</span>` : ''}</span>
      ${cur ? '<span class="chip ok">현재 편성</span>' : can ? `<button class="btn sm" data-use="${i}:${t.ids.join(',')}">이 조합 쓰기</button>` : ''}</li>`;
  }).join('')}</ol></details>`;
}

function teamText() {
  if (!lastResult) return '';
  const mode = MODE[state.mode]; const st = stagesOf(state.mode);
  return `[${mode.name}${mode.period ? ' ' + mode.period : ''}]\n` + lastResult.parties.slice(0, 3).map((p, i) => p ? `${i + 1}. ${mode.id === 'free' ? '' : (st[i].name + ': ')}${p.team.map(u => u.name + (dupe(u.id) ? `(${dupe(u.id)}돌)` : '')).join(' / ')} [${p.score}]` : `${i + 1}. -`).join('\n') + `\n— ${SITE_NAME}`;
}
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); const o = btn.textContent; btn.textContent = '복사됨 ✓'; setTimeout(() => { btn.textContent = o; }, 1400); }
  catch (e) { prompt('복사해서 쓰세요', text); }
}

function bindBuilder(root) {
  const rerender = () => { save(); renderBuild(); };
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.matches('.roster input')) { state.owned = [...root.querySelectorAll('.roster input:checked')].map(i => i.value); state.pinned = [null, null, null]; updateCount(root); rerender(); }
    else if (t.dataset.ms) { const v = +t.value; if (v) state.dupes[t.dataset.ms] = v; else delete state.dupes[t.dataset.ms]; rerender(); }
    else if (t.dataset.eng !== undefined && t.matches('[data-eng]')) { if (t.value) state.engines[t.dataset.eng] = t.value; else delete state.engines[t.dataset.eng]; rerender(); }
    else if (t.id === 'b-buff') { state.buffs[state.mode] = t.value; rerender(); }
    else if (t.dataset.free) { state.free[+t.dataset.free][t.dataset.k] = t.value; rerender(); }
    else if (t.dataset.main) { const i = +t.dataset.main; state.mains[i] = t.value; state.pinned[i] = null; rerender(); }
    else if (t.matches('.swap')) {
      const i = +t.dataset.p, j = +t.dataset.j;
      const team = lastResult.parties[i].team.map(u => u.id);
      team[j] = t.value;
      state.pinned[i] = team;
      if (state.mains[i] && !team.includes(state.mains[i])) state.mains[i] = '';
      rerender();
    }
  });
  root.addEventListener('toggle', e => { if (e.target.id === 'b-train' && e.target.open) $('#b-train-list', root).innerHTML = trainHtml(); }, true);
  root.addEventListener('click', e => {
    const mb = e.target.closest('#b-mode button');
    if (mb) { if (mb.dataset.v !== state.mode) { state.mode = mb.dataset.v; state.pinned = [null, null, null]; state.mains = ['', '', '']; save(); route(true); } return; }
    const pin = e.target.closest('[data-pin]');
    if (pin) { const i = +pin.dataset.pin; const p = lastResult.parties[i]; state.pinned[i] = p && !p.pinned ? p.team.map(u => u.id) : null; rerender(); return; }
    const use = e.target.closest('[data-use]');
    if (use) { const [i, ids] = use.dataset.use.split(':'); state.pinned[+i] = ordered(ids.split(',').map(g => GID[+g])).map(c => c.id); state.mains[+i] = ''; rerender(); return; }
    const alt = e.target.closest('[data-alt]');
    if (alt) { const [i, k] = alt.dataset.alt.split(':').map(Number); state.pinned[i] = lastResult.alts[i][k].team.map(u => u.id); rerender(); return; }
    if (e.target.closest('#b-reset')) { state.pinned = [null, null, null]; state.mains = ['', '', '']; route(true); return; }
    if (e.target.closest('#b-share')) { copy(location.origin + href('builder') + `?mode=${state.mode}&o=${state.owned.map(id => dupe(id) ? `${id}~${dupe(id)}` : id).join('.')}`, e.target.closest('button')); return; }
    if (e.target.closest('#b-copy')) { copy(teamText(), e.target.closest('button')); return; }
    const fb = e.target.closest('[data-rf]');
    if (fb) { const k = fb.dataset.rf, v = fb.dataset.v; rf[k] = rf[k].includes(v) ? rf[k].filter(x => x !== v) : [...rf[k], v]; applyRf(root); return; }
    if (e.target.closest('[data-rf-reset]')) { rf = { rank: [], rel: [], spec: [], attr: [] }; applyRf(root); return; }
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    const shown = new Set(ALL.filter(rfMatch).map(c => c.id));
    if (act === 'all') state.owned = ALL.filter(c => !c.upcoming).map(c => c.id);
    else if (act === 'none') state.owned = [];
    else if (act === 'shown') state.owned = [...new Set([...state.owned, ...shown])];
    else if (act === 'unshown') state.owned = state.owned.filter(id => !shown.has(id));
    state.pinned = [null, null, null];
    root.querySelectorAll('.roster input').forEach(i => { i.checked = state.owned.includes(i.value); });
    updateCount(root); rerender();
  });
}
function updateCount(root) { const c = $('#b-count', root); if (c) c.textContent = `${state.owned.length}/${ALL.length}`; }

// ---------- 콘텐츠 ----------
function suggest(stage, n = 6) {
  const fav = stage.favor || {}, avoid = stage.avoid || {};
  return ALL.filter(c => roleOf(c) === 'dps' && !(stage.resist || []).includes(c.attr) && !(avoid.specs || []).includes(c.spec))
    .map(c => ({ c, s: power(c, rules.scoring.power) + ((stage.weak || []).includes(c.attr) ? 12 : 0) + ((fav.specs || []).includes(c.spec) ? 10 : 0) + ((fav.attrs || []).includes(c.attr) ? 4 : 0) }))
    .sort((a, b) => b.s - a.s).slice(0, n).map(x => x.c);
}
views.content = () => `
  <div class="page-h"><h1>엔드 콘텐츠</h1><p>지금 진행 중인 위험한 강습전 · 시유 방어전의 방별 보스 · 약점 · 저항 · 버프를 한 화면에. 공개 게임 데이터에서 3시간마다 자동으로 갱신되며(${esc(contents.updated || '-')}), 각 방에 맞는 딜러 후보는 약점 · 버프 기준 추정입니다.</p></div>
  ${MODES.filter(m => m.id !== 'free').map(m => `
  <div class="sec-h"><h2>${esc(m.name)} ${modeBadge(m)}</h2><a class="btn sm primary" href="${href('builder?mode=' + m.id)}" data-link>이 콘텐츠로 편성</a></div>
  <p class="note" style="margin:-6px 0 0">${esc(m.period)} · ${esc(m.version)} — ${esc(m.rule)}</p>
  ${m.buffs ? `<div class="card"><h3>선택 버프 (모든 방에 공통 적용)</h3><ul class="plain">${m.buffs.map(b => `<li><b>${esc(b.name)}</b> <span class="note">${esc(b.desc)}</span></li>`).join('')}</ul></div>` : ''}
  <div class="grid three">${m.stages.map((s, i) => `<div class="card stage">
    <div class="row"><span class="pno">${i + 1}</span><h3 style="margin:0">${esc(s.name)}</h3></div>
    <div class="chips">${wr(s)}</div>
    ${s.buff ? `<p class="note"><b>버프</b> ${esc(s.buff)}</p>` : ''}
    ${s.tip ? `<p class="note">${esc(s.tip)}</p>` : ''}
    ${(s.favor || {}).specs && s.favor.specs.length ? `<div class="row"><span class="note">유리</span>${s.favor.specs.map(spec).join('')}</div>` : ''}
    ${(() => { const pk = activePicks(m.id); const st = pk && pk.stages[i]; if (!st) return ''; const line = (ids, tier) => `<div class="row">${ids.map(id => CH[id]).filter(Boolean).map(c => `<a href="${href('agent/' + c.id)}" data-link title="${esc(c.name)}">${pf(c, 'xs')}</a>`).join('')}<span class="note">${tier}</span></div>`; return `<div class="pop-mini"><span class="note">커뮤니티 추천</span>${(st.best || []).map(x => line(x, '베스트')).join('')}${(st.alt || []).map(x => line(x, '차선책')).join('')}${(st.upcoming || []).map(u => `<div class="note">${esc(u.names)} (출시 예정)</div>`).join('')}</div>`; })()}
    ${(() => { const U = usageFor(m.id); const top = (U.stages[i] || []).slice(0, 3); return top.length ? `<div class="pop-mini"><span class="note">많이 쓴 조합 (${esc((U.meta[i].matched || [])[0] || '')})</span>${top.map(t => `<div class="row">${ordered(t.ids.map(g => GID[g]).filter(Boolean)).map(c => `<a href="${href('agent/' + c.id)}" data-link title="${esc(c.name)}">${pf(c, 'xs')}</a>`).join('')}<span class="note">${t.app}% · ${Number(t.score).toLocaleString()}점</span></div>`).join('')}</div>` : `<div class="row sugg"><span class="note">딜러 후보(추정)</span>${suggest({ ...s, favor: s.favor }).map(c => `<a href="${href('agent/' + c.id)}" data-link title="${esc(c.name)}">${pf(c, 'xs')}</a>`).join('')}</div>`; })()}
  </div>`).join('')}</div>
  ${m.extra ? `<div class="card"><b>${esc(m.extra.name)}</b> <span class="chips" style="display:inline-flex">${wr(m.extra)}</span> <span class="note">${esc(m.extra.tip || '')}</span></div>` : ''}
  <p class="note">출처: ${srcLinks(m.sources)}</p>`).join('')}
  <div class="card notice">ⓘ 새 기간이 시작되면(04:00 교체) 3시간마다 도는 자동 갱신 때 반영됩니다. 그 사이에 '기간 지남' 표시가 보이면 파티 편성의 <b>자유 편성</b>에서 약점 · 저항을 직접 고르세요. 보스 이름 · 버프 문구는 데이터 원문(한국어가 없으면 영어)입니다.</div>`;

// ---------- 에이전트 ----------
let chFilter = { spec: '', attr: '', rank: '', faction: '', rel: '', q: '' };
views.agents = () => {
  const sel = (k, label, opts) => `<select data-f="${k}" aria-label="${label}"><option value="">${label} 전체</option>${opts.map(([v, t]) => `<option value="${v}" ${chFilter[k] === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const usedFac = meta.factions.filter(f => ALL.some(c => c.faction === f.id));
  return `<div class="page-h"><h1>에이전트</h1><p>${ALL.length}명. 이름 · 등급 · 특성 · 속성 · 진영 · 추가 능력은 공개 게임 데이터에서 자동으로 갱신됩니다.</p></div>
  <div class="filters"><input type="search" data-f="q" placeholder="이름 검색" value="${esc(chFilter.q)}" aria-label="이름 검색">${sel('rel', '출시', [['released', '출시됨'], ['upcoming', '출시 예정']])}${sel('rank', '등급', [['S', 'S급'], ['A', 'A급']])}${sel('spec', '특성', Object.entries(L.spec))}${sel('attr', '속성', ATTRS.map(a => [a.id, a.name]))}${sel('faction', '진영', usedFac.map(f => [f.id, f.name]))}</div>
  <div class="grid" id="ch-list"></div>`;
};
function chListHtml() {
  const q = chFilter.q.trim().toLowerCase();
  const list = ALL.filter(c => (!chFilter.spec || c.spec === chFilter.spec) && (!chFilter.attr || c.attr === chFilter.attr) && (!chFilter.rank || c.rank === chFilter.rank) && (!chFilter.faction || c.faction === chFilter.faction) && (!chFilter.rel || (chFilter.rel === 'upcoming') === !!c.upcoming) && (!q || c.name.toLowerCase().includes(q) || c.nameEn.toLowerCase().includes(q)))
    .slice().sort((a, b) => byRelease(b, a));
  if (!list.length) return `<div class="card empty">조건에 맞는 에이전트가 없습니다.</div>`;
  return list.map(c => `<a class="card adv" href="${href('agent/' + c.id)}" data-link>${pf(c)}<div><div class="nm"><span class="n">${esc(c.name)}</span> ${rank(c.rank)} ${c.upcoming ? `<span class="chip warn">${esc(c.ver)} 출시 예정</span>` : `<span class="note">${esc(c.ver)}</span>`} ${c.limited && !c.upcoming ? '<span class="chip acc">한정</span>' : ''}</div>
    <div class="row">${spec(c.spec)} ${attr(c.attr)} ${fac(c.faction)}</div>
    <div class="note aa-line">추가 능력: ${esc(condText(c))}</div></div></a>`).join('');
}
function bindAgents(root) {
  const draw = () => { $('#ch-list', root).innerHTML = chListHtml(); };
  draw();
  root.addEventListener('change', e => { const k = e.target.dataset.f; if (!k || k === 'q') return; chFilter[k] = e.target.value; draw(); });
  root.addEventListener('input', e => { if (e.target.dataset.f === 'q') { chFilter.q = e.target.value; draw(); } });
}

views.agent = (q, id) => {
  const c = CH[id]; if (!c) return views.notfound();
  const inTeams = teams.list.filter(t => t.members.includes(c.id) || (t.swaps || []).some(s => s.in === c.id));
  const en = enablers(c);
  const groups = { attr: [], faction: [], spec: [], parry: [] };
  for (const t of en) { const why = abilityState(c, [c, t]).by[0].why; for (const w of why) groups[w].push(t); }
  const gives = ALL.filter(t => t.id !== c.id && abilityState(t, [t, c]).on);
  const sameFac = ALL.filter(t => t.faction === c.faction && t.id !== c.id && c.faction !== 'unknown');
  return `
  <a class="note" href="${href('agents')}" data-link>← 에이전트 목록</a>
  <div class="card adv head" style="--c:${AT[c.attr]?.color}">${pf(c, 'big')}<div>
    <div class="nm" style="font-size:24px"><span class="n">${esc(c.name)}</span> ${rank(c.rank)} ${c.limited ? '<span class="chip acc">한정</span>' : ''} ${c.tier ? `<span class="chip">tier ${esc(c.tier)}</span>` : ''} ${c.auto ? '<span class="chip warn">자동 추가 · 검토 전</span>' : ''}${c.upcoming ? `<span class="chip warn">${esc(c.ver)} 출시 예정 · 테스트 서버 데이터</span>` : ''}</div>
    <div class="note">${esc(c.nameEn)} · ${c.upcoming ? `${esc(c.ver || '?')} 버전 출시 예정` : `출시 ${esc(c.ver || '?')} 버전`}${c.free ? ` · 무료(${esc(c.free)})` : ''}</div>
    <div class="row">${spec(c.spec)} <span class="note">${L.role[roleOf(c)]}</span> ${attr(c.attr)}${c.sub ? ` <span class="chip">${esc(meta.subAttrs[c.sub] || c.sub)}</span>` : ''}${c.subName ? ` <span class="chip">${esc(c.subName)} 속성</span>` : ''} ${fac(c.faction)} ${c.parry ? '<span class="chip">패링 지원</span>' : '<span class="chip">회피 지원</span>'}</div>
    <div class="row" style="margin-top:8px">${roleOf(c) === 'dps' ? `<a class="btn primary sm" href="${href('builder?main=' + c.id)}" data-link>이 에이전트를 메인으로 편성</a>` : `<a class="btn sm" href="${href('builder')}" data-link>파티 편성으로</a>`}</div></div></div>
  <div class="card aa-card"><h3>추가 능력${c.aa && c.aa.name ? ` · ${esc(c.aa.name)}` : ''} ${conf('official')}</h3>
    <p class="aa-cond"><b>발동 조건</b> ${esc(c.aa && c.aa.cond ? c.aa.cond : condText(c))}</p>
    ${c.aa && c.aa.desc ? `<p class="aa-desc">${esc(c.aa.desc).replace(/\n/g, '<br>')}</p>` : ''}
  </div>
  <div class="grid">
    <div class="card"><h3>추가 능력을 켜 주는 동료 <span class="note">${en.length}명</span></h3><dl class="kv">
      ${c.syn.attr ? `<dt>같은 속성</dt><dd class="chips">${groups.attr.map(link).join('') || '<span class="note">없음</span>'}</dd>` : ''}
      ${c.syn.faction ? `<dt>같은 진영</dt><dd class="chips">${groups.faction.map(link).join('') || '<span class="note">없음</span>'}</dd>` : ''}
      ${c.syn.specs.length ? `<dt>${c.syn.specs.map(s => L.spec[s]).join(' · ')}</dt><dd class="chips">${groups.spec.map(link).join('') || '<span class="note">없음</span>'}</dd>` : ''}
      ${c.syn.parry ? `<dt>패링 지원</dt><dd class="chips">${groups.parry.map(link).join('')}</dd>` : ''}
    </dl></div>
    <div class="card"><h3>이 에이전트가 켜 주는 동료 <span class="note">${gives.length}명</span></h3><div class="chips">${gives.map(link).join('') || '<span class="note">없음</span>'}</div></div>
    ${sameFac.length ? `<div class="card"><h3>같은 진영 · ${esc(FAC[c.faction].name)}</h3><div class="chips">${sameFac.map(link).join('')}</div></div>` : ''}
  </div>
  ${inTeams.length ? `<div class="sec-h"><h2>포함된 추천 편성</h2></div><div class="grid">${inTeams.map(presetCard).join('')}</div>` : ''}
  <p class="note">출처: ${srcLinks(['enka', 'scrape'])}. 추가 능력 문구는 게임 내 한국어 텍스트입니다.</p>`;
};

// ---------- 추가 능력 · 진영 ----------
views.synergy = () => {
  const facs = meta.factions.filter(f => ALL.some(c => c.faction === f.id));
  const cnt = k => ALL.filter(c => k === 'attr' ? c.syn.attr : k === 'faction' ? c.syn.faction : k === 'parry' ? c.syn.parry : c.syn.specs.length).length;
  return `
  <div class="page-h"><h1>추가 능력 · 진영 · 속성</h1><p>젠존제 파티 짜기의 핵심은 <b>추가 능력</b>입니다. 에이전트마다 '같은 속성 · 같은 진영 · 특정 특성 동료' 중 하나가 파티에 있어야 켜집니다.</p></div>
  <div class="grid">
    <div class="card"><h3>조건 종류</h3><ul class="plain">
      <li>같은 속성 동료 — ${cnt('attr')}명</li><li>같은 진영 동료 — ${cnt('faction')}명</li><li>특정 특성(격파 · 지원 등) 동료 — ${cnt('spec')}명</li><li>패링 지원 가능 동료 — ${cnt('parry')}명</li></ul>
      <p class="note" style="margin:6px 0 0">조건 여러 개 중 하나만 채우면 됩니다. 최근 에이전트일수록 '특성 조건'이 많아 편성이 자유롭습니다.</p></div>
    <div class="card"><h3>특성 7종</h3><dl class="kv">${Object.entries(L.specDesc).map(([k, d]) => `<dt>${spec(k)}</dt><dd class="note">${esc(d)}</dd>`).join('')}</dl></div>
  </div>
  <div class="sec-h"><h2>속성</h2></div>
  <div class="grid">${ATTRS.map(a => `<div class="card elcard" style="--c:${a.color}"><h3>${attr(a.id)} <span class="note">속성 이상: ${esc(a.anomaly)}</span></h3><div class="chips">${ALL.filter(c => c.attr === a.id).map(link).join('')}</div></div>`).join('')}</div>
  <div class="sec-h"><h2>진영</h2></div>
  <div class="grid">${facs.map(f => `<div class="card"><h3>${esc(f.name)} <span class="note">${esc(f.en)}</span></h3><div class="mini-row">${ALL.filter(c => c.faction === f.id).map(c => `<a href="${href('agent/' + c.id)}" data-link title="${esc(c.name)} · ${L.spec[c.spec]}">${pf(c, 'xs')}<span>${esc(c.name)}</span></a>`).join('')}</div></div>`).join('')}</div>
  <p class="note">${esc(meta.factionNote)}</p>
  <div class="sec-h"><h2>에이전트별 추가 능력 조건</h2></div>
  <div class="card" style="overflow-x:auto"><table class="chart"><thead><tr><th>에이전트</th><th>특성</th><th>속성</th><th>조건</th></tr></thead><tbody>
    ${ALL.slice().sort((a, b) => b.gid - a.gid).map(c => `<tr><td><a href="${href('agent/' + c.id)}" data-link>${esc(c.name)}</a></td><td>${L.spec[c.spec]}</td><td>${AT[c.attr]?.name}</td><td class="l">${esc(condText(c))}</td></tr>`).join('')}
  </tbody></table></div>
  <p class="note">출처: ${srcLinks(['enka', 'scrape'])}</p>`;
};

// ---------- 가이드 ----------
views.guide = () => `
  <div class="page-h"><h1>파티 짜기 가이드 ${conf(guide.confidence)}</h1><p>엔드 콘텐츠 3파티를 짜기 전에 알아 둘 기본 규칙.</p></div>
  <div class="card"><ol class="steps">${guide.basics.map(s => `<li><div><b>${esc(s.title)}</b><span class="note">${esc(s.desc)}</span></div></li>`).join('')}</ol></div>
  <div class="grid">
    <div class="card"><h3>엔드 콘텐츠</h3><ul class="plain">${guide.contents.map(g => `<li>${esc(g)}</li>`).join('')}</ul></div>
    <div class="card"><h3>육성 순서</h3><ul class="plain">${guide.growth.map(g => `<li>${esc(g)}</li>`).join('')}</ul></div>
    <div class="card"><h3>무료 에이전트</h3><ul class="plain">${guide.free.map(f => `<li><a href="${href('agent/' + f.id)}" data-link>${esc(nm(f.id))}</a> <span class="note">${esc(f.how)}</span></li>`).join('')}</ul></div>
  </div>
  <div class="sec-h"><h2>특성과 역할</h2></div>
  <div class="grid">${Object.entries(L.specDesc).map(([k, d]) => `<div class="card"><h3>${spec(k)} <span class="note">${L.role[L.roleOf[k]]}</span></h3><p class="note" style="margin:0">${esc(d)}</p></div>`).join('')}</div>
  <div class="card"><h3>주의</h3><ul class="plain">${guide.caveats.map(g => `<li>${esc(g)}</li>`).join('')}</ul></div>
  <p class="note">출처: ${srcLinks(guide.sources)}</p>`;

views.notfound = () => `<div class="card empty"><h3>페이지를 찾을 수 없습니다</h3><a class="btn" href="${href('')}" data-link>홈으로</a></div>`;

// ---------- 라우터 ----------
const BINDERS = { builder: (r) => { bindBuilder(r); applyRf(r); renderBuild(); }, agents: bindAgents };
function parse() {
  let p = decodeURIComponent(location.pathname);
  if (p.toLowerCase().startsWith(BASE.toLowerCase())) p = p.slice(BASE.length); else p = p.replace(/^\//, '');
  p = p.replace(/\.html$/, '').replace(/\/$/, '').replace(/^index$/, '');
  const [view, id] = p.split('/');
  return { view: view || 'home', id };
}
function show(view, id) {
  const q = new URLSearchParams(location.search);
  if (!views[view]) view = 'notfound';
  document.querySelectorAll('.view').forEach(v => { v.hidden = true; v.replaceChildren(); });
  const old = document.querySelector(`.view[data-view="${view}"]`);
  const sec = old.cloneNode(false);
  old.replaceWith(sec);
  sec.innerHTML = views[view](q, id);
  sec.hidden = false;
  BINDERS[view]?.(sec);
  if (view === 'builder' && q.toString()) history.replaceState(null, '', href('builder'));
  const navKey = { agent: 'agents' }[view] || view;
  document.querySelectorAll('[data-nav]').forEach(a => { if (a.dataset.nav.split(' ').includes(navKey)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const h1 = sec.querySelector('h1');
  document.title = (view === 'home' ? '' : (h1 ? h1.textContent.trim().replace(/\s+(커뮤니티|공식|추정)$/, '') + ' · ' : '')) + SITE_NAME;
}
function route(keepScroll) { const { view, id } = parse(); show(view, id); if (!keepScroll) window.scrollTo(0, 0); }

document.addEventListener('click', e => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
  e.preventDefault();
  const url = a.getAttribute('href');
  if (url !== location.pathname + location.search) history.pushState(null, '', url);
  route();
});
window.addEventListener('popstate', () => route(true));

document.querySelectorAll('header a[data-link], .tabbar a[data-link]').forEach(a => { a.setAttribute('href', href(a.getAttribute('href') === './' ? '' : a.getAttribute('href'))); });

// 테마
const themeBtn = $('#btn-theme');
function applyTheme(t) { document.documentElement.dataset.theme = t; themeBtn.textContent = t === 'dark' ? '☀' : '☾'; }
let theme = 'dark'; try { theme = localStorage.getItem('zzzat-theme') || 'dark'; } catch (e) { /* 무시 */ }
applyTheme(theme);
themeBtn.addEventListener('click', () => { theme = theme === 'dark' ? 'light' : 'dark'; applyTheme(theme); try { localStorage.setItem('zzzat-theme', theme); } catch (e) { /* 무시 */ } });
$('#foot-ver').textContent = `자동 갱신 · 에이전트 ${characters.updated || meta.updated} · 콘텐츠 ${contents.updated || meta.updated} · 실전 조합 ${usage.updated || '준비 중'}`;

route(true);
loadImages().then(() => route(true));

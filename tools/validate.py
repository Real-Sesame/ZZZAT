# 데이터 참조 점검: 에이전트 · 속성 · 특성 · 진영 · 출처 · 추천 편성 · 콘텐츠 id가 실제로 있는지 확인 (배포 · 자동 갱신 때 실행)
import json, sys, os
d = sys.argv[1] if len(sys.argv) > 1 else "src/data"
L = lambda f: json.load(open(os.path.join(d, f), encoding="utf-8"))
meta, ch, teams, rules, guide, contents = [L(f) for f in ["meta.json", "characters.json", "teams.json", "builder-rules.json", "guide.json", "contents.json"]]
err = []
A = {a["id"] for a in meta["attrs"]}
SP = set(meta["labels"]["spec"])
F = {f["id"] for f in meta["factions"]}
S = {s["id"] for s in meta["sources"]}
T = set(rules["scoring"]["power"]["tier"])
C = {}
for c in ch["list"]:
    i = c.get("id")
    if not i or i in C: err.append(f"id 중복/없음: {i}")
    C[i] = c
    if c.get("attr") not in A: err.append(f"{i}: 모르는 속성 {c.get('attr')}")
    if c.get("spec") not in SP: err.append(f"{i}: 모르는 특성 {c.get('spec')}")
    if c.get("faction") not in F: err.append(f"{i}: 모르는 진영 {c.get('faction')}")
    if c.get("rank") not in ("S", "A"): err.append(f"{i}: 등급 {c.get('rank')}")
    syn = c.get("syn") or {}
    for s in syn.get("specs", []):
        if s not in SP: err.append(f"{i}.syn: 모르는 특성 {s}")
    if not (syn.get("attr") or syn.get("faction") or syn.get("specs") or syn.get("parry")): err.append(f"{i}: 추가 능력 조건 없음")
    if c.get("tier") and c["tier"] not in T: err.append(f"{i}: 모르는 tier {c['tier']}")
for t in teams["list"]:
    if len(t["members"]) != rules["partySize"]: err.append(f"team {t['id']} 인원")
    for x in t["members"] + [s for w in t.get("swaps", []) for s in (w["out"], w["in"])]:
        if x not in C: err.append(f"team {t['id']}: 없는 에이전트 {x}")
    for s in t.get("sources", []):
        if s not in S: err.append(f"team {t['id']}: 없는 출처 {s}")
for m in contents["modes"]:
    for st in m["stages"] + ([m["extra"]] if m.get("extra") else []):
        for k in ("weak", "resist"):
            for a in st.get(k, []):
                if a not in A: err.append(f"{m['id']}/{st['name']}: 모르는 속성 {a}")
        for s in (st.get("favor") or {}).get("specs", []) + (st.get("avoid") or {}).get("specs", []):
            if s not in SP: err.append(f"{m['id']}/{st['name']}: 모르는 특성 {s}")
        for a in (st.get("favor") or {}).get("attrs", []):
            if a not in A: err.append(f"{m['id']}/{st['name']}: 모르는 속성 {a}")
    for s in m.get("sources", []):
        if s not in S: err.append(f"{m['id']}: 없는 출처 {s}")
for f in guide["free"]:
    if f["id"] not in C: err.append(f"guide.free: 없는 에이전트 {f['id']}")
G = {c.get("gid") for c in ch["list"]}
try:
    U = L("usage.json")
    unknown = sorted({g for grp in list((U.get("stages") or {}).values()) for st in grp for t in st.get("teams", []) for g in t["ids"] if g not in G})
    if unknown: print("주의: usage.json에 아직 없는 에이전트 번호", unknown, "(무시하고 진행)")
except FileNotFoundError:
    pass
try:
    P = L("picks.json")
    for mode, pk in P.items():
        if mode.startswith("_") or not pk: continue
        for st in pk.get("stages", []):
            for tier in ("best", "alt"):
                for ids in st.get(tier, []):
                    if len(ids) != 3: err.append(f"picks {mode}: 3명이 아님 {ids}")
                    for x in ids:
                        if x not in C: err.append(f"picks {mode}: 없는 에이전트 {x}")
except FileNotFoundError:
    pass
print("agents", len(C), "teams", len(teams["list"]), "modes", len(contents["modes"]))
print("ERRORS:", err or "none")
sys.exit(1 if err else 0)

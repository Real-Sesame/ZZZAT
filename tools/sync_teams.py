# 실전 조합 데이터 자동 갱신 — GitHub Actions에서 3시간마다 (sync_contents.py 다음에 실행)
#
# Prydwen 통계 담당(LvlUrArti)이 공개하는 처리 데이터로 '그 보스(방)에서 실제로 많이 쓰고 점수가 잘 나온 조합'을 모음.
#   - 기간표 · 보스 이름 : github.com/LvlUrArti/ShiyuStats  data/versions/endgame_versions.json
#   - 캐릭터 slug ↔ id  : 같은 저장소 data/characters.json
#   - 조합 통계          : huggingface.co/datasets/LvlUrArti/ShiyuDataProcessed  <기간>/<da|sd>/comps/<방>_combined.json
#     (char_one~three, app_rate 사용률 %, avg_round 평균 점수, app_rate_m1 / avg_round_m1 = 1돌 이상 유저 기준)
#
# 지금 contents.json의 각 방 보스(nameEn)와 같은 보스가 나온 과거 기간들의 기록을 합침.
# 기간마다 점수 스케일이 달라서, 기간 · 방 안에서 '상위 조합 대비 몇 %'(rel)로 바꾼 뒤 최근 기간에 가중치를 더 줌.
# 결과: src/data/usage.json  (실패하면 기존 파일 유지)
import json, math, os, re, sys, time, urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENTS = os.path.join(ROOT, "src", "data", "contents.json")
CHARS = os.path.join(ROOT, "src", "data", "characters.json")
OUT = os.path.join(ROOT, "src", "data", "usage.json")
REPORT = os.path.join(ROOT, "tools", ".sync-report.md")
SS = "https://raw.githubusercontent.com/LvlUrArti/ShiyuStats/main/data/"
HF = "https://huggingface.co/datasets/LvlUrArti/ShiyuDataProcessed/resolve/main/"
MODES = {"deadly": ("Deadly Assault", "da", ["1-1", "1-2", "1-3"]), "shiyu": ("Shiyu Defense", "sd", ["5-1", "5-2", "5-3"])}
MAX_PHASES = 15        # 최근 몇 개 기간까지 볼지
DECAY = 0.8            # 한 기간 오래될수록 가중치 × 0.8
MIN_APP_FOR_MAX = 0.5  # 기준(상위) 점수는 사용률 0.5% 이상 조합 중에서
KEEP = 160             # 방마다 저장할 조합 수
ENKA = "https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/zzz/"
lines = []


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "ZZZAT-sync/1.0 (+github.com/Real-Sesame/ZZZAT)"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read().decode("utf-8"))


def label_key(l):
    return tuple(int(x) for x in re.findall(r"\d+", l))


def norm(n):
    n = (n or "").lower()
    n = re.sub(r"^(notorious|miasmic|ionized|doppelganger|integrated|rewritten|metamorphosed|troublemaker)\s*-\s*", "", n)
    return re.sub(r"[^a-z0-9]+", "", n)


def num(v):
    try:
        return float(str(v).replace("%", "").replace(",", ""))
    except Exception:
        return 0.0


def load_phase_files(versions, fetch):
    """{mode: [(label, stage_index, boss_name, rows), ...], 'top': {mode: [(label, rows)]}}"""
    out = {m: [] for m in MODES}
    top = {m: [] for m in MODES}
    for mode, (key, sfx, files) in MODES.items():
        labels = sorted(versions.get(key, {}), key=label_key)[-MAX_PHASES:]
        for label in labels:
            info = versions[key][label]
            for i, f in enumerate(files):
                boss = info.get(f"boss_{i + 1}")
                if not boss:
                    continue
                try:
                    rows = fetch(f"{HF}{label}/{sfx}/comps/{f}_combined.json")
                except Exception:
                    continue
                if isinstance(rows, list) and rows:
                    out[mode].append((label, i, boss, rows))
            try:
                rows = fetch(f"{HF}{label}/{sfx}/comps/top_combined.json")
                if isinstance(rows, list) and rows:
                    top[mode].append((label, rows))
            except Exception:
                pass
    return out, top


def aggregate(records, slug2gid, newest):
    """같은 보스(방) 기록 여러 기간을 합침."""
    teams = {}
    for label, rows in records:
        age = max(0, newest.index(label)) if label in newest else len(newest)
        w = DECAY ** age
        good = [r for r in rows if num(r.get("app_rate")) >= MIN_APP_FOR_MAX and num(r.get("avg_round")) > 0]
        mx = max((num(r["avg_round"]) for r in (good or rows) if num(r.get("avg_round")) > 0), default=0)
        good1 = [r for r in rows if num(r.get("app_rate_m1")) >= MIN_APP_FOR_MAX and num(r.get("avg_round_m1")) > 0]
        mx1 = max((num(r["avg_round_m1"]) for r in (good1 or rows) if num(r.get("avg_round_m1")) > 0), default=0)
        if mx <= 0:
            continue
        for r in rows:
            ids = [slug2gid.get(r.get(k)) for k in ("char_one", "char_two", "char_three")]
            if None in ids:
                continue
            key = ",".join(str(x) for x in sorted(ids))
            t = teams.setdefault(key, {"ids": sorted(ids), "w": 0, "rel": 0, "w1": 0, "rel1": 0, "app": 0, "app1": 0, "score": 0, "score1": 0, "phase": "", "n": 0})
            a, s = num(r.get("app_rate")), num(r.get("avg_round"))
            a1, s1 = num(r.get("app_rate_m1")), num(r.get("avg_round_m1"))
            if s > 0:
                # 사용률이 아주 낮은 조합은 표본이 적어 믿기 어려워 가중치를 줄임
                ww = w * min(1.0, 0.25 + a / 2)
                t["w"] += ww
                t["rel"] += ww * min(1.15, s / mx)
            if s1 > 0 and mx1 > 0:
                ww = w * min(1.0, 0.25 + a1 / 2)
                t["w1"] += ww
                t["rel1"] += ww * min(1.15, s1 / mx1)
            t["n"] += 1
            if not t["phase"] or label_key(label) > label_key(t["phase"]):
                t.update(phase=label, app=a, app1=a1, score=int(s), score1=int(s1))
    out = []
    for t in teams.values():
        if t["w"] <= 0 and t["w1"] <= 0:
            continue
        out.append({
            "ids": t["ids"],
            "rel": round(t["rel"] / t["w"], 4) if t["w"] else 0,
            "rel1": round(t["rel1"] / t["w1"], 4) if t["w1"] else 0,
            "app": t["app"], "app1": t["app1"], "score": t["score"], "score1": t["score1"],
            "phase": t["phase"], "n": t["n"], "conf": round(min(1.0, t["w"]), 3),
        })
    out.sort(key=lambda x: (-(x["app"] * 0.6 + x["app1"] * 0.4), -x["rel"]))
    return out[:KEEP]


def build(versions, slugs, contents, fetch):
    slug2gid = {v["slug"]: int(v["id"]) for v in slugs.values() if v.get("slug") and v.get("id")}
    per, top = load_phase_files(versions, fetch)
    res = {"stages": {}, "overall": {}, "phases": {}}
    for mode, (key, sfx, files) in MODES.items():
        newest = sorted({lab for lab, *_ in per[mode]} | {lab for lab, _ in top[mode]}, key=label_key, reverse=True)
        res["phases"][mode] = newest[:3]
        res["overall"][mode] = aggregate([(lab, rows) for lab, rows in top[mode]][-6:], slug2gid, newest)
        cm = next((m for m in contents["modes"] if m["id"] == mode), None)
        stages = []
        for i, st in enumerate((cm or {}).get("stages", [])[:3]):
            target = norm(st.get("nameEn") or st.get("name"))
            recs = [(lab, rows) for lab, idx, boss, rows in per[mode] if target and norm(boss) == target]
            # 같은 방 번호에서 나온 기록을 우선(시유는 방마다 버프가 달라 섞지 않음)
            if mode == "shiyu":
                same = [(lab, rows) for lab, idx, boss, rows in per[mode] if target and norm(boss) == target and idx == i]
                recs = same or recs
            matched = sorted({lab for lab, _ in recs}, key=label_key, reverse=True)
            stages.append({"nameEn": st.get("nameEn", ""), "matched": matched, "newest": matched[0] if matched else "", "teams": aggregate(recs, slug2gid, newest) if recs else []})
            if not recs:
                lines.append(f"- {key} {i + 1}번 '{st.get('nameEn') or st.get('name')}': 과거 기록 없음 → 전체 인기 조합으로 대신")
        res["stages"][mode] = stages
    res["agents"] = agent_builds(sorted({l for m in res["phases"].values() for l in m}, key=label_key, reverse=True), slug2gid, fetch)
    return res


def agent_builds(labels, slug2gid, fetch):
    """캐릭터별 엔진(사용률 · 평균 점수)과 돌파별 평균 점수. 최신 기간 우선, 없는 캐릭터는 이전 기간에서."""
    try:
        weapons = fetch(ENKA + "weapons.json")
        locs = fetch(ENKA + "locs.json")
        en2ko = {locs["en"].get(v.get("ItemName"), ""): (locs["ko"].get(v.get("ItemName"), ""), v.get("Rarity")) for v in weapons.values()}
    except Exception:
        en2ko = {}
    out = {}
    for label in labels[:3]:
        try:
            rows = fetch(f"{HF}{label}/builds.json")
        except Exception:
            continue
        for r in rows if isinstance(rows, list) else []:
            gid = slug2gid.get(r.get("char"))
            if not gid or str(gid) in out:
                continue
            eng = []
            for n in range(1, 11):
                name = r.get(f"weapons_{n}")
                if not name:
                    continue
                ko, rar = en2ko.get(name, ("", None))
                eng.append([ko or name, round(num(r.get(f"weapons_{n}_app")), 2), int(num(r.get(f"weapons_{n}_round_sd"))), int(num(r.get(f"weapons_{n}_round_da"))), 1 if rar == 4 else 0])
            ms = {m: [int(num(r.get(f"round_{k}_{m}"))) for k in range(7)] for m in ("sd", "da")}
            mp = [round(num(r.get(f"app_{k}")), 2) for k in range(7)]
            out[str(gid)] = {"e": eng[:8], "ms": ms, "mp": mp, "phase": label}
    return out


def main():
    contents = json.load(open(CONTENTS, encoding="utf-8"))
    try:
        versions = get(SS + "versions/endgame_versions.json")
        slugs = get(SS + "characters.json")
        res = build(versions, slugs, contents, get)
    except Exception as e:
        lines.append(f"- 경고: 실전 조합 데이터 갱신 실패 → 기존 데이터 유지 ({e})")
        return finish(None)
    if not any(res["overall"].values()):
        lines.append("- 경고: 실전 조합 데이터를 하나도 못 받음 → 기존 데이터 유지")
        return finish(None)
    res["updated"] = datetime.now(timezone(timedelta(hours=9))).strftime("%Y-%m-%d")
    res["source"] = "Prydwen · LvlUrArti ShiyuDataProcessed"
    finish(res)


def finish(res):
    changed = False
    if res is not None:
        old = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
        cmp = lambda d: json.dumps({k: d.get(k) for k in ("stages", "overall", "phases", "agents")}, sort_keys=True)
        if cmp(old) != cmp(res):
            open(OUT, "w", encoding="utf-8").write(json.dumps(res, ensure_ascii=False, separators=(",", ":")) + "\n")
            changed = True
            st = res["stages"]
            lines.insert(0, "### 실전 조합 갱신")
            for m, ss in st.items():
                lines.insert(1, f"- {MODES[m][0]}: " + " / ".join(f"{s['nameEn']}({len(s['teams'])}개, {','.join(s['matched'][:2]) or '기록 없음'})" for s in ss))
    if lines:
        prev = open(REPORT, encoding="utf-8").read() if os.path.exists(REPORT) else ""
        prev = "" if prev.strip() == "변경 없음" else prev
        open(REPORT, "w", encoding="utf-8").write(prev.rstrip() + ("\n\n" if prev.strip() else "") + "\n".join(lines) + "\n")
    print("\n".join(lines) or "실전 조합 변경 없음")
    return changed


if __name__ == "__main__":
    main()

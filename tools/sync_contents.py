# 엔드 콘텐츠(위험한 강습전 · 시유 방어전) 자동 갱신 — GitHub Actions에서 3시간마다
#
# 지금 진행 중인 기간의 보스 · 약점 · 저항 · 버프를 공개 게임 데이터에서 읽어 src/data/contents.json을 다시 씀.
#   1순위 nanoka (static.nanoka.cc) : 라이브 버전의 강습전/시유 기간(begin~end)과 상세(약점 · 저항 · 버프). 한국어 → 영어 순서
#   2순위 npm @randomplay/data       : nanoka에서 만든 같은 상세 데이터 묶음 + ShiyuStats(기간표)로 현재 기간 찾기
#   둘 다 실패하면 기존 contents.json을 그대로 두고, 기간이 지났으면 화면에 '기간 지남' 경고가 뜸
#
# 약점 · 저항은 숫자 키(200 물리 · 201 불 · 202 얼음 · 203 전기 · 204 바람 · 205 에테르)로 읽어 언어와 무관.
# 버프가 유리하게 보는 특성 · 속성은 버프 문장에서 '강공 특성 · Attack specialty', '바람 속성 피해 · Wind DMG' 같은 낱말로 찾음.
# 결과 요약은 tools/.sync-report.md 뒤에 덧붙임.
import io, json, os, re, sys, tarfile, time, urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "src", "data", "contents.json")
REPORT = os.path.join(ROOT, "tools", ".sync-report.md")
NANOKA = "https://static.nanoka.cc"
NPM = "https://registry.npmjs.org/@randomplay/data/latest"
SS = "https://raw.githubusercontent.com/LvlUrArti/ShiyuStats/main/data/versions/"
SERVER_TZ = timezone(timedelta(hours=8))  # 아시아 서버 기준 시각(04:00 교체)
KST = timezone(timedelta(hours=9))

ELEM = {"200": "physical", "201": "fire", "202": "ice", "203": "electric", "204": "wind", "205": "ether", "206": "lumen", "207": "lumen"}
SPEC_WORDS = {
    "attack": ["Attack specialty", "[강공]", "강공 특성"], "stun": ["Stun specialty", "[격파]", "격파 특성"],
    "anomaly": ["Anomaly specialty", "[이상]", "이상 특성", "Anomaly Proficiency", "이상 마스터리", "Anomaly Buildup", "속성 이상 축적"], "support": ["Support specialty", "[지원]", "지원 특성"],
    "defense": ["Defense specialty", "[방어]", "방어 특성"], "rupture": ["Rupture specialty", "[명파]", "명파 특성"],
    "armorer": ["Armorer specialty", "[단조]", "단조 특성"],
}
ATTR_WORDS = {
    "physical": ["Physical DMG", "물리 피해", "물리 속성", "Physical Anomaly"], "fire": ["Fire DMG", "불 속성", "Fire Anomaly", "Fire and"],
    "ice": ["Ice DMG", "얼음 속성", "Ice Anomaly"], "electric": ["Electric DMG", "전기 속성", "Electric Anomaly"],
    "ether": ["Ether DMG", "에테르 피해", "에테르 속성", "Ether Anomaly", "Ether Veil", "에테르 장막"],
    "wind": ["Wind DMG", "바람 속성", "Wind Anomaly", "and Wind"], "lumen": ["Lumen", "Lumiflux", "루멘"],
}
AVOID_ANOMALY = [r"Attribute Anomaly DMG[^.]*(taken|takes|received)[^.]*reduced", r"(받는|받은) 속성 이상 피해[^.]*(감소|줄어)", r"속성 이상 피해[^.]*받[^.]*(감소|줄어)"]
lines = []


def get(url, binary=False):
    req = urllib.request.Request(url, headers={"User-Agent": "ZZZAT-sync/1.0 (+github.com/Real-Sesame/ZZZAT)"})
    with urllib.request.urlopen(req, timeout=40) as r:
        b = r.read()
    return b if binary else json.loads(b.decode("utf-8"))


def camel(o):
    """nanoka 원본(snake_case)과 npm 묶음(camelCase)을 같은 모양으로."""
    if isinstance(o, dict):
        return {re.sub(r"_([a-z])", lambda m: m.group(1).upper(), k): camel(v) for k, v in o.items()}
    if isinstance(o, list):
        return [camel(x) for x in o]
    return o


def clean(s):
    s = re.sub(r"<IconMap:[^>]*>|<Term:\d+></Term>", "", s or "")
    s = re.sub(r"</?[a-zA-Z][^>]*>", "", s)
    s = re.sub(r"^\s*[·•]\s*", "", s, flags=re.M)
    return re.sub(r"\s+\n", "\n", s).strip()


def favor_of(text):
    t = text or ""
    specs = [k for k, ws in SPEC_WORDS.items() if any(w.lower() in t.lower() for w in ws)]
    attrs = [k for k, ws in ATTR_WORDS.items() if any(w.lower() in t.lower() for w in ws)]
    return {"specs": specs, "attrs": attrs}


def weak_resist(room):
    w = [ELEM[k] for k in (room.get("monsterWeakness") or {}) if k in ELEM]
    r = [ELEM[k] for k in (room.get("monsterResistance") or {}) if k in ELEM]
    return sorted(set(w), key=w.index), sorted(set(r), key=r.index)


def boss_name(room, names):
    ms = list((room.get("monsterList") or {}).values())
    if not ms:
        return ""
    nm = lambda x: names.get(str(x.get("id"))) or x.get("name") or ""
    if any((x.get("stats") or {}).get("hp") for x in ms):
        return nm(max(ms, key=lambda x: (x.get("stats") or {}).get("hp", 0)))
    # 체력 정보가 없으면 보스 아이콘 파일 이름과 가장 많이 겹치는 이름, 그것도 없으면 마지막(보통 마지막 웨이브 보스)
    icon = re.sub(r"^.*IconMonster_|\.png$", "", room.get("monsterIcon") or "")
    toks = {t.lower()[:5] for t in re.findall(r"[A-Z][a-z]+|[a-z]+", icon) if len(t) > 2}
    best, score = ms[-1], 0
    for x in ms:
        sc = len(toks & {w.lower()[:5] for w in re.findall(r"[A-Za-z]+", x.get("name") or "") if len(w) > 2})
        if sc > score:
            best, score = x, sc
    return nm(best)


def short(t, n=150):
    t = t.replace("\n", " ")
    return t if len(t) <= n else t[: n - 1].rsplit(" ", 1)[0] + "…"


def parse_deadly(detail, names, names_en=None):
    modes = sorted(detail.get("modes", []), key=lambda m: m.get("zoneType", 0))
    main = next((m for m in modes if len(m.get("zone", {})) >= 3), None)
    extra_m = next((m for m in modes if m is not main and m.get("zone")), None)
    if not main:
        raise ValueError("3보스 모드 없음")
    zones = sorted(main["zone"].values(), key=lambda z: z.get("stageNum", 0))
    stages, buffs = [], []
    for z in zones[:3]:
        room = next(iter((z.get("layerRoom") or {}).values()), {})
        w, r = weak_resist(room)
        mech = [clean(b.get("desc")) for b in (z.get("layerBuff") or {}).values() if clean(b.get("desc"))]
        suit = " ".join(x for x in mech if re.search(r"Suitable for|적합", x))
        other = [x for x in mech if not re.search(r"Suitable for|적합|Performance Points|퍼포먼스", x)]
        st = {"name": boss_name(room, names) or z.get("name", ""), "nameEn": boss_name(room, names_en or {}), "weak": w, "resist": r,
              "favor": {"specs": favor_of(suit)["specs"], "attrs": list(w)}}
        if any(re.search(p, " ".join(other)) for p in AVOID_ANOMALY):
            st["avoid"] = {"specs": ["anomaly"]}
        if other:
            st["tip"] = short(other[0])
        stages.append(st)
        if not buffs:
            for b in (z.get("selectableBuff") or {}).values():
                d = clean(b.get("desc"))
                if d:
                    f = favor_of(d)
                    buffs.append({"id": f"b{len(buffs) + 1}", "name": b.get("title") or f"버프 {len(buffs) + 1}", "desc": short(d, 160), "favor": f})
    extra = None
    if extra_m:
        z = sorted(extra_m["zone"].values(), key=lambda z: z.get("stageNum", 0))[0]
        room = next(iter((z.get("layerRoom") or {}).values()), {})
        w, r = weak_resist(room)
        mech = [clean(b.get("desc")) for b in (z.get("layerBuff") or {}).values() if clean(b.get("desc")) and not re.search(r"Performance Points|퍼포먼스", clean(b.get("desc")))]
        extra = {"name": "역경 모드: " + (boss_name(room, names) or z.get("name", "")), "weak": w, "resist": r, "tip": short(mech[0]) if mech else ""}
    return stages, buffs, extra


def parse_shiyu(detail, names, names_en=None):
    zones = detail.get("zone", {})
    parents = [(k, z) for k, z in zones.items() if z.get("child")]
    if parents:
        k, parent = max(parents, key=lambda kz: kz[1].get("stageNum", 0))
        rooms = [zones[str(c)] for c in parent["child"] if str(c) in zones]
    else:
        rooms = [z for k, z in sorted(zones.items()) if re.match(r"^(Room|\d+번)", z.get("name", "")) or len(k) > 7 and z.get("layerRoom")]
        rooms = [z for z in rooms if z.get("layerRoom")][-3:]
    stages = []
    for i, z in enumerate(rooms[:3]):
        room = next(iter(z["layerRoom"].values()), {})
        w, r = weak_resist(room)
        bs = [b for b in (z.get("layerBuff") or {}).values() if b.get("title") and clean(b.get("desc"))]
        buff = clean(bs[-1]["desc"]) if bs else ""
        f = favor_of(buff)
        stages.append({"name": f"{i + 1}번방 · {boss_name(room, names)}", "nameEn": boss_name(room, names_en or {}), "weak": w, "resist": r,
                       "favor": {"specs": f["specs"], "attrs": sorted(set(f["attrs"] + w), key=(f["attrs"] + w).index)},
                       "buff": short(buff, 170)})
    if len(stages) < 3:
        raise ValueError("5방어선 방 3개를 못 찾음")
    return stages


def fmt(s):
    # '2026-11-20 04:00:00' → '2026-11-20'
    return (s or "")[:10]


# ---------- 1순위: nanoka ----------
def from_nanoka(now):
    live = get(f"{NANOKA}/manifest.json")["zzz"]["live"]
    base = f"{NANOKA}/zzz/{live}"
    try:
        mons = get(f"{base}/monster.json")
    except Exception:
        mons = {}
    names = {k: (v.get("ko") or v.get("kr") or v.get("en") or "") for k, v in mons.items()} if isinstance(mons, dict) else {}
    out = {"live": live, "names_en": {k: v.get("en", "") for k, v in mons.items()} if isinstance(mons, dict) else {}}
    for kind, meta_file in (("boss", "boss.json"), ("shiyu", "shiyu.json")):
        meta = get(f"{base}/{meta_file}")
        cur = None
        for vid, info in meta.items():
            b, e = info.get("begin"), info.get("end")
            if not b or not e:
                continue
            bt = datetime.strptime(b[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=SERVER_TZ)
            et = datetime.strptime(e[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=SERVER_TZ)
            if bt <= now <= et:
                cur = (vid, b, e)
        if not cur:
            raise ValueError(f"nanoka {kind}: 진행 중인 기간 없음")
        detail = None
        for lang in ("ko", "kr", "en"):
            try:
                detail = camel(get(f"{base}/{lang}/{kind}/{cur[0]}.json"))
                out[kind + "_lang"] = lang
                break
            except Exception:
                continue
        if detail is None:
            raise ValueError(f"nanoka {kind} {cur[0]} 상세 없음")
        out[kind] = (cur, detail)
    out["names"] = names
    return out


# ---------- 2순위: npm 묶음 + ShiyuStats 기간표 ----------
def from_npm(now):
    tgz = get(get(NPM)["dist"]["tarball"], binary=True)
    tf = tarfile.open(fileobj=io.BytesIO(tgz), mode="r:gz")
    files = {m.name: m for m in tf.getmembers() if m.isfile() and "/integrated/" in m.name and (m.name.endswith("details.en.json"))}
    def load(kind, vid):
        for cand in (vid, str(int(vid) * 10 + 1)):
            n = f"package/dist/integrated/{kind}/{cand}/details.en.json"
            if n in files:
                return camel(json.load(tf.extractfile(files[n])))
        return None
    versions = get(SS + "endgame_versions.json")
    labels = get(SS + "endgame_version_labels.json")
    out = {"live": "?"}
    today = now.astimezone(SERVER_TZ).date()
    for kind, key in (("boss", "Deadly Assault"), ("shiyu", "Shiyu Defense")):
        cur = None
        for label, info in versions.get(key, {}).items():
            s = datetime.strptime(info["time_start"], "%d/%m/%Y").date()
            e = datetime.strptime(info["time_end"], "%d/%m/%Y").date()
            if s <= today <= e:
                cur = (label, s.isoformat(), e.isoformat())
        if not cur:
            raise ValueError(f"ShiyuStats {key}: 진행 중인 기간 없음")
        vid = next((i for i, l in labels.get(key, {}).items() if l == cur[0]), None)
        detail = load(kind, vid) if vid else None
        if detail is None:
            raise ValueError(f"npm 묶음에 {key} {cur[0]}({vid}) 상세 없음")
        out[kind] = ((vid, cur[1], cur[2]), detail)
        out["label_" + kind] = cur[0]
        out["live"] = cur[0].rsplit(".", 1)[0]
    out["names"] = {}
    return out


def main():
    now = datetime.now(timezone.utc)
    if "--now" in sys.argv:
        now = datetime.fromisoformat(sys.argv[sys.argv.index("--now") + 1]).replace(tzinfo=KST)
    old = json.load(open(OUT, encoding="utf-8"))
    oldm = {m["id"]: m for m in old["modes"]}
    src, data, errs = None, None, []
    order = ["npm"] if "--npm" in sys.argv else ["nanoka", "npm"]
    for name in order:
        try:
            data = from_nanoka(now) if name == "nanoka" else from_npm(now)
            src = name
            break
        except Exception as e:
            errs.append(f"{name}: {e}")
    if not data:
        lines.append("### 경고 (콘텐츠)")
        lines.extend(f"- 콘텐츠 자동 갱신 실패 → 기존 데이터 유지: {e}" for e in errs)
        return finish(old, changed=False)
    names = data["names"]
    (bid, bb, be), bdet = data["boss"]
    (sid, sb, se), sdet = data["shiyu"]
    stages, buffs, extra = parse_deadly(bdet, names, data.get("names_en"))
    sst = parse_shiyu(sdet, names, data.get("names_en"))
    live = data["live"]
    deadly = dict(oldm.get("deadly", {}))
    deadly.update({"id": "deadly", "name": "위험한 강습전", "short": "강습전", "period": f"{fmt(bb)} ~ {fmt(be)[5:]}",
                   "start": fmt(bb), "end": fmt(be), "version": f"{live} 버전" + (f" · {data['label_boss']}" if data.get("label_boss") else ""),
                   "buffs": buffs, "stages": stages, "confidence": "official", "sources": ["nanoka" if src == "nanoka" else "npm-data"], "auto": True})
    if extra:
        deadly["extra"] = extra
    else:
        deadly.pop("extra", None)
    shiyu = dict(oldm.get("shiyu", {}))
    shiyu.update({"id": "shiyu", "name": "시유 방어전", "short": "시유", "period": f"{fmt(sb)} ~ {fmt(se)[5:]}",
                  "start": fmt(sb), "end": fmt(se), "version": f"{live} 버전 · 격변 구간 5방어선" + (f" · {data['label_shiyu']}" if data.get("label_shiyu") else ""),
                  "stages": sst, "confidence": "official", "sources": ["nanoka" if src == "nanoka" else "npm-data"], "auto": True})
    for m in (deadly, shiyu):
        if not m.get("rule"):
            m["rule"] = oldm.get(m["id"], {}).get("rule", "")
    new = dict(old)
    new["modes"] = [deadly, shiyu] + [m for m in old["modes"] if m["id"] not in ("deadly", "shiyu")]
    new["updated"] = now.astimezone(KST).strftime("%Y-%m-%d")
    new["live"] = live
    new["source"] = src
    key = lambda ms: json.dumps([{k: m.get(k) for k in ("stages", "buffs", "extra", "period", "version")} for m in ms], ensure_ascii=False)
    changed = key(new["modes"]) != key(old["modes"])
    if changed:
        lines.append("### 콘텐츠 갱신")
        lines.append(f"- 위험한 강습전 {deadly['period']}: " + " / ".join(s["name"] for s in stages))
        lines.append(f"- 시유 방어전 {shiyu['period']}: " + " / ".join(s["name"] for s in sst))
        lines.append(f"- 출처: {src}" + (f" (실패: {'; '.join(errs)})" if errs else ""))
    for m in (deadly, shiyu):
        for s in m["stages"]:
            if not s["weak"]:
                lines.append(f"- 경고: {m['name']} {s['name']} 약점을 못 읽음")
    finish(new, changed)


def finish(data, changed):
    if changed:
        open(OUT, "w", encoding="utf-8").write(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    if lines:
        prev = open(REPORT, encoding="utf-8").read() if os.path.exists(REPORT) else ""
        prev = "" if prev.strip() == "변경 없음" else prev
        open(REPORT, "w", encoding="utf-8").write(prev.rstrip() + ("\n\n" if prev.strip() else "") + "\n".join(lines) + "\n")
    print("\n".join(lines) or "콘텐츠 변경 없음")


if __name__ == "__main__":
    main()

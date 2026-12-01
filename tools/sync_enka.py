# 공개 게임 데이터 자동 갱신 (GitHub Actions에서 하루 두 번 · 내 컴퓨터에서도 실행 가능)
#
# 1) EnkaNetwork/API-docs (게임 데이터 공개 저장소)
#    - store/zzz/avatars.json      : 에이전트 id · 등급 · 특성 · 속성 · 아이콘 번호
#    - store/zzz/locs.json         : 한국어 · 영어 이름
#    - tooltip-data/zzz/KR|EN/...  : 추가 능력(발동 조건 · 효과) 한국어/영어 원문, 패링 지원 여부
# 2) seriaati/ZenlessAssetScrape data/agent_data.json : 진영(faction)
# 3) 아이콘: assets-src/manual/<id>.png(직접 넣기) → enka.network 원형 아이콘 순서로 받아 256px WebP로 저장
#
# 사람이 고치는 값(ver · tier · limited · obtain · note 등)은 그대로 두고, 위 공식 값만 덮어씀.
# 새 에이전트는 "auto": true 로 추가 → 편성 · 도감에 바로 나옴. 결과는 tools/.sync-report.md
import json, os, re, sys, io, time, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "src", "data")
IMG = os.path.join(ROOT, "public", "img", "agents")
MANUAL = os.path.join(ROOT, "assets-src", "manual")
CACHE = os.path.join(ROOT, "tools", ".cache")
ENKA = "https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/"
FACTION_SRC = "https://raw.githubusercontent.com/seriaati/ZenlessAssetScrape/main/data/agent_data.json"
ICON = "https://enka.network/ui/zzz/{}.png"
OFFLINE = "--offline" in sys.argv

ATTR = {"Physics": "physical", "Fire": "fire", "Ice": "ice", "Elec": "electric", "Ether": "ether", "Wind": "wind", "Lumen": "lumen"}
SUB = {"FireFrost": ("ice", "frost"), "AuricEther": ("ether", "auric"), "ZhenZhenAssault": ("physical", "honed")}
SPEC = {"Attack": "attack", "Stun": "stun", "Anomaly": "anomaly", "Support": "support", "Defense": "defense", "Rupture": "rupture", "Armorer": "armorer"}
FACTION = {
    "Cunning Hares": "cunning", "Victoria Housekeeping Co.": "victoria", "Belobog Heavy Industries": "belobog",
    "Sons of Calydon": "calydon", "Hollow Special Operations Section 6": "section6", "New Eridu Public Security": "publicsec",
    "Obol Squad": "obol", "Stars of Lyra": "lyra", "Mockingbird": "mockingbird", "Yunkui Summit": "yunkui",
    "Spook Shack": "spook", "Krampus Compliance Authority": "krampus", "Angels of Delusion": "angels",
    "Phaethon": "phaethon", "Roscaelifer": "roscaelifer", "Covenant of Dayat": "dayat",
}
SLUG = {"Soldier 0 - Anby": "anby0", "Starlight - Billy": "billy-starlight", "Orphie & Magus": "orphie", "Astra Yao": "astra",
        "Zhu Yuan": "zhuyuan", "Ju Fufu": "jufufu", "Pan Yinhu": "panyinhu", "Ye Shunguang": "yeshunguang",
        "Nangong Yu": "nangongyu", "Soldier 11": "soldier11", "Jane": "jane"}

report = {"new": [], "changed": [], "warn": [], "noimg": []}
LIVE = None
ZZZBP = "https://raw.githubusercontent.com/LoTwT/zzzbp/main/"


def max_ver(cs):
    vs = [c.get("ver", "") for c in cs if re.match(r"^\d+\.\d+$", str(c.get("ver", "")))]
    return max(vs, key=lambda v: tuple(map(int, v.split(".")))) if vs else "?"


def live_version():
    try:
        v = json.loads(get("https://static.nanoka.cc/manifest.json"))["zzz"]["live"]
        m = re.match(r"^(\d+\.\d+)", str(v))
        return m.group(1) if m else None
    except Exception:
        return None


def get(url, binary=False, retries=2):
    for i in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "ZZZAT-sync/1.0 (+github.com/Real-Sesame/ZZZAT)"})
            with urllib.request.urlopen(req, timeout=30) as r:
                b = r.read()
            return b if binary else b.decode("utf-8")
        except Exception as e:
            if i == retries:
                raise
            time.sleep(1.5)


def cached_json(rel, url):
    p = os.path.join(CACHE, rel)
    if not OFFLINE:
        try:
            txt = get(url)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            open(p, "w", encoding="utf-8").write(txt)
        except Exception as e:
            if not os.path.exists(p):
                report["warn"].append(f"{url} 받기 실패: {e}")
                return None
    if not os.path.exists(p):
        return None
    return json.load(open(p, encoding="utf-8"))


def clean(s):
    s = re.sub(r"<IconMap:[^>]*>", "", s or "")
    s = re.sub(r"<Term:\d+></Term>", "", s)
    s = re.sub(r"</?[a-zA-Z][^>]*>", "", s)
    return s.strip()


def parse_cond(en):
    c = en.lower()
    return {
        "attr": "same attribute" in c or ("attribute" in c and "same" in c),
        "faction": "faction" in c,
        "specs": [v for k, v in SPEC.items() if re.search(r"\b" + k.lower() + r"\b", c)],
        "parry": "defensive assist" in c,
    }


def slug(en):
    if en in SLUG:
        return SLUG[en]
    return re.sub(r"[^a-z0-9]+", "", en.lower())


def save_icon(cid, icon_name):
    os.makedirs(IMG, exist_ok=True)
    out = os.path.join(IMG, cid + ".webp")
    src = None
    for ext in ("png", "jpg", "jpeg", "webp"):
        p = os.path.join(MANUAL, f"{cid}.{ext}")
        if os.path.exists(p):
            src = ("manual", open(p, "rb").read())
            break
    if not src and os.path.exists(out):
        return "keep"
    if not src and not OFFLINE and icon_name:
        try:
            src = ("enka", get(ICON.format(icon_name), binary=True))
        except Exception:
            src = None
    if not src and not OFFLINE and icon_name:
        # 예비: zzzbp 저장소의 게임 아이콘(얼굴 자른 판). 폴더 이름이 바뀌어도 catalog.json에서 읽음
        try:
            rev = json.loads(get(ZZZBP + "shared/agents/catalog.json"))["imageAssets"]["revision"]
            n = icon_name.replace("IconRoleCircle", "")
            src = ("zzzbp", get(ZZZBP + f"public/images/agents/{rev}/IconRoleCrop{n}.webp", binary=True))
        except Exception:
            src = None
    if not src:
        return None
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(src[1])).convert("RGBA")
        bb = im.getbbox()
        if bb:
            im = im.crop(bb)
        w, h = im.size
        side = min(w, h)
        im = im.crop(((w - side) // 2, 0, (w - side) // 2 + side, side)).resize((256, 256), Image.LANCZOS)
        im.save(out, "WEBP", quality=86, method=6)
        return src[0]
    except Exception as e:
        report["warn"].append(f"{cid} 아이콘 편집 실패: {e}")
        return None


def main():
    global LIVE
    LIVE = None if OFFLINE else live_version()
    chp = os.path.join(DATA, "characters.json")
    ch = json.load(open(chp, encoding="utf-8")) if os.path.exists(chp) else {"list": []}
    old = {c["gid"]: c for c in ch["list"] if "gid" in c}

    av = cached_json("avatars.json", ENKA + "store/zzz/avatars.json")
    locs = cached_json("locs.json", ENKA + "store/zzz/locs.json")
    fac = cached_json("agent_data.json", FACTION_SRC) or {}
    if not av or not locs:
        report["warn"].append("Enka 데이터를 못 읽어 데이터를 그대로 둡니다.")
        return finish(ch, chp, changed=False)
    ko, en = locs.get("ko", {}), locs.get("en", {})

    out = []
    for gid, a in sorted(av.items(), key=lambda kv: int(kv[0])):
        g = int(gid)
        nm_en = en.get(a["Name"], "") or ""
        nm_ko = (ko.get(a["Name"], "") or nm_en).replace("「", "").replace("」", "")
        if not nm_en:
            report["warn"].append(f"{gid}: 이름 없음")
            continue
        tk = cached_json(f"KR/{gid}.json", ENKA + f"tooltip-data/zzz/KR/Avatars/{gid}.json") or {}
        te = cached_json(f"EN/{gid}.json", ENKA + f"tooltip-data/zzz/EN/Avatars/{gid}.json") or {}
        els = a.get("ElementTypes", [])
        attr, sub = None, None
        for e in els:
            if e in SUB:
                attr, sub = SUB[e]
        for e in els:
            if e in ATTR and not attr:
                attr = ATTR[e]
        if not attr:
            report["warn"].append(f"{nm_en}: 모르는 속성 {els}")
        spec = SPEC.get(a.get("ProfessionType"))
        if not spec:
            report["warn"].append(f"{nm_en}: 모르는 특성 {a.get('ProfessionType')}")
        f_en = (fac.get(gid) or {}).get("faction")
        faction = FACTION.get(f_en or "", "unknown")
        if faction == "unknown":
            report["warn"].append(f"{nm_en}: 진영 미확인({f_en})")

        aa_en = ((te.get("CoreSkill") or {}).get("MathSkill") or {})
        aa_ko = ((tk.get("CoreSkill") or {}).get("MathSkill") or {})
        cond_en = clean(aa_en.get("Description", "")).split("\n")[0]
        ko_lines = clean(aa_ko.get("Description", "")).split("\n")
        parry = any("Defensive Assist" in (v.get("Title") or "") for grp in (te.get("SkillDescriptions") or {}).values() for v in grp.values() if isinstance(v, dict))

        prev = old.get(g, {})
        c = {
            "id": prev.get("id") or slug(nm_en),
            "gid": g,
            "name": nm_ko,
            "nameEn": nm_en,
            "rank": "S" if a.get("Rarity") == 4 else "A",
            "spec": spec,
            "attr": attr,
        }
        if sub:
            c["sub"] = sub
        c["faction"] = faction
        c["parry"] = bool(parry)
        c["syn"] = parse_cond(cond_en) if cond_en else prev.get("syn", {"attr": False, "faction": False, "specs": [], "parry": False})
        c["aa"] = {"name": re.sub(r"^추가 능력[:：]\s*", "", aa_ko.get("Title", "")) or prev.get("aa", {}).get("name", ""),
                   "cond": ko_lines[0] if ko_lines and ko_lines[0] else prev.get("aa", {}).get("cond", ""),
                   "desc": "\n".join(ko_lines[1:]).strip() or prev.get("aa", {}).get("desc", "")}
        icon = re.sub(r"^.*/|\.png$", "", a.get("CircleIcon", ""))
        c["icon"] = icon
        # 사람이 넣는 값 유지
        for k in ("ver", "tier", "limited", "obtain", "note", "free"):
            if k in prev:
                c[k] = prev[k]
        if not prev:
            c["auto"] = True
            c["ver"] = LIVE or max_ver(old.values())  # 새 에이전트 = 지금 라이브 버전 출시로 봄
            if c["rank"] == "S":
                c["limited"] = True  # 상시 S급은 출시 초기 6명뿐이라 새 S급은 한정으로 봄
            report["new"].append(f"{nm_ko} ({nm_en}, {c['rank']}급 {spec} · {attr} · {faction})")
        elif prev.get("auto"):
            c["auto"] = True
        if prev:
            diff = [k for k in ("name", "rank", "spec", "attr", "faction", "syn") if prev.get(k) != c.get(k)]
            if diff:
                report["changed"].append(f"{nm_ko}: {', '.join(diff)}")
        st = save_icon(c["id"], icon)
        if not st:
            report["noimg"].append(c["id"])
        out.append(c)

    ch["list"] = out
    ch["_note"] = ch.get("_note") or "에이전트 목록. 공식 값(이름 · 등급 · 특성 · 속성 · 진영 · 추가 능력)은 tools/sync_enka.py가 덮어쓰고, ver · tier · limited · obtain · note는 사람이 고친 값을 유지."
    ch["updated"] = time.strftime("%Y-%m-%d")
    finish(ch, chp, changed=True)


def finish(ch, chp, changed):
    if changed:
        open(chp, "w", encoding="utf-8").write(json.dumps(ch, ensure_ascii=False, indent=1) + "\n")
        idx = {"updated": time.strftime("%Y-%m-%d"), "agents": {}}
        if os.path.isdir(IMG):
            for f in sorted(os.listdir(IMG)):
                if f.endswith(".webp"):
                    idx["agents"][f[:-5]] = f"img/agents/{f}"
        open(os.path.join(ROOT, "public", "img", "index.json"), "w", encoding="utf-8").write(json.dumps(idx, ensure_ascii=False, indent=1) + "\n")
    lines = []
    if report["new"]:
        lines += ["### 새 에이전트 (자동 추가 · ver/tier 확인 필요)"] + [f"- {x}" for x in report["new"]] + [""]
    if report["changed"]:
        lines += ["### 공식 정보로 고친 항목"] + [f"- {x}" for x in report["changed"]] + [""]
    if report["warn"]:
        lines += ["### 경고"] + [f"- {x}" for x in report["warn"]] + [""]
    if report["noimg"]:
        lines += ["### 아이콘 없는 에이전트 (이니셜로 표시)", "- " + ", ".join(report["noimg"]), ""]
    open(os.path.join(ROOT, "tools", ".sync-report.md"), "w", encoding="utf-8").write("\n".join(lines) or "변경 없음\n")
    print("\n".join(lines) or "변경 없음")


if __name__ == "__main__":
    main()

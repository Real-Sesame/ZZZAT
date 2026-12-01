# 공개 게임 데이터 자동 갱신 (GitHub Actions에서 3시간마다 · 내 컴퓨터에서도 실행 가능)
#
# 1) EnkaNetwork/API-docs (게임 데이터 공개 저장소)
#    - store/zzz/avatars.json      : 에이전트 id · 등급 · 특성 · 속성 · 아이콘 번호
#    - store/zzz/locs.json         : 한국어 · 영어 이름
#    - tooltip-data/zzz/KR|EN/...  : 추가 능력(발동 조건 · 효과) 한국어/영어 원문, 패링 지원 여부
# 2) seriaati/ZenlessAssetScrape data/agent_data.json : 진영(faction)
# 3) 출시 예정 에이전트: nanoka 테스트 서버 데이터(static.nanoka.cc, manifest의 latest)에서 아직 출시 안 된 에이전트를
#    이름 · 등급 · 특성 · 속성 · 진영 · 추가 능력까지 읽어 "upcoming": true로 추가. 출시 버전은 테스트 빌드 목록에서 처음 나온 버전
# 4) 아이콘: assets-src/manual/<id>.png(직접 넣기) → enka.network → nanoka → zzzbp 순서로 받아 256px WebP로 저장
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
NANOKA = "https://static.nanoka.cc"
NANOKA_ICON = NANOKA + "/assets/zzz/{}.webp"
ELEM_N = {200: "physical", 201: "fire", 202: "ice", 203: "electric", 204: "wind", 205: "ether", 206: "lumen", 207: "lumen"}
SPEC_N = {1: "attack", 2: "stun", 3: "anomaly", 4: "support", 5: "defense", 6: "rupture", 7: "armorer"}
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

report = {"new": [], "changed": [], "warn": [], "noimg": [], "upcoming": [], "released": []}
LIVE = None
EXTRA_FAC = {}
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
        try:
            src = ("nanoka", get(NANOKA_ICON.format(icon_name), binary=True))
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


def find_aa(detail):
    """nanoka 상세의 passive.level 중 마지막 레벨에서 '추가 능력' 이름 · 설명."""
    lv = ((detail.get("passive") or {}).get("level") or {})
    if not lv:
        return "", ""
    last = lv[sorted(lv, key=lambda k: int(k) if str(k).isdigit() else 0)[-1]]
    names, descs = last.get("name") or [], last.get("desc") or []
    for n, d in zip(names, descs):
        if re.search(r"Additional Ability|추가 능력", n or ""):
            return n, d
    return "", ""


def upcoming_agents(released, old, extra_fac):
    """테스트 서버 데이터에만 있는(아직 출시 안 된) 에이전트."""
    if OFFLINE:
        return [c for c in old.values() if c.get("upcoming") and c["gid"] not in released]
    try:
        man = json.loads(get(NANOKA + "/manifest.json"))["zzz"]
        beta, live = man["latest"], man["live"]
        bc = json.loads(get(f"{NANOKA}/zzz/{beta}/character.json"))
    except Exception as e:
        report["warn"].append(f"출시 예정 데이터 받기 실패 → 기존 목록 유지: {e}")
        return [c for c in old.values() if c.get("upcoming") and c["gid"] not in released]
    new_ids = sorted(int(k) for k in bc if k.isdigit() and int(k) not in released and int(k) < 5000)
    if not new_ids:
        return []
    # 출시 버전: 버전(3.4, 3.5 …)별 첫 테스트 빌드에 처음 나온 버전
    first = {}
    for v in man.get("available", []):
        mv = re.match(r"^(\d+\.\d+)", v)
        if mv and mv.group(1) != live and mv.group(1) not in first:
            first[mv.group(1)] = v
    seen = {}
    for mv in sorted(first, key=lambda x: tuple(map(int, x.split(".")))):
        try:
            ids = json.loads(get(f"{NANOKA}/zzz/{first[mv]}/character.json")).keys()
        except Exception:
            continue
        for i in new_ids:
            if str(i) in ids and i not in seen:
                seen[i] = mv
    out = []
    for gid in new_ids:
        e = bc[str(gid)]
        prev = old.get(gid, {})
        try:
            den = json.loads(get(f"{NANOKA}/zzz/{beta}/en/character/{gid}.json"))
            dko = json.loads(get(f"{NANOKA}/zzz/{beta}/ko/character/{gid}.json"))
        except Exception as ex:
            report["warn"].append(f"출시 예정 {gid} 상세 실패: {ex}")
            if prev:
                out.append(prev)
            continue
        en = den.get("name") or e.get("en") or ""
        ko = dko.get("name") or e.get("ko") or ""
        placeholder = en.startswith("Avatar_") or not en
        name = f"신규 에이전트 {gid}(이름 미정)" if placeholder or ko.startswith("Avatar_") else ko
        camp_en = next(iter((den.get("camp") or {}).values()), "")
        camp_ko = next(iter((dko.get("camp") or {}).values()), "")
        faction = FACTION.get(camp_en) or (re.sub(r"[^a-z0-9]+", "", camp_en.lower()) or "unknown")
        if faction not in FACTION.values() and faction != "unknown":
            extra_fac[faction] = {"name": camp_ko or camp_en, "en": camp_en}
        aa_en_n, aa_en_d = find_aa(den)
        aa_ko_n, aa_ko_d = find_aa(dko)
        cond_en = clean(aa_en_d).split("\n")[0]
        ko_lines = clean(aa_ko_d).split("\n")
        parry = "Defensive Assist" in json.dumps(den.get("skill") or {}, ensure_ascii=False)
        attr = ELEM_N.get(e.get("element"), "physical")
        sub_ko = ((dko.get("special_element_type") or {}).get("name") or "")
        cid = prev.get("id") if prev.get("id") and not (prev["id"].startswith("agent") and not placeholder) else ("agent%d" % gid if placeholder else slug(en))
        c = {"id": cid, "gid": gid, "name": name, "nameEn": en if not placeholder else f"Unannounced {gid}",
             "rank": "S" if e.get("rank") == 4 else "A", "spec": SPEC_N.get(e.get("type"), "attack"), "attr": attr}
        if sub_ko:
            c["subName"] = sub_ko
        c.update({"faction": faction, "parry": parry, "syn": parse_cond(cond_en) if cond_en else {"attr": False, "faction": False, "specs": [], "parry": False},
                  "aa": {"name": re.sub(r"^추가 능력[:：]\s*", "", aa_ko_n), "cond": ko_lines[0] if ko_lines else "", "desc": "\n".join(ko_lines[1:]).strip()},
                  "icon": f"IconRoleCircle{gid}" if not e.get("icon") else e["icon"].replace("IconRole", "IconRoleCircle"),
                  "ver": seen.get(gid) or prev.get("ver") or "?", "upcoming": True})
        if c["rank"] == "S":
            c["limited"] = True
        for k in ("tier", "obtain", "note"):
            if k in prev:
                c[k] = prev[k]
        if not prev:
            report["upcoming"].append(f"{c['name']} ({c['nameEn']}, {c['rank']}급 {c['spec']} · {attr} · {camp_ko or faction}, {c['ver']} 예정)")
        if not save_icon(c["id"], c["icon"]):
            report["noimg"].append(c["id"])
        out.append(c)
    return out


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
            "id": prev.get("id") if prev.get("id") and not prev["id"].startswith("agent") else slug(nm_en),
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
        if prev.get("upcoming"):
            report["released"].append(f"{nm_ko} — 출시 예정 → 출시됨")
        if prev:
            diff = [k for k in ("name", "rank", "spec", "attr", "faction", "syn") if prev.get(k) != c.get(k)]
            if diff:
                report["changed"].append(f"{nm_ko}: {', '.join(diff)}")
        st = save_icon(c["id"], icon)
        if not st:
            report["noimg"].append(c["id"])
        out.append(c)

    out += upcoming_agents({c["gid"] for c in out}, old, EXTRA_FAC)
    ch["list"] = out
    ch["_note"] = ch.get("_note") or "에이전트 목록. 공식 값(이름 · 등급 · 특성 · 속성 · 진영 · 추가 능력)은 tools/sync_enka.py가 덮어쓰고, ver · tier · limited · obtain · note는 사람이 고친 값을 유지."
    ch["updated"] = time.strftime("%Y-%m-%d")
    add_factions(ch.pop("factions_extra", {}) or EXTRA_FAC)
    finish(ch, chp, changed=True)


def add_factions(extra):
    """처음 보는 진영(콜라보 등)을 meta.json에 자동 추가."""
    if not extra:
        return
    mp = os.path.join(DATA, "meta.json")
    meta = json.load(open(mp, encoding="utf-8"))
    have = {f["id"] for f in meta["factions"]}
    added = False
    for fid, f in extra.items():
        if fid not in have:
            meta["factions"].insert(len(meta["factions"]) - 1, {"id": fid, "name": f["name"], "en": f["en"]})
            report["warn"].append(f"새 진영 자동 추가: {f['name']} ({f['en']})")
            added = True
    if added:
        open(mp, "w", encoding="utf-8").write(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")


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
    if report["released"]:
        lines += ["### 출시 예정 → 출시"] + [f"- {x}" for x in report["released"]] + [""]
    if report["upcoming"]:
        lines += ["### 출시 예정 에이전트 추가"] + [f"- {x}" for x in report["upcoming"]] + [""]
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

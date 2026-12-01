# ZZZAT 데이터 스키마 (v0.1, 2026-12-01)

게임 데이터는 모두 `src/data/*.json`에 있고, 화면 코드는 읽기만 한다.

## 공통 id
- 속성 `attr`: `physical`(물리) `fire`(불) `ice`(얼음) `electric`(전기) `ether`(에테르) `wind`(바람) `lumen`(루멘)
- 특수 속성 `sub`: `frost`(서리, 얼음 취급) `auric`(현묵, 에테르 취급) `honed`(특수 물리)
- 특성 `spec`: `attack`(강공) `stun`(격파) `anomaly`(이상) `support`(지원) `defense`(방어) `rupture`(명파) `armorer`(단조)
- 역할(자동 편성용, 특성에서 계산): 딜러 = 강공 · 이상 · 명파 · 단조 / 격파 / 보조 = 지원 · 방어
- 진영 `faction`: `meta.json`의 `factions[].id`
- `confidence`: `official` / `community` / `estimate` (화면 배지), `sources`: `meta.json`의 `sources[].id`

## characters.json (자동 갱신: `tools/sync_enka.py`)
| 필드 | 설명 | 갱신 |
|---|---|---|
| `id` `gid` | 슬러그 · 게임 내 에이전트 번호 | 자동(처음 한 번) |
| `name` `nameEn` | 한국어 · 영문 이름 | 자동 |
| `rank` | `S` / `A` | 자동 |
| `spec` `attr` `sub` | 특성 · 속성 · 특수 속성 | 자동 |
| `faction` | 진영 | 자동 |
| `parry` | 패링 지원 가능(카이사르 추가 능력 조건에 씀) | 자동 |
| `syn` | 추가 능력 발동 조건 `{attr, faction, specs[], parry}` — 하나라도 맞는 동료가 있으면 발동 | 자동(영문 조건문 해석) |
| `aa` | 추가 능력 `{name, cond, desc}` 한국어 원문 | 자동 |
| `icon` | EnkaNetwork 아이콘 파일 이름 | 자동 |
| `ver` | 출시 버전(전투력 추정에 씀) | 사람 |
| `tier` | `S`/`A`/`B`/`C` — 넣으면 등급 · 출시 버전 추정 대신 이 값을 씀 | 사람(선택) |
| `limited` `free` `obtain` `note` | 한정 여부 · 무료 획득 경로 등 | 사람(선택) |
| `auto` | 새로 자동 추가돼 검토 전. 검토 후 지움 | 자동 → 사람 |

## contents.json
`modes[]` = 위험한 강습전(`deadly`) · 시유 방어전(`shiyu`) · 자유 편성(`free`).
- `period` `version` `rule`: 화면 표시
- `buffs[]`(강습전처럼 모든 방에 공통으로 고르는 버프): `{id, name, desc, favor:{specs, attrs}}`
- `stages[]`(방 3개, 순서대로 1~3파티): `name` · `weak[]` 약점 · `resist[]` 저항 · `favor{specs, attrs}` 버프가 유리하게 보는 특성 · 속성 · `avoid{specs}` 불리한 특성 · `buff` `tip` 설명
- `extra`: 역경 모드처럼 따로 도는 1파티 보스(표시만)

`deadly` · `shiyu`는 `tools/sync_contents.py`가 하루 두 번 통째로 다시 쓴다(`auto: true`, `start` · `end`, `source`). `rule`(설명 문장)만 유지되고, `free`는 손대지 않는다. 손으로 고쳐도 다음 갱신 때 덮어쓰이니 고칠 게 있으면 스크립트의 판별 낱말(SPEC_WORDS · ATTR_WORDS)을 고친다.

## teams.json
`members`(3명, 첫 번째가 메인) · `swaps[{out,in}]` · `top`(홈 노출) · `note` · `confidence` · `sources`. 자동 편성에서 일치하면 가점.

## builder-rules.json
`composition`(구성) · `ability`(추가 능력) · `stage`(약점 · 저항) · `buff`(콘텐츠 버프) · `power`(전투력 추정) · `presetMatch`. 숫자만 바꾸면 결과가 바뀐다.

## 검증
`npm run check` = `python3 tools/validate.py src/data`

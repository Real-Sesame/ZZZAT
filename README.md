# 젠존제 AUTO TEAM MAKER (ZZZAT)

[띵조 AUTO TEAM MAKER](https://real-sesame.github.io/-/)의 **젠레스 존 제로** 버전입니다. 보유 에이전트만 체크하면 **위험한 강습전 · 시유 방어전**의 방 3개에 맞춰 **겹치지 않는 3파티**를 추가 능력 발동 · 구성 · 약점 속성 · 콘텐츠 버프로 자동 편성합니다.
구조는 띵조 ATM · Azuru_P와 같습니다(Vite + GitHub Actions 배포).

주소: https://real-sesame.github.io/ZZZAT/

## 기능
- **파티 편성** `/builder` — 콘텐츠 탭(위험한 강습전 · 시유 방어전 · 자유 편성), 방마다 보스 · 약점 · 저항 · 버프 자동 반영, 1~3파티, 파티별 메인 고정, 에이전트 직접 교체(교체하면 그 파티 고정), 📌 고정, 다른 후보, 에이전트마다 **추가 능력 ✓/✗**(누가 켜 줬는지 표시), 공유 링크(`?mode=deadly&o=<보유id.>&p=<파티수>`), 편성 텍스트 복사
- **이번 콘텐츠** `/content` — 강습전 · 시유 방별 보스 · 약점 · 저항 · 버프 · 딜러 후보를 한 화면에
- **에이전트** `/agents` · `/agent/<id>` — 특성 · 속성 · 진영 · 추가 능력(한국어 원문) · 켜 주는 동료 · 켜 주는 대상 · 추천 편성
- **추가 능력 · 진영** `/synergy` — 조건 종류, 속성별 · 진영별 에이전트, 전체 조건표
- **가이드** `/guide`

## 자동 편성 방식 (`src/builder.js`)
1. 보유 에이전트로 가능한 3인 조합(최대 수만 개)을 방마다 채점하고, 겹치지 않는 조합 중 **기대 점수 합이 가장 큰 것**을 고릅니다. 고정한 파티는 그대로 두고 나머지만 다시 계산합니다.
2. **실전 데이터가 우선**: 지금 방 보스와 같은 보스가 나온 과거 기간의 Prydwen 통계(`usage.json`)에서 그 조합의 평균 점수를 '그 기간 상위 조합 대비 %'로 바꿔 기대 점수(상위 = 100)로 씁니다. 최근 기간일수록, 사용률이 높을수록 더 믿습니다.
3. **돌파 반영**: 편성의 한정 S급이 모두 1돌 이상이면 1돌 유저 통계(`avg_round_m1`)를 쓰고, 메인이 한정 S급 0돌이면 소폭 감점, 2돌 이상은 돌마다 소폭 가점.
4. 그 보스 기록이 없는 조합은 전체 인기 조합 통계 → 그것도 없으면 추가 능력 · 구성 · 약점 · 버프로 매긴 **추정 점수**(상한 62)를 씁니다. 그래서 실전에서 검증된 조합이 먼저 나옵니다.
5. 파티 카드마다 **이 보스 인기 조합 TOP 8**(보유 · 미보유 · 다른 파티 사용 중 표시, '이 조합 쓰기' 버튼)과 점수 근거가 나옵니다.
6. 가중치는 `src/data/builder-rules.json`(`scoring.data`)에서만 바꾸면 됩니다.

## 데이터 고치기
```
src/data/meta.json          속성 · 특성 · 진영 이름 · 출처 · 버전
src/data/characters.json    에이전트(자동 갱신) + 사람이 넣는 ver · tier · limited
src/data/contents.json      강습전 · 시유 방(보스 · 약점 · 저항 · 버프 · 기간) — 자동 갱신
src/data/teams.json         추천 3인 편성
src/data/guide.json         가이드
src/data/builder-rules.json 자동 편성 점수표
```
- 필드 설명은 `docs/SCHEMA.md`. 고친 뒤 `npm run check`로 참조 오류를 확인합니다(배포 때도 자동 점검, 오류가 있으면 배포가 멈춤).

## 자동 갱신 (공개 게임 데이터)
`게임 데이터 자동 갱신` 워크플로(`.github/workflows/sync.yml`)가 **3시간마다(한국 시간 00:17 · 03:17 · 06:17 …)** 돌고, **Actions → 게임 데이터 자동 갱신 → Run workflow**로 바로 돌릴 수도 있습니다.

| 항목 | 자동 | 출처 |
|---|---|---|
| 에이전트 목록 · 이름 · 등급 · 특성 · 속성 · 추가 능력(조건 · 효과) | ✅ | [EnkaNetwork/API-docs](https://github.com/EnkaNetwork/API-docs) `store/zzz` · `tooltip-data/zzz/KR·EN` |
| 진영 | ✅ | [ZenlessAssetScrape](https://github.com/seriaati/ZenlessAssetScrape) `agent_data.json` |
| 새 에이전트(출시 버전 · 한정 여부 포함) | ✅ | 위와 같음. 출시 버전은 nanoka 라이브 버전, 새 S급은 한정 |
| 아이콘 | ✅ | `assets-src/manual/<id>.png`(직접 넣기) → EnkaNetwork 원형 아이콘 → zzzbp 저장소 아이콘 |
| **강습전 · 시유 기간 · 보스 · 약점 · 저항 · 버프 · 역경 모드** | ✅ | 1순위 nanoka(`static.nanoka.cc`, 한국어 → 영어) · 2순위 npm `@randomplay/data` + [ShiyuStats](https://github.com/LvlUrArti/ShiyuStats) 기간표 |
| 버프가 유리하게 보는 특성 · 속성, 속성 이상이 약한 보스 | ✅ | 위 버프 · 기믹 문장에서 자동 판별 |
| **실전 조합(보스별 사용률 · 평균 점수 · 1돌 유저 기준)** | ✅ | [ShiyuStats](https://github.com/LvlUrArti/ShiyuStats) 기간표 + [ShiyuDataProcessed](https://huggingface.co/datasets/LvlUrArti/ShiyuDataProcessed)(Prydwen 통계) |
| 게임 버전 표시 · 갱신 날짜 | ✅ | 위 데이터 |
| 추천 편성(`teams.json`) · 진영 한국어 이름(`meta.json`) · `tier` | ✋ 사람 | 공개 데이터에 없음. 없어도 자동 편성은 동작 |

- 바뀌면 커밋 → 사이트 재배포 → 새 에이전트 · 경고가 있으면 **`[자동] 데이터 검토 필요` 이슈**가 열리고, 없으면 자동으로 닫힙니다. 실행 결과는 Actions 실행 화면의 요약에도 나옵니다.
- 콘텐츠 출처가 모두 실패하면 기존 데이터를 그대로 두고, 기간이 지난 콘텐츠에는 화면에 **'기간 지남 · 갱신 대기'** 표시가 붙습니다(그동안은 자유 편성).
- `main`이 아닌 브랜치에서 Run workflow를 누르면 그 브랜치에만 커밋하고 배포 · 이슈는 건너뜁니다(시험용).
- 내 컴퓨터: `python3 tools/sync_enka.py`(`--offline`이면 캐시만), `python3 tools/sync_contents.py`(`--npm`이면 2순위만).

## 데이터 기준
- 에이전트: 3.3 버전까지 62명(2026-12-01 공개 데이터 기준). 클라렛 · 록시 · 세베리안 · 피닉스 아이콘은 첫 자동 갱신 때 받습니다(그 전엔 이니셜).
- 콘텐츠: 지금 기간을 자동으로 받습니다(이 PR 시점: 강습전 3.3.3 11/20 ~ 12/02, 시유 5방어선 3.3.3 11/27 ~ 12/11). 보스 이름 · 버프 문구는 데이터 원문이라 한국어가 없으면 영어로 나옵니다.
- 진영 한국어 표기 중 일부(스타즈 오브 리라 · 스푸크 섁 · 망상 엔젤 · 다야트 맹약)는 인게임 표기와 다를 수 있습니다(`meta.json`에서 이름만 고치면 됨).
- 전투력은 등급 · 출시 버전 기준 추정입니다. 에이전트에 `tier`를 넣으면 그 값을 씁니다.

## 배포
1. `main`에 올리면 **사이트 배포** 워크플로가 데이터 점검 → Vite 빌드 → GitHub Pages 배포(1~2분).
2. 처음 한 번만: **Settings → Pages → Source = GitHub Actions**.

## 내 컴퓨터에서 보기
Node.js 설치 후 `npm install` → `npm run dev`.

---
팬이 만든 비공식 사이트입니다. 게임 명칭 · 이미지 · 데이터의 권리는 HoYoverse에 있습니다.

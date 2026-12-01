# 직접 넣는 에이전트 아이콘

자동 갱신이 아이콘을 못 받은 에이전트(또는 바꾸고 싶은 아이콘)는 여기에 이미지를 올리면,
`게임 데이터 자동 갱신` 워크플로가 바로 실행되어 256px 정사각 WebP로 편집해 `public/img/agents/`에 넣습니다.

| 파일 이름 | 쓰이는 곳 |
|---|---|
| `<id>.png` / `.jpg` / `.webp` | 카드 · 편성 · 상세 초상화 |

- `<id>`는 `src/data/characters.json`의 `id`입니다. 예: `severian.png`, `phoenix.webp`
- 직접 넣은 이미지가 자동으로 받는 이미지보다 우선합니다.
- 얼굴이 가운데 오는 정사각형에 가까운 이미지가 가장 잘 맞습니다.

현재 아이콘이 없는 에이전트 id(이니셜로 표시, 첫 자동 갱신 때 EnkaNetwork에서 받기를 시도): claret, roxy, severian, phoenix

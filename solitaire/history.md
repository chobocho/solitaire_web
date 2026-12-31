# 개발 이력

## 2026-12-31 — 2.2.0: 배경을 둘로 줄여 8.75MB → 5.63MB

- **요청** — 배포본이 너무 큼. 초록 펠트와 호두나무만 남기고 배경을 게임에서 제거.
- **한 일** — 배경 9장과 작은 그림을 뺌. 뺀 배경을 골라 두었던 사람은 초록 펠트로 시작. 11장은 모두 gamemaker 의 solitaire_art 묶음에 남아 있음. 되살리려면 src/theme.ts 와 tools/sync-assets.sh 의 목록을 고침.
- **타일로 쪼개기를 하지 않은 까닭** — 32픽셀 타일로 나눠 뒤집은 것까지 비슷한 칸(평균제곱오차 16 미만)을 합쳐 보니 펠트 1980칸 중 1971칸, 호두나무 1947칸이 남음. 줄어드는 양이 2~5%뿐임.
- **확인** — 단위 시험 43개, 브라우저 시험 4개, ← 단추 시험 27개, 화면 11가지 크기.

## 2026-12-31 — 2.1.0: 뒤로가기와 나가기

- **요청** — 뒤로가기를 눌렀을 때 나갈지 묻는 창이 빠져 있었음.
- **뒤로가기** — 열린 창부터 한 단계씩 닫고, 닫을 것이 없으면 "게임을 닫을까요?"(계속하기 / 닫기). 원카드의 leave.ts 방식: 누름 안에서만 기록을 네 칸 쌓음. 판에서는 묻기 전에 저장하고 시계를 멈춤. 앞 페이지가 없으면 "뒤로가기를 한 번 더 누르면 닫힙니다."라고 알림.
- **나가기 아이콘** — 시작 화면, 판, 결과 창의 오른쪽 위. 같은 것을 물음.
- **연출 도중** — 포기·승리 연출이 끝나도 묻는 창을 결과 창이 밀어내지 않고, 답한 다음에 나옴.
- **화면** — 아이콘이 늘어 좁은 전화기(420px 이하)에서는 제목을, 낮고 좁은 가로(760px 이하)에서는 아래 단추의 그림을 뺌. 짧은 알림을 시작 화면에서도 보이게 함.
- **확인** — 단위 시험 43개, 브라우저 시험 4개, 진짜 ← 단추로 누르는 시험(tests/e2e/back.cjs) 27개, 화면 11가지 크기.
- **확인하지 못한 것** — 진짜 전화기의 뒤로가기 손짓. 처음 열고 한 번도 누르지 않았거나 탭의 X 로 닫을 때는 브라우저의 제한으로 물을 수 없음.

## 2026-12-31 — 2.0.0: 새 디자인, 배경·카드 고르기, 손맛, 말풍선

- **요청** — gamemaker의 그림·소리·스킬로 솔리테어를 개선. 고스톱의 손맛, 원카드의 말풍선 UI, 배경·카드 앞뒷면 고르기, 화면 전체 디자인, release/index.html 이 나오는 build.sh.
- **꾸미기** — 설정 → 화면 꾸미기에서 배경 11가지, 앞면 3가지, 뒷면 6가지를 고르고 바로 반영·저장(localStorage solitaire.settings). 좁은 화면은 "큰 숫자"로 시작.
- **손맛** — 카드의 앞뒤 자리를 견줘 비행을 만드는 flights.ts 하나로 이동·뽑기·되돌리기·나눠 주기를 처리. 세기 셋(내려놓기, 파운데이션, 한 무늬 완성). 자동완성은 한 장씩.
- **화면** — index.html·css·renderer·main 을 다시 짬. 세로는 아래 단추, 가로는 위 한 줄. 창과 도움말은 지희·보희의 말풍선. 규칙, 시드, 저장 형식은 그대로.
- **배경** — 배경 오른쪽 아래에 찍혀 있던 생성기의 별 표시를 gamemaker 에서 구울 때 걷어냄.
- **빌드** — 뿌리의 build.sh → release/index.html(8.75MB). 예전 위치 solitaire/release/ 에서 옮김. 도구의 판 고정, 정규식으로 코드를 고치던 build-inline.cjs 를 tools/pack-release.cjs 로 바꾸고 빠진 에셋이 있으면 실패하게 함.
- **고친 버그** — 스톡 빠른 연타에서 두 번에 한 번이 더블탭으로 먹힘 / 포기한 판이 Space 나 창 닫기로 되살아남 / 끝난 판의 창이 새 판 위에 뜸 / 긴 줄이 화면 아래로 넘침 / 도움말이 열린 채 글쇠로 카드가 움직임 / 가만히 있어도 매 프레임 그림.
- **확인** — 단위 시험 43개. 브라우저 시험(tests/e2e/run.cjs): 솔버의 풀이를 마우스로 끝까지 두어 승리, 전화기 연타·끌기·이어하기, 쉬는 동안 0프레임, 꾸미기 저장, 포기, 자동완성. 화면 11가지 크기를 찍어 확인.
- **확인하지 못한 것** — 소리를 귀로 듣기, 진짜 전화기의 진동과 손맛, build.bat 의 Windows 실행.

## 2026-07-19 — 코드 리뷰 지적 버그 10건 + 개선 5건 전부 수정

### 버그 수정 (10건)
1. **다시 하기 동일 배열 재시작** — `SolitaireGame.deal()`에서 초기 배치를 `_initialDeal`로 스냅샷, `restart()` 추가. `main._doRestart` → 이펙트 후 `_restartSameDeal()`로 복원. IndexedDB 스냅샷에도 `initialDeal` 저장(이어하기 후에도 유지).
2. **Esc로 도움말 닫기** — `InputCallbacks.onEscapeModal` 추가, Esc 시 도움말/확인 팝업을 우선 닫음.
3. **N 키 시작 무음** — `_newGame()`/`_restartSameDeal()`에서 `sound.init()` 호출.
4. **한글 IME 단축키** — 키 매핑을 `e.key` → `e.code`(KeyS/KeyZ/Digit1…, Numpad1~7 포함)로 변경.
5. **키보드 부분 시퀀스 이동** — `_kbMovableCount`가 시퀀스 전체→1장까지 줄여가며 수락 가능한 최대 개수 탐색.
6. **웨이스트 더블클릭 히트 영역** — `_getDeckAt` 웨이스트 판정 폭을 fan-out 오프셋만큼 확장.
7. **승리 후 undo 차단** — `_undo()`가 play/pause 상태에서만 동작.
8. **확인 팝업 위 Esc 상태 꼬임** — #2로 팝업 우선 닫힘 + 확인 팝업 열림 시 `_togglePause` 무시.
9. **이펙트 중 카드 이중 표시** — `_animDecks`로 애니메이션 중인 덱 추적, `_drawBoard`에서 렌더 생략.
10. **애니메이션 프레임레이트 종속** — `performance.now()` dt 기반 물리 스텝 스케일(60fps 기준), dt 0.05s 클램프.

### 개선 (5건, 선택)
- iOS Safari: `sound.init()`/`play()`에서 suspended 시 `ctx.resume()`.
- `restore()` 무결성 검증(`_validateDecks`, 52장/중복) 후 실패 시 null 반환.
- 멀티터치: 드래그 시작 터치 `_activeTouchId` 추적, 두 번째 손가락 무시.
- `MoveCommand.stockCount` 제거(SavedMove 필드는 하위호환 위해 optional 유지).
- `void cardH`/`void this._rafId` 정리(`_rafId` 필드 제거).

### 검증
- `tsc --noEmit` 통과(strict/noUnusedLocals), `tsc` 빌드로 `dist/` 재생성.
- DOM-free 코어 로직 노드 테스트 12건 통과: restart 동일배열, serialize/restore 왕복, initialDeal 유지, 무결성 검증(중복·버전 거부).

## 2026-07-19 — 전체 코드 리뷰 및 Todo.md 갱신

- src/ 전체 8개 파일(2,738줄) + index.html 코드 리뷰 수행
- 요구사항 17개 충족 현황 점검: 15개 충족, 2개 부분 충족(키보드 부분 시퀀스 이동, F1 도움말 Esc 닫기)
- 버그 10건 발견하여 Todo.md에 체크리스트로 기록
  - 주요: "다시 하기"가 같은 배열로 재시작되지 않음, 한글 IME에서 단축키 미동작, N 키 시작 시 무음
- 개선 권장 5건 추가 (iOS AudioContext resume, 스냅샷 검증, 멀티터치 등)
- 코드 수정은 하지 않음 (리뷰만 수행)

## 2026-07-19 — 단일 파일 릴리스 빌드

### 작업 내용
`build.sh` / `build.bat`를 단일 자체 완결형 `index.html` 하나만 생성하도록 변경.
CSS·JS 번들·favicon·모든 이미지(70개 PNG)를 data URI로 인라인하여 외부 파일 의존 제거.

### 변경/추가된 파일
| 파일 | 설명 |
|------|------|
| `build.sh` | tsc 타입체크 → esbuild IIFE 번들 → 인라인 → `release/index.html` |
| `build.bat` | 위와 동일 흐름의 Windows 버전 |
| `build-inline.cjs` | CSS/JS/favicon/이미지 인라인 공유 스크립트 (sh·bat 공용) |

### 방식
- `esbuild`로 `src/main.ts` + 모든 모듈을 단일 IIFE로 번들
- `img/` 전체를 base64 data URI 맵(`globalThis.__IMG__`)으로 임베드
- `loadImages()`가 파일 대신 임베드된 data URI를 우선 사용하도록 번들 패치
- 결과: `release/index.html` (약 898KB), 외부 참조 0개 — 파일 하나로 실행

## 2026-04-11 — 초기 구현 (v1.0)

### 작업 내용
Android Solitaire 게임을 HTML5 Canvas + TypeScript 기반 웹 버전으로 포팅

### 구현된 파일
| 파일 | 설명 |
|------|------|
| `src/card.ts` | Card, Figure, CardNumber, Color 타입 (freecell 참조 재사용) |
| `src/deck.ts` | Deck 기반 클래스, FoundationDeck, TableauDeck, StockDeck, WasteDeck |
| `src/solitaire.ts` | 게임 로직 (deal, flipStock, moveCard, moveFromWaste, autoMoveToFoundation, undo, serialize/restore) |
| `src/renderer.ts` | Canvas 렌더링, 레이아웃 계산, 승리/패배 애니메이션 이펙트 |
| `src/input.ts` | 마우스/터치/키보드 입력 처리 |
| `src/sound.ts` | Web Audio API 기반 프로그래매틱 사운드 효과 |
| `src/storage.ts` | IndexedDB 기반 자동저장/불러오기 |
| `src/main.ts` | GameController, 타이머, UI 바인딩 |
| `index.html` | 게임 HTML 구조 |
| `css/style.css` | 반응형 스타일 |

### 주요 기능
- **게임 규칙**: 7열 태블로(킹만 빈 열 허용), 4개 파운데이션(A→K 같은 무늬), 스톡/웨이스트
- **입력**: 마우스 드래그, 터치 드래그, 더블클릭/더블탭 자동이동, 키보드 전체 지원
- **키보드 매핑**: S=스톡, D=웨이스트, Q/W/E/R=파운데이션, 1~7=태블로
- **Ctrl 오버레이**: Ctrl 누르는 동안 각 덱에 키 레이블 표시
- **F1 도움말**: 단축키 및 게임 규칙 설명
- **IndexedDB**: 브라우저 닫아도 이어하기 가능
- **승리 이펙트**: Foundation 카드들이 날아오르는 애니메이션
- **패배 이펙트**: 카드가 바람에 흩날리며 불타는 애니메이션
- **사운드**: Web Audio API로 합성된 카드 놓기/뒤집기/승리/패배/오류음
- **반응형**: 모바일(폴드 7 포함), 태블릿, 데스크톱 대응

### 참조
- Android 원본: `C:\github2\solitaire2\src\solitaire\app\src\`
- 참고 소스: `C:\github2\freecell\src\webgame\` (sound.ts, storage.ts 구조 재사용)

## 2026-11-21 — 릴리즈 빌드 단일 파일화 보완
- `build.sh`/`build.bat` 실행 시 `release/` 폴더를 먼저 삭제 후 재생성하도록 수정
- 이전 빌드의 잔여 파일(css, dist, img)이 사라지고 `release/index.html` 하나만 생성됨 (약 904KB, 외부 참조 없음)

## 2026-11-22 — 난이도 선택 1단계: 시드 기반 셔플 도입
- `src/rng.ts` 신규: mulberry32 시드 PRNG, `randomSeed()`
- `InitDeck(seed?)`, `SolitaireGame.deal(seed?)` 추가 및 `seed` getter 제공. 시드 생략 시 기존처럼 랜덤(시드는 기록됨)
- `tests/seed.test.mjs` 신규 (9개 통과). 실행: `tsc && node --test "tests/*.test.mjs"`
- 미반영: 시드의 IndexedDB 저장, UI 표시(게임 번호)
- 다음: 2단계 솔버 구현 → 3단계 난이도별 시드 목록 생성

## 2026-11-22 — 난이도 선택 2단계: 솔버 구현
- `src/solver.ts` 신규: 클론다이크 솔버(스톡 1장 뽑기, 재순환 무제한). 최선 우선 탐색 + 방문 상태 메모 + 안전한 파운데이션 자동 이동
- `solve(layout, {maxNodes})` → solved / unsolvable / unknown, 탐색 노드 수, 풀이 수순 반환. `layoutFromSeed(seed)` 제공
- solved는 실제 `SolitaireGame`에 재생해 승리까지 검증 (`tests/solver.test.mjs`, 전체 17개 통과)
- 한계: 파운데이션→태블로 이동은 탐색하지 않음. 시드 60개 중 약 절반만 풀이 확인(노드 한도 5천~3만), 나머지는 unknown
- 방침: 풀이가 확인된(solved) 시드만 모아 시드 목록으로 관리하므로 모든 판을 풀 필요는 없음. unknown은 제외
- 다음: 3단계 난이도 기준(풀이 수순 길이, 탐색 노드 수 등)으로 시드 목록 생성 스크립트 + UI 상/중/하 선택

## 2026-11-22 — 난이도 선택 3단계: 난이도별 시드 목록 + UI
- `src/difficulty.ts` 신규: 솔버 탐색 노드 수로 분류(하 ≤45, 중 ≤200, 상 >200), `pickSeed(난이도, rand, 제외시드)`
- `scripts/gen-seeds.mjs` 신규: 시드 1~3000을 풀어 풀이 확인된 시드만 `src/seeds.ts` 생성(하/중/상 각 300개, 약 3.5분). 재생성: `tsc && node scripts/gen-seeds.mjs`
- UI: 툴바에 난이도 선택(하/중/상/랜덤) 추가, localStorage 저장. 최근 30판 시드는 제외하여 중복 방지. 랜덤은 기존처럼 완전 무작위
- `tests/difficulty.test.mjs` 신규, 전체 23개 통과. release 단일 파일 빌드 확인(약 934KB)
- 미확인: 실제 브라우저 화면 동작. 미구현: 시드 IndexedDB 저장, 게임 번호 표시

## 2026-11-22 — 난이도별 시드 2000판씩으로 확대
- `node scripts/gen-seeds.mjs 1 40000 10000 2000` 으로 재생성(약 21분): 하/중/상 각 2000판, 총 6000판 (시드 약 1~13000 탐색)
- 기존 300판씩 목록은 `docs/seeds_300.md`에 기록으로 보존
- 전체 테스트 23개 통과, tsc/release 단일 파일 빌드 확인

## 2026-11-22 — 2000판씩 시드 목록 문서화
- `docs/seeds_2000.md` 신규: 현재 사용 중인 하/중/상 각 2000판 시드를 마크다운으로 기록 (1차 300판 기록은 `docs/seeds_300.md`)

## 2026-11-22 — 브라우저 실행 점검 + 게임 번호/난이도 표시
- 브라우저(localhost)에서 직접 실행: 난이도 선택, 새 게임, 이어하기, 콘솔 오류 없음 확인
- 개선: 헤더에 "판 #시드 난이도" 표시(예: `#1580 중`, 랜덤 게임은 "랜덤"). `difficultyOfSeed()` 추가
- 저장 스냅샷에 `seed` 추가(선택 항목): 이어하기 후에도 표시 유지, 옛 저장본은 "-"로 호환
- 테스트 25개 통과, 브라우저에서 새 게임/새로고침 후 이어하기 표시 확인
- 미확인: 좁은 화면(모바일)에서 헤더 항목 추가로 인한 줄바꿈/겹침

## 2026-11-22 — LFSR 시드 순환(한 바퀴 동안 중복 없음)
- `src/lfsr.ts` 신규: 11비트 최대주기 LFSR(x^11+x^9+1, 주기 2047). 목록 길이(2000)를 넘는 상태는 건너뛰어(cycle walking) 중복 시드 없이 2000판을 한 바퀴로 순환
- 난이도별 LFSR 상태 숫자 1개만 IndexedDB(`saves` 저장소, 키 `lfsr:난이도`)에 저장. DB 버전 변경/마이그레이션 없음. 저장값이 없으면 랜덤 위치에서 시작
- 새 게임 시작 시마다 전진(포기/패배한 판도 한 바퀴 동안은 재등장하지 않음). 기존 "최근 30판 제외"(localStorage)는 제거
- `tests/lfsr.test.mjs` 신규, 전체 31개 통과. 브라우저 확인: 상태 918→1837, 시드 #3587→#6950이 계산값과 일치
- 같은 커밋에 헤더 "판 #시드 난이도" 표시 포함

## 2026-11-22 — 모바일에서 자동완성 버튼 표시
- `style.css`: 600px 이하에서 `.btn-autocomplete`를 숨기던 규칙 제거
- 브라우저 확인(iframe으로 344/360/390/412/500px 측정): 모든 폭에서 버튼 표시, 가로 스크롤/겹침 없음. 버튼이 두 줄이 되어 헤더 높이 61→86px
- 참고: 400px 이하에서 스톡 개수 통계와 소리 버튼은 기존대로 숨김

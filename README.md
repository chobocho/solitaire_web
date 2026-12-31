# solitaire_web

HTML5 Canvas + TypeScript 기반 솔리테어 웹 게임

## 실행 방법

`./build.sh`가 만드는 `release/index.html`을 브라우저로 여시면 됩니다. 그림, 소리, 글꼴까지 모두 들어 있는 파일 하나라서 인터넷이 없어도 됩니다.

개발할 때는 `solitaire/` 폴더를 로컬 웹서버로 여세요. (`file://`에서는 ES 모듈이 동작하지 않습니다.)

## 빌드와 시험

```bash
./build.sh           # 타입 검사 → 묶기 → release/index.html (Windows: solitaire\build.bat)
./build.sh --test    # 단위 시험까지 통과해야 묶기

cd solitaire
npm test                              # 단위 시험
node tests/e2e/run.cjs                # 배포본을 브라우저에서 끝까지 두기 (playwright 필요)
node tests/e2e/logo.cjs               # 시작 로고: 저절로 걷히기, 눌러 넘기기, 끄기
node tests/e2e/pause.cjs              # 멈춘 동안 판 흐리기
node tests/e2e/app.cjs                # 안드로이드 앱 안에서의 뒤로 가기와 종료
node tests/e2e/back.cjs               # 브라우저의 ← 단추를 진짜로 누르기 (Xvfb, xdotool 필요)
node tests/e2e/shots.cjs <폴더>       # 화면 크기 11가지를 찍고 단추의 틈과 넘침을 재기
```

처음 빌드할 때 `npm ci`로 TypeScript와 esbuild를 받습니다(판은 `package-lock.json`에 고정). 바깥 파일을 부르는 곳이 남거나 에셋이 빠지면 빌드가 실패합니다.

## 그림과 소리

`solitaire/asset/`은 [gamemaker](https://github.com/chobocho/gamemaker) 저장소에서 가져온 것입니다. 원화는 그쪽에 있으므로 여기서 고치지 말고, 그쪽에서 다시 구운 뒤 `bash solitaire/tools/sync-assets.sh`로 가져오세요.

파비콘은 따로입니다. 원화는 `solitaire/scripts/icon-src.jpg`, 굽는 것은 `python solitaire/scripts/gen-icon.py`(Pillow 필요)입니다.

## 게임 규칙

- **태블로 (7열)**: 교대 색상 + 내림차순. 빈 열에는 킹(K)만
- **파운데이션 (4개)**: 같은 무늬 A→K 순서로 완성
- **스톡**: 클릭하면 카드 1장씩 웨이스트로 뒤집기
- **웨이스트**: 맨 위 카드만 이동 가능. 스톡이 비면 재사용 가능
- **승리**: 52장 전부 Foundation에 올리면 승리

## 키보드 단축키

| 키 | 동작 |
|----|------|
| S | 스톡 뒤집기 |
| D | 웨이스트 선택 |
| Q/W/E/R | Foundation 1~4 |
| 1~7 | Tableau 열 1~7 |
| Enter | 선택 카드 → Foundation 자동이동 |
| Z | 되돌리기 |
| N | 새 게임 |
| F1 | 도움말 |
| Space | 일시정지/재개 (시계가 멈춘 동안에는 판이 흐려짐) |
| Esc | 선택 취소, 창 닫기 |
| 방향 글쇠 | 창 안의 단추 사이 이동, 도움말 쪽 넘기기 |
| Ctrl (누르는 중) | 키 힌트 표시 |

## 기능

- **시작 로고**: 켤 때 약 2초. 밑에 버전이 보임. 아무 데나 누르거나 글쇠를 누르면 넘어감. 설정에서 끌 수 있음
- **화면 꾸미기**: 배경 2가지(고스톱의 초록 펠트, 원카드의 파란 펠트), 카드 앞면 3가지(그림, 큰 숫자, 클래식), 뒷면 6가지
- **손맛**: 카드가 날아가 꽂히며 눌림, 불티, 멈칫, 흔들림, 진동, 소리가 함께 남. 설정에서 끌 수 있음
- **끝의 연출**: 이기면 카드 분수 → 고리 → 폭발, 포기하면 판이 아래에서부터 타들어 감. 누르면 건너뜀
- **말풍선**: 도움말, 묻는 창, 알림을 지희와 보희가 말함
- 난이도(하·중·상은 풀 수 있는 판만, 랜덤), 되돌리기, 한 장씩 올리는 자동완성
- 마우스, 손가락, 글쇠 지원. 더블클릭/더블탭으로 Foundation 자동이동
- IndexedDB 자동저장(이어하기), 폴드부터 FHD까지 맞는 배치
- 가만히 있을 때는 화면을 다시 그리지 않음

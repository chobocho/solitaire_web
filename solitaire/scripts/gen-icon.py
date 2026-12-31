"""파비콘(img/icon.png) 만들기: 원화 scripts/icon-src.jpg 의 여백을 조금 자르고, 모서리를 둥글리고, 줄인다 (Pillow 필요).

    python scripts/gen-icon.py

원화는 Antigravity 로 그렸다: 시작 로고의 한가운데에 있는 왕관 쓴 스페이드 카드. 탭에서 16px 로 보여도 왕관, 카드, 스페이드가
따로 보이도록 단순하게 했고, 카드 두 장인 프리셀의 아이콘과도 구별된다.
색은 줄이지 않는다: 256가지로 줄이면 펠트의 그러데이션에 띠가 생긴다. 페이지 안에 통째로 들어가므로 48KB 를 넘지 않게 한다
(tests/ui-modules.test.mjs 가 본다).
"""
import pathlib

from PIL import Image, ImageDraw

HERE = pathlib.Path(__file__).resolve().parent
SIZE, SS, ROUND = 192, 4, 0.2
CROP = (22, 14, 1002, 994)       # 원화(1024픽셀)에서 쓸 네모: 왕관 끝과 카드 밑의 여백이 같다

big = SIZE * SS
icon = Image.open(HERE / "icon-src.jpg").convert("RGB").crop(CROP).resize((big, big), Image.LANCZOS)
mask = Image.new("L", (big, big), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, big - 1, big - 1), int(big * ROUND), fill=255)
icon.putalpha(mask)
icon = icon.resize((SIZE, SIZE), Image.LANCZOS)
out = HERE.parent / "img" / "icon.png"
icon.save(out, optimize=True)
print(f"{out} ({out.stat().st_size} bytes)")

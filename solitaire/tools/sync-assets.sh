#!/usr/bin/env bash
# gamemaker 저장소의 에셋 묶음에서 그림과 소리를 다시 가져온다. 게임이 쓰는 것만 담는다.
#   bash tools/sync-assets.sh [gamemaker 저장소] [one_card 저장소]   (기본: ../../gamemaker ../../one_card)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
GM="${1:-../../gamemaker}"
OC="${2:-../../one_card}"
PACKS="$GM/gamemaker/core/packs"
[ -d "$PACKS/solitaire_art_baked" ] || { echo "솔리테어 그림 묶음을 찾지 못했습니다: $PACKS/solitaire_art_baked" >&2; exit 1; }
[ -d "$OC/asset/img" ] || { echo "one_card 저장소를 찾지 못했습니다: $OC" >&2; exit 1; }
rm -rf asset/img asset/snd asset/font
mkdir -p asset/img asset/snd asset/font

# 배경과 카드(그림·큰 숫자·뒷면): 묶음 solitaire_art. 배경 11장 가운데 쓰는 것만(src/theme.ts 와 같게). 조커는 쓰지 않는다.
cp "$PACKS/solitaire_art_baked/"bg_{felt,walnut}{,_s}.webp asset/img/
cp "$PACKS/solitaire_art_baked/"cards_{art,big,backs}.webp asset/img/
# 처음부터 쓰던 카드(클래식)와 그 뒷면: 묶음 cards. 원본은 이 저장소의 img/ 다.
cp "$PACKS/cards/cards_256.png" asset/img/cards_classic.png
# 한 무늬를 다 모았을 때와 이겼을 때의 이펙트: 묶음 onecard_art
cp "$PACKS/onecard_art_baked/"art_fx_{star,suits}.webp asset/img/
# 지희와 보희: 원화는 묶음 ultrapdf_art_src, 구운 것은 one_card 와 같은 그림이다.
cp "$OC/asset/img/"talk_*.webp asset/img/
# 한글 글꼴(Noto Sans KR 의 부분 글꼴, OFL)
cp "$OC/asset/font/"{OFL.txt,kr-400.woff2,kr-700.woff2} asset/font/

# 소리: 카드는 원카드판, 내리치는 소리는 화투판
for n in pick play_1 play_2 flip draw shuffle deal error click finish win lose music_table; do
  cp "$PACKS/onecard_assets/sounds/onecard_$n.wav" asset/snd/
done
for n in slap_1 slap_2 slap_3; do cp "$PACKS/hwatu_assets/sounds/hwatu_$n.wav" asset/snd/; done
echo "가져옴: 그림 $(ls asset/img | wc -l)장, 소리 $(ls asset/snd | wc -l)개, 글꼴 2벌 ($(du -sh asset | cut -f1))"

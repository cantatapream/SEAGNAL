# 체험판에 쓸 화면 사진을 고르고 줄여 img/ 에 넣는다(한 번만 돌리면 된다).
# 원본: 2026-12-08 운영 앱 촬영본(작업 세션 임시 폴더) · 1차 보고 붙임 그림 · 공지사항 게시 사진 · 국가법령정보센터 별표 그림.
# 임시 폴더가 지워진 뒤에는 img/ 에 남은 파일을 그대로 쓴다(이 스크립트를 다시 돌릴 필요 없음).
# v2(2026-12-08): 챗봇·통보문 목록·전체 메뉴는 사진 대신 앱 화면 구조(app/parts.json)로 그린다 → 그 사진들은 뺐다.
import os, sys, shutil
from PIL import Image
RAW = '/tmp/claude-0/s/245645095461/scratchpad/b2/raw/'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'img')
os.makedirs(OUT, exist_ok=True)
SRC = {  # 키: 원본  (old_start · old_map · brief_set 은 v1 에서 넣은 것을 그대로 쓴다)
    'd_start': RAW + 'D_start.png',          # 특보정보 첫 화면(위치 기록 D_rects.json 과 같은 촬영)
    'd_card': RAW + 'D_card.png',            # 서해중부해상 해역 카드 펼침
    'd_bullopen': RAW + 'D_bull_open.png',   # 통보문 항목을 눌러 연 기상청 원문 창
    'd_map': RAW + 'D_map.png',              # 해양종합정보 지도 화면
    'd_zone': RAW + 'O4b_zone.png',          # 특보구역·현황을 켠 지도
    'd_brief': RAW + 'D_brief.png',          # 브리핑 펼친 긴 화면(390×2600)
}
for k, src in SRC.items():
    if not os.path.exists(src):
        sys.exit('원본 없음: ' + src)
    im = Image.open(src).convert('RGB')
    if im.width > 780:
        im = im.resize((780, round(im.height * 780 / im.width)))
    im.save(os.path.join(OUT, k + '.jpg'), quality=80, optimize=True)
    print(k, im.size)
# 시행령 별표6 원본 그림 6장(국가법령정보센터, 앱이 별표 창에 그대로 띄우는 그림) — GIF 그대로
BYL = '/tmp/claude-0/s/245645095461/scratchpad/b2/byl/'
for i, s in enumerate(['03', '05', '07', '09', '11', '13']):
    shutil.copy(BYL + 'b' + s + '.gif', os.path.join(OUT, 'byl%d.gif' % (i + 1)))
# AI 챗봇 캐릭터(앱의 client/images/nariya_character.png) — 화면에 작게 나오므로 줄인다
ch = Image.open(os.path.join(os.path.dirname(OUT), '../../../../client/images/nariya_character.png'))
ch.thumbnail((140, 140)); ch.save(os.path.join(OUT, 'character.png'), optimize=True)
print('done')

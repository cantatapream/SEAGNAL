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

# v3(2026-12-08): 남은 기능(헤드업 ~ 뉴스·어황) — WebP 로 넣어 파일 크기를 줄인다(PC 브라우저는 모두 연다)
FULL = {  # 운영 앱 전체 화면(390×844, 2배) — 2026-12-08 촬영
    'd_sheet': 'O1_sheet', 'd_tide': 'O2b_tide', 'd_tidewin': 'O2b_tide_win',
    'd_risk': 'V2_risk', 'd_accship': 'V2_accShip', 'd_accstat': 'V2_accStat', 'd_acccell': 'V2_accStat_cell',
    'd_terr': 'V2_terr', 'd_ban': 'V2_ban', 'd_navw': 'O5_navw', 'd_vts': 'V_vts', 'd_mud': 'V2_mud',
    'd_scuba': 'V2_scuba', 'd_flat': 'V2_flat', 'd_swell': 'V2_swell',
    'd_news': 'N1_news', 'd_newsopen': 'N2_news_open', 'd_fish': 'N3_fish', 'd_notice': 'N4_notice',
    'd_fcst': 'W1_forecast', 'd_alert': 'W3_alert',
}
for k, f in FULL.items():
    im = Image.open(RAW + f + '.png').convert('RGB').crop((0, 0, 780, 1688))
    im.save(os.path.join(OUT, k + '.webp'), quality=72, method=6)
# 앱 공지사항에 올린 사진 · 붙임2 에 실은 자른 사진(붙임2/img) — 화면 위에 띄우는 카드로 쓴다
B2 = os.path.join(os.path.dirname(OUT), '../붙임2/img/')
for f in ['1_headsup', '1_update', '2_esc_badge', '2_esc_box', '2_summary', '2_zone_map', '2_zone_cards', '3_wx_old',
          '3_vsby_map', '3_vsby_pop', '3_sat', '3_risk_sheet', '3_zone_popup', '4_fish_view', '4_notice_post']:
    Image.open(B2 + f + '.jpg').convert('RGB').save(os.path.join(OUT, 'p' + f + '.webp'), quality=75, method=6)
print('v3 done')

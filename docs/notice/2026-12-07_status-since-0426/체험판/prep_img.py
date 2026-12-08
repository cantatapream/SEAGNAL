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
    # (v4 에서 조석 · 사고 · 위험지형 · 금지구역 · 항행경보 · 갯벌 · 스쿠버 · 갯벌체험 화면은 아래 V4 촬영본으로 바꿔 뺐다)
    'd_sheet': 'O1_sheet', 'd_risk': 'V2_risk', 'd_vts': 'V_vts',  # 너울(d_swell)은 v5 사용자 사진으로 바꿈
    'd_news': 'N1_news', 'd_newsopen': 'N2_news_open', 'd_fish': 'N3_fish', 'd_notice': 'N4_notice',
    'd_fcst': 'W1_forecast', 'd_alert': 'W3_alert',
}
for k, f in FULL.items():
    im = Image.open(RAW + f + '.png').convert('RGB').crop((0, 0, 780, 1688))
    im.save(os.path.join(OUT, k + '.webp'), quality=72, method=6)
# 앱 공지사항에 올린 사진 · 붙임2 에 실은 자른 사진(붙임2/img) — 화면 위에 띄우는 카드로 쓴다
B2 = os.path.join(os.path.dirname(OUT), '../붙임2/img/')
for f in ['1_headsup', '1_update', '2_esc_badge', '2_esc_box', '2_summary', '2_zone_map', '2_zone_cards',
          '3_vsby_pop', '3_risk_sheet', '3_zone_popup', '4_fish_view']:  # 천기 · 시정 지도 · 위성은 v5 사용자 사진으로 바꿈
    Image.open(B2 + f + '.jpg').convert('RGB').save(os.path.join(OUT, 'p' + f + '.webp'), quality=75, method=6)
print('v3 done')

# v4(2026-12-08 오후): 사용자 피드백 반영 — 누르면 확대·팝업까지 실제로 따라가며 찍은 화면들.
# 해양안전정보 화면은 앱에서 위성지도 배경으로 열리지만, 촬영 환경에서 위성지도 그림을 받지 못해(검게 나옴)
# 배경을 「기본맵」으로 바꿔 찍었다. 키 이름 = e_ + 촬영 파일명(소문자).
V4 = ['B_acc0', 'B_acc1', 'B_acc2', 'B_acc3', 'B_acc4', 'B_acc5', 'B_acc6', 'B_acc7', 'B_acc_pop',
      'B_stat0', 'B_stat_sheet', 'B_stat_trend', 'B_stat_month', 'B_stat_hourly', 'B_stat_weekday', 'B_stat_org', 'B_stat_chip_hk', 'B_stat_chip_person',
      'B_terr_far', 'B_terr0', 'B_terr_pop', 'B_ban_zoom', 'B_ban_z13', 'B_ban_pop',
      'D_nav0', 'D_nav_zoom', 'D_nav_pop', 'D_nav_t360', 'D_nav_t1380',   # 항행경보: 지금 보이는(빨간) D-72 구역으로 다시 찍음 — 옛 B_nav 는 이미 끝난(회색) 구역을 눌렀었다
      'B_mud0', 'B_mud1', 'B_mud2', 'B_mud3', 'B_mud4', 'B_mud5',
      'C_scuba0', 'C_scuba_pop', 'C_flat0', 'C_flat_pop',
      'T2_map13', 'T2_win', 'T2_fav', 'T2_month', 'T2_month_open', 'T2_map13fav', 'T2_favmap', 'T2_menu', 'T2_menu_on', 'T2_favonly',
      'X_basemenu', 'N5_post']
if __name__ == '__main__' and 'v4' in sys.argv:
    for f in V4:
        im = Image.open(RAW + f + '.png').convert('RGB').crop((0, 0, 780, 1688))
        im.save(os.path.join(OUT, 'e_' + f.lower() + '.webp'), quality=66, method=6)
    print('v4 done', len(V4))

# v5(2026-12-08 오후): 촬영 환경에서 지도 그림을 못 받은 화면 4장 — 사용자가 휴대폰으로 찍어 보내 준 것(1440×2939).
# 휴대폰 화면 비율(390×801)이 체험판 화면(390×844)보다 조금 짧아, 세로만 5% 늘려 맞춘다(가로 위치는 그대로).
UP = '/root/.claude/uploads/98afe6d9-466d-5ac2-aa9a-b912d8c2333b/'
V5 = {'e_u_swell': 'b727970e-image.jpg', 'e_u_wx': '281d0ca2-image.jpg', 'e_u_sat': 'acaa1755-image.jpg', 'e_u_vsby': '6f418312-image.jpg'}
if __name__ == '__main__' and 'v5' in sys.argv:
    for k, f in V5.items():
        Image.open(UP + f).convert('RGB').resize((780, 1688), Image.LANCZOS).save(os.path.join(OUT, k + '.webp'), quality=70, method=6)
    print('v5 done')

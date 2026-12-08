# 체험판에 쓸 화면 사진을 고르고 JPEG 로 줄여 img/ 에 넣는다(한 번만 돌리면 된다).
# 원본: 2026-12-08 운영 앱 촬영본(작업 세션 임시 폴더) · 1차 보고 붙임 그림 · 공지사항 게시 사진.
# 임시 폴더가 지워진 뒤에는 img/ 에 남은 JPEG 를 그대로 쓴다(이 스크립트를 다시 돌릴 필요 없음).
import os, sys
from PIL import Image
RAW = '/tmp/claude-0/s/245645095461/scratchpad/b2/raw/'
PDF = '/tmp/claude-0/s/245645095461/scratchpad/b2/pdfimg/'
NOTICE = os.path.join(os.path.dirname(__file__), '..', '..')
OUT = os.path.join(os.path.dirname(__file__), 'img')
os.makedirs(OUT, exist_ok=True)
SRC = {  # 키: 원본
    'old_start': RAW + 'old_1_start.png',       # 4월 버전 앱 첫 화면(하단 탭 4개)
    'start': RAW + 'L1_start.png',              # 지금 특보정보 첫 화면
    'old_map': PDF + 'i-009-012.png',           # 1차 보고 붙임의 4월 해양종합정보 화면
    'map': RAW + 'L2_ocean.png',                # 지금 해양종합정보 화면
    'menu': RAW + 'M0_sidebar.png',             # 전체 메뉴
    'fav': RAW + 'O6_fav.png',                  # 즐겨찾기 결과
    'alert': RAW + 'W3_alert.png',              # 특보현황 펼친 화면
    'card': RAW + 'W6_card_open.png',           # 해역 카드 펼침
    'bull': RAW + 'W7_bulletins.png',           # 📋 통보문 목록
    'chat0': RAW + 'C1_open.png',               # 챗봇 처음 화면
    'chat1': RAW + 'C2_typed.png',              # 질문 입력
    'ans': RAW + 'C0_answer.png',               # 답변(긴 화면)
    'law': RAW + 'P0_law_제29조제3항.png',      # 법률 조문 창
    'byl': RAW + 'P0_byl_별표6_byltext.png',    # 시행령 별표6 창
    'ans2': RAW + 'C1_answer.png',              # 두 번째 질문(서식 내려받기, 긴 화면)
    'brief': RAW + 'W2_briefing_tall.png',      # 브리핑(긴 화면)
    'brief_set': os.path.join(NOTICE, '2026-10-20_ai-briefing-risk/shots/3_briefing_setup.jpg'),  # 관할 선택 창
}
for k, src in SRC.items():
    if not os.path.exists(src):
        sys.exit('원본 없음: ' + src)
    im = Image.open(src).convert('RGB')
    if im.width > 780:
        im = im.resize((780, round(im.height * 780 / im.width)))
    im.save(os.path.join(OUT, k + '.jpg'), quality=80, optimize=True)
    print(k, im.size)

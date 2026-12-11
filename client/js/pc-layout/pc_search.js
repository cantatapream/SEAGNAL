/**
 * ============================================================================
 * 파일명: client/js/pc-layout/pc_search.js
 * 역할  : PC 화면 2차 — 단축키 안내( ? ). 왼쪽 막대의 [단축키] 단추나 ? 키로 열고, Esc · ? 로 닫는다.
 *         ※ 이 파일에 있던 **통합 검색(위 막대의 검색 칸 · 검색 창 · Ctrl+K)은 2026-12-08 에 없앴다**
 *           (사용자 「모든 탭에 공통적으로 이 부분은 아예 없애줘」 · 「검색 기능까지 없애기」 — 설계기록 기록 53 · 54).
 *           화면마다 있는 검색 칸(특보 표 · 소식의 거르기 칸, / 키)은 각 화면의 것이라 그대로다. 생활지수의 「지점 검색」 칸은 2026-12-11 에 없앴다(생활 시안 — 설계기록 기록 79).
 *           파일 이름은 index.html 의 스크립트 줄을 그대로 두려고 바꾸지 않았다.
 * [지키는 것] PC 화면이 꺼져 있으면 아무것도 하지 않는다 · 저장하지 않는다 · 기존 버튼을 프로그램으로 누르지 않는다.
 * [로드 순서] js/pc-layout/pc_news.js 다음 · 모양은 pc_shell.css §8
 * ============================================================================
 */
(function () {
    'use strict';

    function _pc() { return document.body.classList.contains('pc-mode') && document.body.classList.contains('om-mode'); }

    // 다른 화면의 키 처리보다 먼저 받는다(capture)
    document.addEventListener('keydown', function (e) {
        if (_keysOpen) {                                    // 단축키 안내가 떠 있는 동안: Esc · ? 로 닫고, 나머지 키는 아래 화면으로 보내지 않는다
            if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); keysClose(); }
            else if (e.key === 'Tab') { e.preventDefault(); var cb = _keys.querySelector('[data-close]'); if (cb) cb.focus(); }
            e.stopPropagation(); return;
        }
        if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && _pc()) {
            var tt = e.target;
            if (!(tt && (tt.tagName === 'INPUT' || tt.tagName === 'TEXTAREA' || tt.tagName === 'SELECT' || tt.isContentEditable))) { e.preventDefault(); e.stopPropagation(); keysOpen(); }
        }
    }, true);

    document.addEventListener('DOMContentLoaded', function () {
        new MutationObserver(function () { if (_keysOpen && !_pc()) keysClose(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    });

    // ── 단축키 안내( ? ) ───────────────────────────────────────────────────
    var KEYS = [
        ['어디서나', [['?', '', '이 단축키 안내'], ['/', '', '지금 화면의 검색 칸으로'], ['Esc', '', '창 닫기 · 고른 것 풀기']]],
        ['특보', [['↑', '↓', '해역 이동'], [']', '', '오른쪽 상세 칸 접기 · 펴기']]],
        ['해양지도', [['←', '→', '예보 시간 앞 · 뒤로']]],
        ['생활지수', [['←', '→', '시간대(오전 · 오후) 이동'], ['↑', '↓', '지점 이동']]],
        ['안전 목록 · 사고 표', [['↑', '↓', '줄 이동'], ['Enter', '', '그 곳을 지도에서 보기']]],
        ['CCTV 상황실', [['Esc', '', '지도에서 고르기를 그만두기 · 크게 보기에서 격자로 돌아가기']]],
        ['공지사항 · 뉴스 · 어황정보', [['↑', '↓', '글 이동'], ['←', '→', '뉴스 날짜 앞 · 뒤로']]]
    ];
    var _keys = null, _keysOpen = false, _keysPrev = null;
    function keysOpen() {
        if (!_pc()) return;
        if (!_keys) {
            _keys = document.createElement('div');
            _keys.id = 'pcx-keys'; _keys.hidden = true;
            _keys.innerHTML = '<div class="pck-box" role="dialog" aria-modal="true" aria-labelledby="pck-title"><header><h2 id="pck-title">단축키</h2>' +
                '<button type="button" class="pcx-iconbtn" data-close aria-label="닫기" title="닫기 (Esc)"><i class="fa-solid fa-xmark"></i></button></header><div class="pck-body">' +
                KEYS.map(function (g) {
                    return '<section><h3>' + g[0] + '</h3><dl>' + g[1].map(function (k) {
                        return '<div><dt><kbd>' + k[0] + '</kbd>' + (k[1] ? '<kbd>' + k[1] + '</kbd>' : '') + '</dt><dd>' + k[2] + '</dd></div>';
                    }).join('') + '</dl></section>';
                }).join('') + '</div><footer>글자를 입력하는 칸 안에서는 단축키가 듣지 않습니다.</footer></div>';
            document.body.appendChild(_keys);
            _keys.addEventListener('mousedown', function (e) { if (e.target === _keys) keysClose(); });
            _keys.addEventListener('click', function (e) { if (e.target.closest('[data-close]')) keysClose(); });
        }
        _keysPrev = document.activeElement;
        _keysOpen = true; _keys.hidden = false;
        setTimeout(function () { var b = _keys.querySelector('[data-close]'); if (b) b.focus(); }, 0);
    }
    function keysClose() {
        if (!_keysOpen) return;
        _keysOpen = false; _keys.hidden = true;
        var p = _keysPrev; _keysPrev = null;
        if (p && p !== document.body && document.contains(p) && typeof p.focus === 'function') { try { p.focus({ preventScroll: true }); } catch (e) { /* 그냥 둔다 */ } }
    }
    window.PcKeys = { open: keysOpen, close: keysClose, isOpen: function () { return _keysOpen; } };
})();

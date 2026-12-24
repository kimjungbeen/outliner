"""엑셀 보기: 되돌리기(⌘Z · ⌘⇧Z) · 고른 칸 합계 · 평균 · 개수 · 정렬 · 필터. 사용: python3 tests/sheet_test.py <앱 포트>
시험 파일은 앱의 ExcelJS(vendor)로 node에서 만들어요 (node 필요)"""
import os, sys, subprocess, tempfile, requests
import _routes  # noqa: F401
from playwright.sync_api import sync_playwright

B = f"http://127.0.0.1:{sys.argv[1]}"
SHOT = os.environ.get("SHOT_DIR", "")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
fails = []
def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" {info}"))
    if not ok: fails.append(name)

# 이름 · 점수 · 반 · 두 배(수식) — 빈 점수 하나
tmp = tempfile.mkdtemp(); xlsx = os.path.join(tmp, "성적.xlsx")
subprocess.run(["node", "-e", """
const X = require(process.argv[1]);
(async () => { const wb = new X.Workbook(), s = wb.addWorksheet('성적');
  s.addRow(['이름', '점수', '반', '두 배']);
  [['다', 30, 'A'], ['가', 10, 'B'], ['나', 20, 'A'], ['라', null, 'B']].forEach((v, i) => { const r = s.addRow(v); r.getCell(4).value = { formula: `B${i + 2}*2` }; });
  s.getCell('A3').note = '메모';
  require('fs').writeFileSync(process.argv[2], Buffer.from(await wb.xlsx.writeBuffer())); })();
""", os.path.join(ROOT, "src/static/vendor/exceljs/exceljs.min.js"), xlsx], check=True)
u = requests.post(B + "/api/upload", files={"file": ("성적.xlsx", open(xlsx, "rb").read())}).json()
root = requests.post(B + "/api/nodes", json={"parent_id": None, "position": 0, "content": "표 시험"}).json()["id"]
nid = requests.post(B + "/api/nodes", json={"parent_id": root, "content": u["markdown"]}).json()["id"]

with sync_playwright() as p:
    br = p.chromium.launch(executable_path="/opt/pw-browsers/chromium") if os.path.exists("/opt/pw-browsers/chromium") else p.chromium.launch()
    pg = br.new_page(viewport={"width": 1100, "height": 800})
    errors = []; pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(f"{B}/#{root}")
    card = pg.locator(f'#tree .node[data-nid="{nid}"] .att-sheet')
    card.wait_for(timeout=8000)
    pg.wait_for_selector(f'#tree .node[data-nid="{nid}"] .att-sheet table.xl', timeout=10000)
    td = lambda a: card.locator(f'td[data-r="{a[1:]}"][data-c="{ord(a[0]) - 64}"]')
    col = lambda c: [card.locator(f'td[data-r="{r}"][data-c="{c}"]').inner_text() for r in range(2, 6)]
    def stat():
        pg.wait_for_timeout(80)  # 다음 그림 때 셈해요
        return card.locator(".xl-stat").inner_text()

    # 합계 · 평균 · 개수
    td("B2").click(); td("B5").click(modifiers=["Shift"])
    check("합계 · 평균 · 개수 (빈 칸은 빼요)", stat() == "합계 60 · 평균 20 · 개수 3", stat())
    td("A2").click(); td("A5").click(modifiers=["Shift"])
    check("글만이면 개수만", stat() == "개수 4", stat())
    td("A2").click()
    check("한 칸이면 안 보여요", stat() == "", stat())

    # 필터: A1을 고르고 켜면 1행이 머리 행
    td("A1").click()
    filt = card.locator('.att-pdfhead button[aria-label^="정렬 · 필터"]')
    filt.click()
    check("필터 켜기: 열 머리글에 ▾", card.locator("th .xl-fbtn").count() == 4, card.locator("th .xl-fbtn").count())
    check("머리 행 표시", card.locator("tr.xl-fhr").count() == 1 and card.locator("tr.xl-fhr").get_attribute("data-r") == "1")
    card.locator('th[data-c="3"] .xl-fbtn').click()
    menu = pg.locator(".xl-fmenu"); menu.wait_for()
    check("메뉴: 값 목록 (A · B)", menu.locator(".xl-flist .xl-fitem span").all_inner_texts() == ["A", "B"], menu.locator(".xl-flist .xl-fitem span").all_inner_texts())
    menu.locator(".xl-flist .xl-fitem", has_text="A").locator("input").uncheck()
    menu.get_by_role("button", name="확인").click()
    hidden = card.evaluate("c => [...c.querySelectorAll('tbody tr')].filter(t => t.hidden).map(t => t.dataset.r)")
    check("A반을 거르면 2 · 4행이 숨어요", hidden == ["2", "4"], hidden)
    check("수식 줄 오른쪽에 보이는 행 수", stat().startswith("2 / 4행"), stat())
    check("걸러 낸 열 표시", card.locator('th[data-c="3"].xl-fon').count() == 1)
    td("B3").click(); td("B5").click(modifiers=["Shift"])
    check("숨긴 행은 합계에서 빠져요", "합계 10 · 평균 10 · 개수 1" in stat(), stat())
    card.locator('th[data-c="3"] .xl-fbtn').click()
    pg.locator(".xl-fmenu").get_by_role("button", name="이 열 거르기 풀기").click()
    check("거르기 풀기", card.evaluate("c => [...c.querySelectorAll('tbody tr')].filter(t => t.hidden).length") == 0)
    if SHOT:
        card.locator('th[data-c="2"] .xl-fbtn').click(); pg.wait_for_timeout(200)
        pg.screenshot(path=os.path.join(SHOT, "sheet-filter.png")); pg.keyboard.press("Escape")

    # 정렬: 보기 중이면 편집을 켜고 — 행째로 (수식 주소도 · 메모도), 빈 칸은 맨 아래
    card.locator('th[data-c="2"] .xl-fbtn').click()
    pg.locator(".xl-fmenu").get_by_role("button", name="↓ 내림차순").click()
    pg.wait_for_timeout(300)
    check("정렬하면 편집이 켜져요", "editing" in (card.get_attribute("class") or ""))
    check("내림차순: 다 · 나 · 가 · 라(빈 칸 맨 아래)", col(1) == ["다", "나", "가", "라"], col(1))
    check("수식도 따라 옮겨요 (두 배)", col(4) == ["60", "40", "20", "0"], col(4))
    check("메모도 행과 같이 (가 → 4행)", "xl-note" in (td("A4").get_attribute("class") or "") and "xl-note" not in (td("A3").get_attribute("class") or ""))
    td("D2").click()
    check("수식 주소가 새 행으로", card.locator(".xl-val").input_value() == "=B2*2", card.locator(".xl-val").input_value())
    card.locator('th[data-c="1"] .xl-fbtn').click()
    pg.locator(".xl-fmenu").get_by_role("button", name="↑ 오름차순").click(); pg.wait_for_timeout(200)
    check("오름차순 (이름)", col(1) == ["가", "나", "다", "라"], col(1))

    # 되돌리기 · 다시
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(200)
    check("⌘Z: 이름 정렬 전으로", col(1) == ["다", "나", "가", "라"], col(1))
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(200)
    check("⌘Z 한 번 더: 처음 차례로 (메모도)", col(1) == ["다", "가", "나", "라"] and "xl-note" in (td("A3").get_attribute("class") or ""), col(1))
    pg.keyboard.press("Control+Shift+z"); pg.wait_for_timeout(200)
    check("⌘⇧Z: 다시", col(1) == ["다", "나", "가", "라"], col(1))
    td("B2").click(); pg.keyboard.type("99"); pg.keyboard.press("Enter"); pg.wait_for_timeout(100)
    check("칸 고치기 → 수식이 다시 계산", td("B2").inner_text() == "99" and td("D2").inner_text() == "198", [td("B2").inner_text(), td("D2").inner_text()])
    check("고치면 '다시'는 비워져요", card.locator('button[aria-label="다시 하기 (⌘⇧Z)"]').is_disabled())
    card.locator('button[aria-label="되돌리기 (⌘Z)"]').click(); pg.wait_for_timeout(100)
    check("되돌리기 단추: 칸 값 · 수식 값", td("B2").inner_text() == "30" and td("D2").inner_text() == "60", [td("B2").inner_text(), td("D2").inner_text()])
    td("B3").click(); pg.keyboard.press("Delete"); pg.keyboard.press("Control+z"); pg.wait_for_timeout(100)
    check("지우기 되돌리기", td("B3").inner_text() == "20", td("B3").inner_text())
    td("A2").click(); pg.keyboard.press("Control+b"); pg.keyboard.press("Control+z"); pg.wait_for_timeout(100)
    check("굵게 되돌리기", card.evaluate("c => getComputedStyle(c.querySelector('td[data-r=\"2\"][data-c=\"1\"]')).fontWeight") in ("400", "normal"))
    # 행 넣기 (통합 문서째) 되돌리기
    td("A3").click(); card.locator("button.xl-tool", has_text="행+").first.click(); pg.wait_for_timeout(500)
    check("행 넣기", td("A3").inner_text() == "" and td("A4").inner_text() == "나", [td("A3").inner_text(), td("A4").inner_text()])
    pg.keyboard.press("Control+z"); pg.wait_for_timeout(800)
    check("행 넣기 되돌리기", td("A3").inner_text() == "나" and td("A4").inner_text() == "가", [td("A3").inner_text(), td("A4").inner_text()])
    td("A2").click(); pg.keyboard.press("Control+z"); pg.wait_for_timeout(300)  # 이름 정렬 전 … 처음까지 되돌려도
    check("되돌리고 남은 걸음", col(1) == ["다", "가", "나", "라"], col(1))

    # 다시 정렬하고 저장 → 새 파일에 그 차례로
    card.locator('th[data-c="2"] .xl-fbtn').click()
    pg.locator(".xl-fmenu").get_by_role("button", name="↑ 오름차순").click(); pg.wait_for_timeout(200)
    card.locator(".att-docbar button.primary").click()
    pg.wait_for_function(f"""() => {{ const c = document.querySelector('#tree .node[data-nid="{nid}"] .att-sheet'); return c && !c.classList.contains('editing') && c.dataset.url !== {u['url']!r}; }}""", timeout=10000)
    pg.wait_for_selector(f'#tree .node[data-nid="{nid}"] .att-sheet td[data-r="2"][data-c="1"]', timeout=10000)
    card = pg.locator(f'#tree .node[data-nid="{nid}"] .att-sheet')
    check("저장한 파일: 점수 오름차순 (빈 칸 맨 아래)", col(1) == ["가", "나", "다", "라"], col(1))
    check("페이지 오류 없음", not errors, errors)
    br.close()

print(f"\n{'실패 ' + str(len(fails)) + '개: ' + ', '.join(fails) if fails else '모두 통과'}")
sys.exit(1 if fails else 0)

# 【蔡勁宏｜後端新增】同源正式入口與資產白名單；原 index.html／css 不修改，只在 /schedule 回應注入對接層。
"""同源提供原排程介面；只在整合入口注入 backend 的對接層。"""
from pathlib import Path

from flask import redirect, request, send_from_directory


# 【蔡勁宏｜後端新增】將正式頁與指定資產掛在整合 app，不讓原帳號獨立入口依賴排程。
def register_frontend(app):
    root = Path(__file__).resolve().parent.parent
    assets = Path(__file__).resolve().parent / 'static'

    # 【蔡勁宏｜後端新增】讀原 HTML 並加入 live 旗標、CSS 與先載入的 client.js；靜態原檔仍是 mock。
    @app.get('/schedule')
    def schedule():
        html = (root / 'index.html').read_text(encoding='utf-8')
        html = html.replace('data-theme="dark"', 'data-theme="dark" data-mode="live"', 1)
        html = html.replace('</head>', '<link rel="stylesheet" href="/backend-assets/integration.css"></head>')
        html = html.replace('<body>', '<body><p id="liveStatus" role="status">正在載入你的時間表…</p>', 1)
        html = html.replace('<script src="./js/booking-api.js"',
                            '<script src="/backend-assets/client.js" defer></script>\n  <script src="./js/booking-api.js"', 1)
        return html

    # 【蔡勁宏｜後端新增】統一為不含結尾斜線的網址，避免原相對 css/js 路徑解析錯誤。
    @app.get('/schedule/')
    def schedule_slash():
        return redirect('/schedule')

    # 【蔡勁宏｜後端新增】限定從原 css 目錄提供樣式，由 send_from_directory 防止跳到其他檔案。
    @app.get('/css/<path:filename>')
    def schedule_css(filename):
        return send_from_directory(root / 'css', filename)

    # 【蔡勁宏｜後端新增】限定從原 js 目錄提供腳本，不公開 repository 根目錄。
    @app.get('/js/<path:filename>')
    def schedule_js(filename):
        return send_from_directory(root / 'js', filename)

    # 【蔡勁宏｜後端新增】只提供對接 JS／CSS，不允許讀取 Python、DB 或金鑰。
    @app.get('/backend-assets/<filename>')
    def backend_assets(filename):
        if filename not in ('client.js', 'integration.css'):
            from flask import abort
            abort(404)
        return send_from_directory(assets, filename)

    # 【蔡勁宏｜後端新增】只在整合模式的登入首頁加入排程連結，不修改張耘睿的模板檔案。
    @app.after_request
    def schedule_link(response):
        # Keep the account owner's template unchanged; add a link in integration mode.
        if request.path == '/' and response.status_code == 200 and response.mimetype == 'text/html':
            html = response.get_data(as_text=True)
            html = html.replace('</main>', '<p><a class="button" href="/schedule">開啟我的排程</a></p></main>', 1)
            response.set_data(html)
        return response

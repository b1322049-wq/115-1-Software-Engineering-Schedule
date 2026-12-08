"""同源提供原排程介面；只在整合入口注入 backend 的對接層。"""
from pathlib import Path

from flask import redirect, request, send_from_directory


def register_frontend(app):
    root = Path(__file__).resolve().parent.parent
    assets = Path(__file__).resolve().parent / 'static'

    @app.get('/schedule')
    def schedule():
        html = (root / 'index.html').read_text(encoding='utf-8')
        html = html.replace('data-theme="dark"', 'data-theme="dark" data-mode="live"', 1)
        html = html.replace('</head>', '<link rel="stylesheet" href="/backend-assets/integration.css"></head>')
        html = html.replace('<body>', '<body><p id="liveStatus" role="status">正在載入你的時間表…</p>', 1)
        html = html.replace('<script src="./js/booking-api.js"',
                            '<script src="/backend-assets/client.js" defer></script>\n  <script src="./js/booking-api.js"', 1)
        return html

    @app.get('/schedule/')
    def schedule_slash():
        return redirect('/schedule')

    @app.get('/css/<path:filename>')
    def schedule_css(filename):
        return send_from_directory(root / 'css', filename)

    @app.get('/js/<path:filename>')
    def schedule_js(filename):
        return send_from_directory(root / 'js', filename)

    @app.get('/backend-assets/<filename>')
    def backend_assets(filename):
        if filename not in ('client.js', 'integration.css'):
            from flask import abort
            abort(404)
        return send_from_directory(assets, filename)

    @app.after_request
    def schedule_link(response):
        # Keep the account owner's template unchanged; add a link in integration mode.
        if request.path == '/' and response.status_code == 200 and response.mimetype == 'text/html':
            html = response.get_data(as_text=True)
            html = html.replace('</main>', '<p><a class="button" href="/schedule">開啟我的排程</a></p></main>', 1)
            response.set_data(html)
        return response

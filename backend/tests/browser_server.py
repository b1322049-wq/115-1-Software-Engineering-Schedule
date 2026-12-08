# 【蔡勁宏｜驗收與整合新增】瀏覽器驗收的暫存服務，結束清 DB；/mock 只在此測試服務提供。
"""瀏覽器驗收專用的暫存服務；stdin 收到 stop 後關閉並清理 DB。"""
import json
import sys
import tempfile
import threading
from pathlib import Path

from flask import send_file
from werkzeug.serving import make_server

from backend.app import create_app


def main():
    with tempfile.TemporaryDirectory() as directory:
        app = create_app({'DATABASE': str(Path(directory) / 'browser.db'), 'SECRET_KEY': 'browser-test-only'})
        root = Path(__file__).resolve().parents[2]
        app.add_url_rule('/mock', 'browser_mock', lambda: send_file(root / 'index.html'))
        server = make_server('127.0.0.1', 0, app, threaded=True)
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        print(json.dumps({'url': f'http://127.0.0.1:{server.server_port}'}), flush=True)
        try:
            sys.stdin.readline()
        finally:
            server.shutdown()
            worker.join()
            server.server_close()


if __name__ == '__main__':
    main()

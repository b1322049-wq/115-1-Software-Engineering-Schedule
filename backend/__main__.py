# 【蔡勁宏｜驗收與整合新增】python -m backend 的單一服務入口，供正式整合使用。
"""Run from the repository root: python -m backend."""
from .app import create_app

if __name__ == '__main__':
    create_app().run(host='127.0.0.1', port=5000, debug=False)

# 【蔡勁宏｜驗收與整合新增】統一收集後端與原帳號測試，結果合併並回傳失敗退出碼。
"""統一執行兩個模組的測試；入口為 python -m backend.tests。"""
import sys
import unittest
from pathlib import Path


def main():
    root = Path(__file__).resolve().parents[2]
    backend_suite = unittest.TestLoader().discover(
        str(root / 'backend' / 'tests'), top_level_dir=str(root))
    account_path = root / 'id功能個人與群組b1443211'
    accounts_suite = unittest.TestLoader().discover(str(account_path), top_level_dir=str(account_path))
    result = unittest.TextTestRunner(verbosity=2).run(
        unittest.TestSuite([backend_suite, accounts_suite]))
    return 0 if result.wasSuccessful() else 1


if __name__ == '__main__':
    sys.exit(main())

"""اختبارات واجهة Streamlit: كل قسم يُفتح ويُنشئ تقريره دون أخطاء."""
from __future__ import annotations

from streamlit.testing.v1 import AppTest

APP = "app.py"


def main() -> None:
    base = AppTest.from_file(APP, default_timeout=90).run()
    labels = list(base.sidebar.selectbox[0].options)
    print(f"عدد الأقسام: {len(labels)}")
    failures = 0
    for label in labels:
        at = AppTest.from_file(APP, default_timeout=90).run()
        at.sidebar.selectbox[0].set_value(label).run()
        errors = [e.value for e in at.exception]
        if errors:
            failures += 1
            print(f"FAIL {label}: {errors[:1]}")
            continue
        if not at.button:
            print(f"OK   {label} (بدون زر حساب)")
            continue
        at.button[0].click().run()
        errors = [e.value for e in at.exception]
        ok = any("تم تحليل المنظومة" in s.value for s in at.success)
        if errors or not ok:
            failures += 1
            print(f"FAIL {label}: أخطاء={errors[:1]} تقرير={ok}")
        else:
            print(f"OK   {label} → تقرير + PDF")
    print(f"الإخفاقات: {failures}")
    assert failures == 0


if __name__ == "__main__":
    main()

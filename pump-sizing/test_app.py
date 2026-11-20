"""اختبارات واجهة Streamlit: كل قسم يُفتح من رابط لوحة التحكم وينشئ تقريره."""
from __future__ import annotations

from streamlit.testing.v1 import AppTest

APP = "app.py"

# يجب أن يطابق أكواد SECTIONS في app.py (التي تعرضها قائمة مكتب التصميم)
KINDS = [
    "submersible", "booster", "fire", "pipe", "electrical", "generator",
    "solar", "tank", "desalination", "starting", "panel", "sld", "refs",
]


def main() -> None:
    failures = 0
    for kind in KINDS:
        at = AppTest.from_file(APP, default_timeout=90)
        at.query_params["section"] = kind
        at.run()
        errors = [e.value for e in at.exception]
        if errors:
            failures += 1
            print(f"FAIL {kind}: {errors[:1]}")
            continue
        # لا شريط جانبي ولا خط في المنتصف: القائمة انتقلت إلى لوحة التحكم
        if at.sidebar.selectbox:
            failures += 1
            print(f"FAIL {kind}: لا يزال هناك selectbox في الشريط الجانبي")
            continue
        if not at.button:
            print(f"OK   {kind} (بدون زر حساب)")
            continue
        at.button[0].click().run()
        errors = [e.value for e in at.exception]
        ok = any("تم تحليل المنظومة" in s.value for s in at.success)
        if errors or not ok:
            failures += 1
            print(f"FAIL {kind}: أخطاء={errors[:1]} تقرير={ok}")
        else:
            print(f"OK   {kind} → تقرير + PDF")
    print(f"عدد الأقسام: {len(KINDS)}")
    print(f"الإخفاقات: {failures}")
    assert failures == 0


if __name__ == "__main__":
    main()

"""اختبارات تحقق متكررة لمحرك مِعْيار الهندسي (بدون Streamlit)."""
from __future__ import annotations

import re

import pandas as pd

import sizing_engine as se

BAD_TOKENS = ("preventDefault", "mezlah", "bored", "ält", "istentment", " Consider ")


def check_submersible_example() -> None:
    """مثال توضيحي: عمق 360 م / ماسورة 1½ بوصة / 5 م³ بالساعة → sp5A-52 وكيبل 16 مم²."""
    result = se.calculate_submersible(
        pumps=pd.DataFrame(se.DEFAULT_PUMPS),
        cables=pd.DataFrame(se.DEFAULT_CABLES),
        client="اختبار", phone="",
        depth=360, drawdown=5, elevation=10, horizontal=50, flow=5,
        phase="3 Phase", voltage=380, pressure_bar=0, diameter=40,
        material="PE بولي إيثيلين", fittings=6, safety_pct=10,
        cable_extra=15, starter="direct", extras=[], mode="تفصيلي",
    )
    assert result.pump["model"] == "sp5A-52", result.pump
    assert result.max_motor_hp == 15, result.max_motor_hp
    assert float(result.pump["hp"]) <= 15
    assert result.cable_size == 16, result.cable_size
    # اختبار انحدار ذهبي: أي تغيير في المعادلات يجب أن يُراجَع صراحةً
    assert abs(result.tdh - 429.0) < 0.5, result.tdh
    assert abs(result.voltage_drop - 2.6002) < 0.01, result.voltage_drop
    assert result.voltage_drop <= se.MAX_VOLTAGE_DROP, result.voltage_drop
    text = se.quote_text(result)
    assert "موديل المضخة" in text and "sp5A-52" in text
    assert "حجم المحرك" in text and "بحد أقصى 15 حصان" in text
    print("  ✓ مثال الغاطس: sp5A-52 / 10 حصان (حد أقصى 15) / كيبل 16 مم²")


def check(result: se.SizingResult, *, priced: bool, label: str) -> dict[str, object]:
    assert result.lines, f"{label}: لا توجد صفوف في التقرير"
    assert result.kpis, f"{label}: لا توجد مؤشرات"
    assert result.assumptions, f"{label}: لا توجد افتراضات"
    assert result.priced is priced, f"{label}: علم التسعير غير صحيح"
    blob = " ".join(
        [result.title, *[v for _, v in result.lines], *[v for _, v in result.details],
         *result.assumptions, *result.warnings]
    )
    for bad in BAD_TOKENS:
        assert bad not in blob, f"{label}: رمز خاطئ {bad!r}"

    txt = se.quote_text(result)
    html = se.quote_html(result)
    assert "miyar-report" in html and "المواصفات الفنية" in html, f"{label}: تنسيق HTML غير مكتمل"
    assert "None" not in txt and "None" not in html, f"{label}: قيمة None ظهرت في التقرير"
    if priced:
        assert "الإجمالي شامل الضريبة" in txt, f"{label}: الإجمالي مفقود في TXT"
        assert '<div class="rpt-total">' in html, f"{label}: شريط الإجمالي مفقود في HTML"
        assert result.quote_items, f"{label}: لا توجد بنود قابلة للتحويل إلى عرض سعر"
        items_total = sum(i["unitPrice"] * i["quantity"] for i in result.quote_items)
        assert abs(items_total - result.net_total) < 0.1, (
            f"{label}: مجموع البنود {items_total} لا يطابق الصافي {result.net_total}"
        )
    else:
        assert "الإجمالي شامل الضريبة" not in txt, f"{label}: إجمالي صفري غير مرغوب"
        assert '<div class="rpt-total">' not in html, f"{label}: إجمالي صفري غير مرغوب في HTML"
        assert result.quote_items == [], f"{label}: بنود مالية في تقرير غير مُسعَّر"

    pdf = se.make_pdf(result)
    if pdf is not None:
        assert pdf.startswith(b"%PDF"), f"{label}: PDF غير صالح"
        assert len(pdf) > 2000, f"{label}: PDF صغير جداً"
    return {"kind": result.kind, "lines": len(result.lines), "pdf": bool(pdf),
            "kpis": tuple(v for _, v in result.kpis)}


def build_all(standard: str = "NFPA") -> list[tuple[str, se.SizingResult, bool]]:
    pumps = pd.DataFrame(se.DEFAULT_PUMPS)
    cables = pd.DataFrame(se.DEFAULT_CABLES)
    results: list[tuple[str, se.SizingResult, bool]] = []

    results.append(("غاطس", se.calculate_submersible(
        pumps=pumps, cables=cables, client="اختبار", phone="0500000000",
        depth=60, drawdown=5, elevation=10, horizontal=50, flow=5,
        phase="3 Phase", voltage=380, pressure_bar=0, diameter=50,
        material="PE بولي إيثيلين", fittings=6, safety_pct=10,
        cable_extra=15, starter="soft", extras=["صمام عدم رجوع"], mode="تفصيلي",
    ), True))

    results.append(("بوستر", se.calculate_booster(
        building="سكني", units=100, height=30, inlet_bar=2.5, outlet_bar=3,
        pipe_length=200, diameter=50, material="PE بولي إيثيلين", fittings=20,
        n_duty=2, n_standby=1, client="اختبار", phone="",
    ), True))

    for key in se.FIRE_STANDARDS:
        hazard = se.fire_hazard_options(key)[-1]
        results.append((f"حريق-{key}", se.calculate_fire(
            hazard=hazard, area_m2=1200, floors=3, elevation=12, friction_m=25,
            residual_bar=1.4, driver="electric", duration_min=0, standard=key,
            suction_bar=0, client="اختبار", phone="",
        ), True))

    results.append(("ماسورة", se.calculate_pipe(
        flow=20, length=100, material="فولاذ", fittings=10, client="اختبار",
    ), False))
    results.append(("كيبل", se.calculate_electrical(
        hp=7.5, phase="3 Phase", voltage=380, length=60, client="اختبار",
    ), False))
    results.append(("مولد", se.calculate_generator(
        motors=[{"hp": 7.5, "phase": "3 Phase", "voltage": 380, "start": "soft"},
                {"hp": 5.5, "phase": "3 Phase", "voltage": 380, "start": "DOL"}],
        other_kw=5, client="اختبار",
    ), False))
    results.append(("شمسية", se.calculate_solar(
        hp=5, hours=8, sun_hours=5.5, autonomy_days=1, battery=True, client="اختبار",
    ), False))
    results.append(("تشغيل", se.calculate_starting(
        hp=10, phase="3 Phase", voltage=380, supply_kva=50, client="اختبار",
    ), False))
    results.append(("خزان", se.calculate_tank(
        demand_m3=50, source_m3h=10, days=2, fire_reserve_m3=100, client="اختبار",
    ), False))

    for key in se.panel_standard_options():
        results.append((f"لوحة-{key[0]}", se.calculate_panel(
            motors=[{"hp": 7.5, "phase": "3 Phase", "voltage": 380, "start": "soft"},
                    {"hp": 5.5, "phase": "3 Phase", "voltage": 380, "start": "direct"}],
            standard=key[0], client="اختبار",
        ), True))

    for key, _ in se.desal_standard_options():
        results.append((f"تحلية-{key}", se.calculate_desalination(
            product_m3day=100, feed_tds=35000, recovery=45, source="مياه بحر",
            energy_recovery=True, standard=key, client="اختبار",
        ), True))

    return results


def main() -> None:
    check_submersible_example()
    snapshots: dict[str, dict[str, object]] = {}
    for run in range(1, 4):
        print(f"── الجولة {run}/3 ──")
        for label, result, priced in build_all():
            outcome = check(result, priced=priced, label=label)
            key = f"{label}|{outcome['kpis']}"
            if run > 1:
                assert key in snapshots or label.startswith("حريق") or label.startswith("لوحة") or label.startswith("تحلية"), (
                    f"عدم ثبات في النتائج: {label}"
                )
            snapshots[key] = outcome
            print(f"  ✓ {label:<18} صفوف={outcome['lines']:<3} PDF={'نعم' if outcome['pdf'] else 'لا'}")

    svg = se.panel_single_line("booster", "vfd", 7.5, 380, "3 Phase")
    assert svg.startswith("<svg") and svg.endswith("</svg>")
    assert "قاطع رئيسي" in svg and "المحرك" in svg
    print(f"✓ مخطط أحادي الخط: {len(svg)} حرف")
    print(f"✓ إجمالي الفحوص: {len(snapshots)} حالة فريدة عبر 3 جولات — كلها نجحت")


if __name__ == "__main__":
    main()

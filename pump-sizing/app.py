"""
مِعْيار — منصة التصميم الهندسي للمياه والكهرباء
================================================
كل أداة في قسم مستقل يُختار من الشريط الجانبي:
غاطس، بوستر، حريق، ماسورة، كيبل/حماية، مولد، شمسية، خزان،
تحلية، تشغيل، لوحات كهربائية، مخطط أحادي الخط، ومعايير ومراجع.

التشغيل:
    pip install -r requirements.txt
    streamlit run app.py
"""
from __future__ import annotations

import io
import json
import os
from datetime import datetime, timezone
from typing import Any

import pandas as pd
import streamlit as st

from sizing_engine import (
    DEFAULT_CABLES,
    DEFAULT_PUMPS,
    DESAL_STANDARDS,
    EXTRAS,
    FIRE_STANDARDS,
    MATERIAL_ROUGHNESS,
    PANEL_STANDARDS,
    REFERENCE_SOURCES,
    START_METHODS,
    STANDARD_DIAMETERS,
    calculate_booster,
    calculate_desalination,
    calculate_electrical,
    calculate_fire,
    calculate_generator,
    calculate_panel,
    calculate_pipe,
    calculate_solar,
    calculate_starting,
    calculate_submersible,
    calculate_tank,
    choose_pipe_diameter,
    desal_standard_options,
    fire_hazard_options,
    fire_standard_options,
    make_pdf,
    normalize_columns,
    panel_single_line,
    panel_standard_options,
    quote_html,
    quote_text,
    SizingResult,
)

# ============================================================
#  1) إعداد الصفحة والهوية البصرية
# ============================================================
st.set_page_config(
    page_title="مِعْيار | منصة التصميم الهندسي",
    page_icon="💧",
    layout="wide",
    # القائمة انتقلت إلى لوحة تحكم مِعْيار؛ لا شريط جانبي داخل الأداة
    initial_sidebar_state="collapsed",
)

st.markdown(
    """
    <style>
    :root { --ink:#111820; --paper:#f6f3ea; --brass:#c89937; --muted:#6b7280; }
    html, body, [class*="css"] { direction: rtl; text-align: right; }
    /* لا شريط جانبي داخل الإطار: هذا هو سبب الخط الذي يظهر في المنتصف */
    section[data-testid="stSidebar"] { display: none !important; }
    div[data-testid="stSidebarCollapsedControl"],
    button[data-testid="stSidebarCollapseButton"] { display: none !important; }
    .block-container { max-width: 1180px; padding-top: 1.2rem; }
    .miyar-hero {
        background: var(--ink); color: #f8f5ec; border-right: 5px solid var(--brass);
        padding: 16px 22px; margin-bottom: 18px;
    }
    .miyar-hero h1 { margin:0; font-size: 24px; font-weight: 800; }
    .miyar-hero p { margin:6px 0 0; color:#c8cdd4; font-size:13px; }
    .miyar-kicker { font: 600 10px/1 ui-monospace, monospace; letter-spacing:.18em; color:var(--brass); }
    .kpi { border:1px solid rgba(17,24,32,.12); background:#fff; padding:12px 14px; position:relative; }
    .kpi::before { content:""; position:absolute; top:-1px; right:-1px; width:26px; height:2px; background:var(--brass); }
    .kpi .lbl { font-size:10px; color:var(--muted); font-weight:700; letter-spacing:.05em; }
    .kpi .val { font-size:20px; font-weight:800; color:var(--ink); margin-top:4px; font-variant-numeric:tabular-nums; }
    .warn { border-right:4px solid #d97706; background:#fffbeb; padding:10px 14px; margin:8px 0; }
    .stButton>button, div[data-testid="stDownloadButton"]>button { border-radius:0 !important; font-weight:800 !important; }
    div[data-testid="stDownloadButton"]>button { background:var(--ink) !important; color:#fff !important; }
    .ref-card { border:1px solid rgba(17,24,32,.14); border-right:4px solid var(--brass);
                background:#fffdf7; padding:12px 14px; margin:8px 0; }
    .ref-card b { font-size:13px; }
    .ref-card small { color:var(--muted); font:11px/1.7 ui-monospace, monospace; }
    @media (max-width: 640px) {
        .block-container { padding: 1rem .7rem 3rem; }
        .miyar-hero h1 { font-size: 19px; }
        .kpi .val { font-size: 17px; }
    }
    </style>
    """,
    unsafe_allow_html=True,
)

# ============================================================
#  2) الشريط الجانبي: الأقسام + العميل + المخزون
# ============================================================
SECTIONS: list[tuple[str, str]] = [
    ("💧 غاطس الآبار", "submersible"),
    ("🏢 بوستر المباني", "booster"),
    ("🔥 مكافحة الحريق", "fire"),
    ("🧵 الماسورة", "pipe"),
    ("🔌 الكيبل والحماية", "electrical"),
    ("🔋 المولد", "generator"),
    ("☀️ الطاقة الشمسية", "solar"),
    ("🛢️ الخزان", "tank"),
    ("🌊 محطات التحلية", "desalination"),
    ("▶️ طرق التشغيل", "starting"),
    ("⚡ تصميم اللوحات", "panel"),
    ("🗺️ مخطط أحادي الخط", "sld"),
    ("📚 المعايير والمراجع", "refs"),
]

PIPE_DIAMETERS = [25, 32, 40, 50, 63, 75, 90, 110, 125, 160]
DIAMETER_LABELS = {
    25: "1 بوصة (25 مم)",
    32: "1¼ بوصة (32 مم)",
    40: "1½ بوصة (40 مم)",
    50: "2 بوصة (50 مم)",
    63: "2½ بوصة (63 مم)",
    75: "3 بوصة (75 مم)",
    90: "3½ بوصة (90 مم)",
    110: "4 بوصة (110 مم)",
    125: "5 بوصة (125 مم)",
    160: "6 بوصة (160 مم)",
}

# ============================================================
#  2) القسم يأتي من لوحة تحكم مِعْيار عبر الرابط (?section=...)
#     لم يعد هناك selectbox ولا شريط جانبي (كانا يسببان خطاً في المنتصف)
# ============================================================
_KIND_TO_LABEL = {kind: label for label, kind in SECTIONS}
_requested_kind = str(st.query_params.get("section", "")).strip()
section_kind = _requested_kind if _requested_kind in _KIND_TO_LABEL else "submersible"
section = _KIND_TO_LABEL[section_kind]

# بيانات المشروع والمخزون داخل المحتوى — تبقى متاحة دون شريط جانبي
with st.expander("بيانات المشروع ومخزون المضخات", expanded=False):
    st.markdown("**بيانات المشروع**")
    client = st.text_input("اسم العميل / المؤسسة", placeholder="مثال: مزرعة أبو خالد", key="client")
    phone = st.text_input("رقم الجوال (اختياري)", placeholder="05xxxxxxxx", key="phone")
    st.markdown("**مخزون المضخات**")
    uploaded = st.file_uploader("رفع كتالوج Excel / CSV (اختياري)", type=["xlsx", "xls", "csv"], key="catalog")
    st.caption("الأعمدة: model, hp, max_head, flow, price — واختياري: phase, eff")

st.caption("الأسعار بالريال السعودي · ضريبة القيمة المضافة 15% تُضاف تلقائياً")
st.markdown(
    '<div class="warn">⚠️ أداة تقدير أولية — لا تُغني عن مراجعة مهندس مرخّص أو كتالوج المصنّع. '
    'تظهر تحذيرات الافتراضات كاملة مع كل تقرير.</div>',
    unsafe_allow_html=True,
)

st.markdown(
    '<div class="miyar-hero">'
    '<div class="miyar-kicker">MI\'YAR / WATER & ELECTRICITY ENGINEERING DESK</div>'
    f"<h1>{section}</h1>"
    "<p>تقارير فنية موحّدة بصيغة «الدفتر الصناعي» — لكل قسم مدخلاته ومخرجاته المستقلة.</p></div>",
    unsafe_allow_html=True,
)


@st.cache_data(show_spinner=False)
def load_catalog(uploaded_bytes: bytes | None, filename: str | None) -> tuple[pd.DataFrame, pd.DataFrame]:
    if uploaded_bytes:
        try:
            reader = io.BytesIO(uploaded_bytes)
            raw = pd.read_excel(reader) if str(filename).lower().endswith((".xlsx", ".xls")) else pd.read_csv(reader)
            pumps = normalize_columns(raw)
            required = {"model", "hp", "max_head", "flow", "price"}
            if not required.issubset(pumps.columns):
                raise ValueError(f"الأعمدة الناقصة: {sorted(required - set(pumps.columns))}")
            if "phase" not in pumps.columns:
                pumps["phase"] = "3 Phase"
            if "eff" not in pumps.columns:
                pumps["eff"] = 0.75
            st.success(f"✅ تم تحميل {len(pumps)} مضخة من ملفك")
            return pumps, pd.DataFrame(DEFAULT_CABLES)
        except Exception as exc:  # noqa: BLE001
            st.warning(f"تعذّر قراءة الملف ({exc}) — سيُستخدم المخزون المدمج.")
    return pd.DataFrame(DEFAULT_PUMPS), pd.DataFrame(DEFAULT_CABLES)


pumps_df, cables_df = load_catalog(uploaded.getvalue() if uploaded else None, uploaded.name if uploaded else None)

# ============================================================
#  3) عرض التقرير الموحّد
# ============================================================
# مراجعة المراجع العالمية 2026-11-21: تحذيرات ثابتة تُعرض مع كل تقرير
DESIGN_ASSUMPTION_NOTICES: list[str] = [
    "لم يُحسب NPSHa — أدرج NPSHr من كتالوج المصنّع قبل اعتماد الاختيار.",
    "منحنى المضخة مستوفى خطياً من 3 نقاط توضيحية؛ لا تنبؤ خارج النطاق المدخل.",
    "الخشونة اسمية ولا تشمل التقادم أو الترسبات؛ معامل K للتجهيزات موحّد تقريباً.",
    "مقاومة الكيبل محسوبة عند 20°م؛ الهبوط عند التشغيل أعلى، والحد المعتمد غير مؤكد.",
    "اختيار القاطع أولي (1.25×تيار التصميم)؛ راجع منحنى الرحلة وتيار الإقلاع.",
    "حد محرك الغاطس 15 حصان افتراضي؛ راجع قطر البئر ومواصفة المصنّع.",
    "أرقام جداول السعة/الهبوط من معايير مدفوعة؛ راجع النسخة المعتمدة لدى الجهة المختصة.",
]


_RUNS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".runtime", "runs.jsonl")


def record_run(result: SizingResult) -> None:
    """سجّل كل تقرير مُنشأ ليظهر في لوحة مِعْيار الموحّدة (محلياً، بلا خدمة خارجية)."""
    try:
        quote_no = str(getattr(result, "quote_no", "") or "")
        if st.session_state.get("_last_recorded_quote") == quote_no:
            return  # إعادة تشغيل Streamlit لا تُعدّ حساباً جديداً
        st.session_state["_last_recorded_quote"] = quote_no
        row = {
            "section": str(getattr(result, "kind", "") or ""),
            "quoteNo": quote_no,
            "tenantId": str(st.query_params.get("tenant", "") or "")[:80],
            "client": str(st.session_state.get("client", "") or "")[:120],
            "kpis": [
                {"label": str(label)[:80], "value": str(value)[:80]}
                for label, value in (getattr(result, "kpis", None) or [])[:5]
            ],
            "priced": bool(getattr(result, "priced", False)),
            "netTotal": round(float(getattr(result, "net_total", 0) or 0), 2),
            "quoteItems": [
                {
                    "itemName": str(item.get("itemName", ""))[:120],
                    "description": str(item.get("description", ""))[:300],
                    "quantity": 1,
                    "unitPrice": round(float(item.get("unitPrice", 0) or 0), 2),
                }
                for item in (getattr(result, "quote_items", None) or [])[:20]
                if str(item.get("itemName", "")).strip() and float(item.get("unitPrice", 0) or 0) > 0
            ],
            "at": datetime.now(timezone.utc).isoformat(),
        }
        os.makedirs(os.path.dirname(_RUNS_FILE), exist_ok=True)
        with open(_RUNS_FILE, "a", encoding="utf-8") as handle:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    except Exception:  # noqa: BLE001 — التسجيل لا يجب أن يكسر الحساب
        pass


def show_report(result: SizingResult, svg: str = "") -> None:
    record_run(result)
    st.success("✅ تم تحليل المنظومة وإنشاء التقرير الفني.")
    if result.kpis:
        cols = st.columns(min(len(result.kpis), 5))
        for col, (label, value) in zip(cols, result.kpis):
            col.markdown(
                f'<div class="kpi"><div class="lbl">{label}</div><div class="val">{value}</div></div>',
                unsafe_allow_html=True,
            )
    for warning in [*DESIGN_ASSUMPTION_NOTICES, *result.warnings]:
        st.markdown(f'<div class="warn">⚠️ {warning}</div>', unsafe_allow_html=True)

    with st.expander("🔍 التحليل الهندسي الكامل", expanded=False):
        for key, value in result.details:
            st.write(f"**{key}:** {value}")
        st.write("**الافتراضات والمراجع:**")
        for item in result.assumptions:
            st.write("• " + item)

    st.markdown("### 📄 التقرير الفني")
    st.markdown(quote_html(result), unsafe_allow_html=True)
    if svg:
        st.markdown("### ⚡ مخطط اللوحة أحادي الخط")
        st.markdown(svg, unsafe_allow_html=True)
        st.download_button(
            "💾 تحميل المخطط SVG", data=svg.encode("utf-8"),
            file_name=f"لوحة_{result.quote_no}.svg", mime="image/svg+xml",
            key=f"svg_{result.quote_no}",
        )

    text = quote_text(result)
    with st.expander("📋 نسخة نصية (للوصول السريع / الواتساب)", expanded=False):
        st.code(text, language="markdown")
    pdf = make_pdf(result)
    b1, b2 = st.columns(2)
    with b1:
        st.download_button(
            "📥 تحميل التقرير TXT", data=text.encode("utf-8"),
            file_name=f"تقرير_{result.quote_no}.txt", mime="text/plain",
            use_container_width=True, key=f"txt_{result.quote_no}",
        )
    with b2:
        if pdf:
            st.download_button(
                "📄 تحميل التقرير PDF", data=pdf,
                file_name=f"تقرير_{result.quote_no}.pdf", mime="application/pdf",
                use_container_width=True, key=f"pdf_{result.quote_no}",
            )
        else:
            st.caption("لتفعيل زر PDF ثبّت: reportlab arabic-reshaper python-bidi")


def render_if(kind: str) -> None:
    """لا يُظهر التقرير إلا إذا كان تابعاً للقسم الحالي."""
    result = st.session_state.get("report")
    if isinstance(result, SizingResult) and result.kind == kind:
        show_report(result, st.session_state.get("report_svg", ""))


# ============================================================
#  4) الأقسام — كل أداة في قسم مستقل
# ============================================================
if section_kind == "submersible":
    st.subheader("تحديد حجم الغطاس والكيبل")
    mode = st.radio(
        "وضع العمل", ["أفراد / مزرعة (مبسط)", "مقاولون / مشاريع (تفصيلي)"],
        horizontal=True, key="sub_mode",
    )
    detailed = mode.startswith("مقاولون")
    c1, c2, c3 = st.columns(3)
    with c1:
        depth = st.number_input("عمق مستوى الماء (م)", 5, 500, 60, 1, key="sub_depth")
    with c2:
        flow = st.number_input("المطلوب (م³/ساعة)", 0.5, 100.0, 5.0, 0.5, key="sub_flow")
    with c3:
        elevation = st.number_input("الرفع فوق الأرض للخزان (م)", 0, 200, 10, 1, key="sub_elev")
    c4, c5, c6 = st.columns(3)
    with c4:
        horizontal_m = st.number_input("المسافة الأفقية للماسورة (م)", 0, 2000, 50, 5, key="sub_horiz")
    with c5:
        phase = st.selectbox("الكهرباء المتوفرة", ["3 Phase", "1 Phase"], key="sub_phase")
    with c6:
        voltage = st.selectbox("الجهد (فولت)", [380, 220] if phase.startswith("3") else [220], key="sub_volt")
    if detailed:
        d1, d2, d3 = st.columns(3)
        with d1:
            drawdown = st.number_input("الهبوط عند الضخ (Drawdown، م)", 0, 100, 5, 1, key="sub_dd")
            material = st.selectbox("مادة الماسورة", list(MATERIAL_ROUGHNESS), key="sub_mat")
        with d2:
            diameter = st.selectbox(
                "قطر الماسورة", PIPE_DIAMETERS,
                format_func=lambda d: DIAMETER_LABELS[d], index=2, key="sub_dia",
            )
            pressure_bar = st.number_input("ضغط مطلوب عند الخروج (بار)", 0.0, 20.0, 0.0, 0.5, key="sub_press")
        with d3:
            fittings = st.number_input("عدد الوصلات والركب", 0, 100, 6, 1, key="sub_fit")
            safety_pct = st.slider("هامش الأمان (%)", 5, 30, 10, key="sub_safety")
        cable_extra = st.number_input("متر إضافي للكيبل (لوحة + رأس البئر)", 5, 100, 15, 5, key="sub_extra")
        starter = st.selectbox("نوع بادئ الحركة", list(START_METHODS), format_func=lambda k: START_METHODS[k]["label"], key="sub_start")
        extras = st.multiselect("ملحقات إضافية", list(EXTRAS), key="sub_extras")
        e1, e2, e3 = st.columns(3)
        with e1:
            ambient_c = st.number_input("حرارة المحيطة (°م)", 20, 70, 30, 5, key="sub_amb")
        with e2:
            grouping = st.number_input("كيبلات في نفس المسار", 1, 9, 1, 1, key="sub_group")
        with e3:
            conductor = st.selectbox("مادة الموصل", [("cu", "نحاس"), ("al", "ألمنيوم")],
                                     format_func=lambda x: x[1], key="sub_cond")[0]
        motor_eff = st.number_input("كفاءة المحرك من اللوحة", 0.60, 0.98, 0.85, 0.01, key="sub_motor_eff")
        power_factor = st.number_input("معامل القدرة cosφ من اللوحة", 0.60, 0.99, 0.85, 0.01, key="sub_pf")
    else:
        drawdown, material, pressure_bar = 5.0, "PE بولي إيثيلين", 0.0
        diameter, fittings, safety_pct = choose_pipe_diameter(flow), 4, 10.0
        cable_extra, starter, extras = 15, "direct", []
        ambient_c, grouping, conductor = 30, 1, "cu"
        motor_eff, power_factor = 0.85, 0.85
        st.caption(f"تم اختيار ماسورة {DIAMETER_LABELS[diameter]} تلقائياً حسب التدفق، وهامش أمان 10%.")

    if st.button("احسب الغاطس وأنشئ التقرير 🚀", use_container_width=True, key="sub_calc"):
        st.session_state["report"] = calculate_submersible(
            pumps=pumps_df, cables=cables_df, client=client.strip(), phone=phone.strip(),
            depth=float(depth), drawdown=float(drawdown), elevation=float(elevation),
            horizontal=float(horizontal_m), flow=float(flow), phase=phase, voltage=int(voltage),
            pressure_bar=float(pressure_bar), diameter=int(diameter), material=material,
            fittings=int(fittings), safety_pct=float(safety_pct), cable_extra=int(cable_extra),
            starter=starter, extras=extras, mode=mode,
            motor_eff=float(motor_eff), power_factor=float(power_factor),
            ambient_c=float(ambient_c), grouping=int(grouping), conductor=conductor,
        )
        st.session_state["report_svg"] = ""
    render_if("submersible")

elif section_kind == "booster":
    st.subheader("تصميم منظومة بوستر المباني")
    st.caption("التدفق = عدد الوحدات × الاستهلاك لكل وحدة × عامل التنوع، مع خيار N+1 وتحكم ترددي VFD.")
    b1, b2, b3 = st.columns(3)
    with b1:
        building = st.selectbox("نوع المبنى", ["سكني", "تجاري", "فندقي", "مستشفى"], key="bst_type")
        units = st.number_input("عدد الوحدات / الشقق", 1, 2000, 100, 1, key="bst_units")
    with b2:
        height = st.number_input("ارتفاع أعلى نقطة (م)", 0, 300, 30, 1, key="bst_h")
        inlet_bar = st.number_input("ضغط الدخول المتاح (بار)", 0.0, 10.0, 2.5, 0.1, key="bst_in")
    with b3:
        outlet_bar = st.number_input("ضغط المخرج المطلوب (بار)", 1.0, 10.0, 3.0, 0.1, key="bst_out")
        pipe_length = st.number_input("طول الماسورة (م)", 10, 2000, 200, 10, key="bst_len")
    b4, b5, b6 = st.columns(3)
    with b4:
        b_diameter = st.selectbox("قطر الماسورة (مم)", [32, 40, 50, 63, 75, 90, 110], index=2, key="bst_dia")
        b_material = st.selectbox("المادة", list(MATERIAL_ROUGHNESS), key="bst_mat")
    with b5:
        b_fittings = st.number_input("عدد التركيبات", 0, 200, 20, 1, key="bst_fit")
        n_duty = st.number_input("مضخات تشغيل", 1, 6, 2, 1, key="bst_duty")
    with b6:
        n_standby = st.number_input("مضخات احتياطي", 0, 4, 1, 1, key="bst_sb")
    if st.button("احسب البوستر وأنشئ التقرير 🚀", use_container_width=True, key="bst_calc"):
        st.session_state["report"] = calculate_booster(
            building=building, units=int(units), height=float(height),
            inlet_bar=float(inlet_bar), outlet_bar=float(outlet_bar),
            pipe_length=float(pipe_length), diameter=int(b_diameter), material=b_material,
            fittings=int(b_fittings), n_duty=int(n_duty), n_standby=int(n_standby),
            client=client.strip(), phone=phone.strip(),
        )
        st.session_state["report_svg"] = panel_single_line(
            "booster", "vfd", float(st.session_state["report"].pump.get("kw", 1)) * 1.34, 380, "3 Phase"
        )
    render_if("booster")

elif section_kind == "fire":
    st.subheader("تصميم منظومة مكافحة الحريق")
    f1, f2, f3 = st.columns([1.4, 1, 1])
    with f1:
        std_key = st.selectbox("المعيار المعتمد", [k for k, _ in fire_standard_options()],
                               format_func=lambda k: dict(fire_standard_options())[k], key="fire_std")
    with f2:
        hazard = st.selectbox("تصنيف الخطورة", fire_hazard_options(std_key), key="fire_hz")
    with f3:
        driver = st.selectbox("محرك المضخة", ["electric", "diesel"],
                              format_func=lambda v: "كهربائي" if v == "electric" else "ديزل", key="fire_drv")
    f4, f5, f6 = st.columns(3)
    with f4:
        area_m2 = st.number_input("مساحة المنشأة (م²)", 50, 100000, 1200, 50, key="fire_area")
        floors = st.number_input("عدد الطوابق", 1, 100, 2, 1, key="fire_floors")
    with f5:
        elev_f = st.number_input("الارتفاع الثابت (م)", 0, 300, 12, 1, key="fire_elev")
        friction_f = st.number_input("فقد الاحتكاك (م)", 0, 300, 25, 1, key="fire_fric")
    with f6:
        residual = st.number_input("الضغط المتبقي (بار)", 0.5, 10.0, 1.4, 0.1, key="fire_res")
        suction = st.number_input("ضغط الشفط الساكن (بار)", 0.0, 5.0, 0.0, 0.1, key="fire_suc")
    duration = st.number_input("زمن الاستمرارية (دقيقة) — 0 = حسب المعيار", 0, 300, 0, 15, key="fire_dur")
    if st.button("احسب منظومة الحريق وأنشئ التقرير 🚀", use_container_width=True, key="fire_calc"):
        st.session_state["report"] = calculate_fire(
            hazard=hazard, area_m2=float(area_m2), floors=int(floors), elevation=float(elev_f),
            friction_m=float(friction_f), residual_bar=float(residual), driver=driver,
            duration_min=int(duration), standard=std_key, suction_bar=float(suction),
            client=client.strip(), phone=phone.strip(),
        )
        st.session_state["report_svg"] = panel_single_line("fire", "direct", 40, 380, "3 Phase")
    render_if("fire")

elif section_kind == "pipe":
    st.subheader("اختيار قطر الماسورة")
    p1, p2, p3 = st.columns(3)
    with p1:
        p_flow = st.number_input("التدفق (م³/ساعة)", 0.5, 500.0, 20.0, 0.5, key="pipe_q")
    with p2:
        p_len = st.number_input("الطول (م)", 5, 5000, 100, 5, key="pipe_l")
    with p3:
        p_mat = st.selectbox("المادة", list(MATERIAL_ROUGHNESS), key="pipe_mat")
    p4, p5 = st.columns(2)
    with p4:
        p_fit = st.number_input("عدد التركيبات", 0, 500, 10, 1, key="pipe_f")
    with p5:
        p_vel = st.number_input("أقصى سرعة مسموحة (م/ث)", 0.5, 5.0, 2.0, 0.1, key="pipe_v")
    if st.button("احسب القطر", use_container_width=True, key="pipe_calc"):
        st.session_state["report"] = calculate_pipe(
            flow=float(p_flow), length=float(p_len), material=p_mat, fittings=int(p_fit),
            max_velocity=float(p_vel), client=client.strip(), phone=phone.strip(),
        )
        st.session_state["report_svg"] = ""
    render_if("pipe")
    st.caption("الأقطار القياسية: " + " · ".join(str(d) for d in STANDARD_DIAMETERS) + " مم")

elif section_kind == "electrical":
    st.subheader("حساب الكيبل والحماية الكهربائية")
    e1, e2, e3 = st.columns(3)
    with e1:
        e_hp = st.number_input("قدرة المحرك (حصان)", 0.5, 500.0, 7.5, 0.5, key="el_hp")
    with e2:
        e_phase = st.selectbox("الطور", ["3 Phase", "1 Phase"], key="el_ph")
    with e3:
        e_volt = st.selectbox("الجهد (فولت)", [380, 220] if e_phase.startswith("3") else [220], key="el_v")
    e4, e5, e6 = st.columns(3)
    with e4:
        e_len = st.number_input("طول الكيبل (م)", 5, 2000, 60, 5, key="el_len")
        e_cond = st.selectbox("الموصل", [("cu", "نحاس"), ("al", "ألمنيوم")], format_func=lambda x: x[1], key="el_cond")[0]
    with e5:
        e_amb = st.number_input("درجة الحرارة المحيطة (°م)", 20, 70, 40, 5, key="el_amb")
    with e6:
        e_group = st.number_input("عدد الكيبلات في نفس المسار", 1, 12, 1, 1, key="el_grp")
    if st.button("احسب الكيبل والحماية", use_container_width=True, key="el_calc"):
        st.session_state["report"] = calculate_electrical(
            hp=float(e_hp), phase=e_phase, voltage=int(e_volt), length=int(e_len),
            conductor=e_cond, ambient_c=int(e_amb), grouped=int(e_group),
            client=client.strip(), phone=phone.strip(),
        )
        st.session_state["report_svg"] = ""
    render_if("electrical")

elif section_kind == "generator":
    st.subheader("تحديد حجم المولد")
    n_motors = st.number_input("عدد المحركات", 1, 12, 2, 1, key="gen_n")
    motors: list[dict[str, Any]] = []
    for i in range(int(n_motors)):
        g1, g2, g3, g4 = st.columns(4)
        with g1:
            m_hp = st.number_input(f"حصان محرك {i+1}", 0.5, 500.0, 7.5, 0.5, key=f"gen_hp_{i}")
        with g2:
            m_ph = st.selectbox(f"طور محرك {i+1}", ["3 Phase", "1 Phase"], key=f"gen_ph_{i}")
        with g3:
            m_v = st.selectbox(f"جهد محرك {i+1}", [380, 220], key=f"gen_v_{i}")
        with g4:
            m_s = st.selectbox(f"إقلاع محرك {i+1}", list(START_METHODS),
                               format_func=lambda k: START_METHODS[k]["label"], key=f"gen_s_{i}")
        motors.append({"hp": m_hp, "phase": m_ph, "voltage": m_v, "start": m_s})
    other_kw = st.number_input("أحمال أخرى (كيلوواط)", 0.0, 500.0, 5.0, 1.0, key="gen_other")
    if st.button("احسب حجم المولد", use_container_width=True, key="gen_calc"):
        st.session_state["report"] = calculate_generator(
            motors=motors, other_kw=float(other_kw), client=client.strip(), phone=phone.strip(),
        )
        st.session_state["report_svg"] = ""
    render_if("generator")

elif section_kind == "solar":
    st.subheader("منظومة ضخ شمسية")
    s1, s2, s3 = st.columns(3)
    with s1:
        sol_hp = st.number_input("قدرة المضخة (حصان)", 0.5, 200.0, 5.0, 0.5, key="sol_hp")
        sol_hours = st.number_input("ساعات التشغيل اليومية", 1.0, 24.0, 8.0, 0.5, key="sol_h")
    with s2:
        sol_sun = st.number_input("ساعات الشمس الذروة", 2.0, 9.0, 5.5, 0.1, key="sol_sun")
        sol_days = st.number_input("أيام الاستقلالية", 0.0, 10.0, 0.0, 0.5, key="sol_days")
    with s3:
        sol_batt = st.checkbox("إضافة بطارية", key="sol_batt")
        st.caption("المحول يُختار 125% من قدرة المحرك.")
    if st.button("احسب المنظومة الشمسية", use_container_width=True, key="sol_calc"):
        st.session_state["report"] = calculate_solar(
            hp=float(sol_hp), hours=float(sol_hours), sun_hours=float(sol_sun),
            autonomy_days=float(sol_days), battery=bool(sol_batt),
            client=client.strip(), phone=phone.strip(),
        )
        st.session_state["report_svg"] = ""
    render_if("solar")

elif section_kind == "tank":
    st.subheader("تحديد حجم الخزان")
    t1, t2 = st.columns(2)
    with t1:
        t_demand = st.number_input("الاستهلاك اليومي (م³/يوم)", 1.0, 10000.0, 50.0, 1.0, key="tank_q")
        t_days = st.number_input("أيام التخزين", 0.5, 30.0, 2.0, 0.5, key="tank_d")
    with t2:
        t_source = st.number_input("مصدر التغذية (م³/ساعة)", 0.0, 500.0, 10.0, 0.5, key="tank_s")
        t_fire = st.number_input("احتياطي الحريق (م³)", 0.0, 5000.0, 0.0, 10.0, key="tank_f")
    if st.button("احسب حجم الخزان", use_container_width=True, key="tank_calc"):
        st.session_state["report"] = calculate_tank(
            demand_m3=float(t_demand), source_m3h=float(t_source), days=float(t_days),
            fire_reserve_m3=float(t_fire), client=client.strip(), phone=phone.strip(),
        )
        st.session_state["report_svg"] = ""
    render_if("tank")

elif section_kind == "desalination":
    st.subheader("تصميم أولي لمحطة تحلية")
    d1, d2, d3 = st.columns(3)
    with d1:
        d_product = st.number_input("الإنتاج (م³/يوم)", 1.0, 50000.0, 100.0, 1.0, key="desal_q")
        d_tds = st.number_input("ملوحة التغذية (ملجم/لتر)", 500, 50000, 35000, 500, key="desal_tds")
    with d2:
        d_rec = st.number_input("معدل الاسترداد (%)", 20.0, 85.0, 45.0, 1.0, key="desal_rec")
        d_source = st.selectbox("نوع المصدر", ["مياه بحر", "مياه جوفية"], key="desal_src")
    with d3:
        d_erd = st.checkbox("مسترد طاقة (PX/ERD)", value=True, key="desal_erd")
        d_target = st.number_input("ملوحة المخرج المستهدفة", 50, 1000, 300, 50, key="desal_target")
        d_hours = st.number_input("ساعات التشغيل اليومية", 8.0, 24.0, 24.0, 1.0, key="desal_h")
    d_std = st.selectbox("معيار جودة المياه", [k for k, _ in desal_standard_options()],
                         format_func=lambda k: dict(desal_standard_options())[k], key="desal_std")
    if st.button("احسب محطة التحلية", use_container_width=True, key="desal_calc"):
        st.session_state["report"] = calculate_desalination(
            product_m3day=float(d_product), feed_tds=float(d_tds), recovery=float(d_rec),
            source=d_source, energy_recovery=bool(d_erd), product_tds_target=float(d_target),
            hours=float(d_hours), standard=d_std, client=client.strip(), phone=phone.strip(),
        )
        st.session_state["report_svg"] = ""
    render_if("desalination")

elif section_kind == "starting":
    st.subheader("مقارنة طرق الإقلاع واختيار الأنسب")
    st1, st2, st3 = st.columns(3)
    with st1:
        s_hp = st.number_input("قدرة المحرك (حصان)", 0.5, 300.0, 10.0, 0.5, key="st_hp")
    with st2:
        s_ph = st.selectbox("الطور", ["3 Phase", "1 Phase"], key="st_ph")
        s_v = st.selectbox("الجهد", [380, 220] if s_ph.startswith("3") else [220], key="st_v")
    with st3:
        s_kva = st.number_input("قدرة المصدر/المحول (kVA) — 0 إذا غير معروف", 0.0, 5000.0, 0.0, 25.0, key="st_kva")
        s_app = st.selectbox("التطبيق", ["مضخة", "حمولة عامة"], key="st_app")
    if st.button("اختر طريقة التشغيل", use_container_width=True, key="st_calc"):
        st.session_state["report"] = calculate_starting(
            hp=float(s_hp), phase=s_ph, voltage=int(s_v), supply_kva=float(s_kva),
            application=s_app, client=client.strip(), phone=phone.strip(),
        )
        st.session_state["report_svg"] = panel_single_line("general", "soft", float(s_hp), int(s_v), s_ph)
    render_if("starting")
    st.markdown("**مقارنة سريعة:**")
    cmp_rows = "".join(
        f"| {m['label']} | {m['current']} | {m['torque']} | حتى {m['max_kw']:g} كيلوواط | {m['use']} |\n"
        for m in START_METHODS.values()
    )
    st.markdown("| الطريقة | تيار الإقلاع | عزم الإقلاع | المدى | الاستخدام |\n|---|---|---|---|---|\n" + cmp_rows)

elif section_kind == "panel":
    st.subheader("تصميم لوحة التحكم الكهربائية")
    pn1, pn2, pn3 = st.columns(3)
    with pn1:
        pn_motors = st.number_input("عدد المحركات في اللوحة", 1, 8, 2, 1, key="pn_n")
    with pn2:
        pn_v = st.selectbox("جهد التغذية", [380, 220], key="pn_v")
        pn_ph = st.selectbox("الطور", ["3 Phase", "1 Phase"], key="pn_ph")
    with pn3:
        pn_method = st.selectbox("طريقة الإقلاع", list(START_METHODS),
                                 format_func=lambda k: START_METHODS[k]["label"], key="pn_method")
    pn4, pn5, pn6 = st.columns(3)
    with pn4:
        pn_control = st.selectbox("دائرة التحكم", ["حساس ضغط", "حساس مستوى", "عوامة + إنذار", "PLC"], key="pn_ctrl")
    with pn5:
        pn_ip = st.selectbox("درجة الحماية", ["IP54", "IP55", "IP65", "IP20"], key="pn_ip")
    with pn6:
        pn_std = st.selectbox("معيار اللوحة", [k for k, _ in panel_standard_options()],
                              format_func=lambda k: dict(panel_standard_options())[k], key="pn_std")
    motor_list: list[dict[str, Any]] = []
    for i in range(int(pn_motors)):
        q1, q2 = st.columns(2)
        with q1:
            hp_i = st.number_input(f"حصان المحرك {i+1}", 0.5, 300.0, 7.5, 0.5, key=f"pn_hp_{i}")
        with q2:
            st.caption(f"التيار والقاطع يُحسبان آلياً — المحرك {i+1}")
        motor_list.append({"hp": hp_i, "phase": pn_ph, "voltage": pn_v, "start": pn_method})
    if st.button("صمّم اللوحة وأنشئ التقرير", use_container_width=True, key="pn_calc"):
        st.session_state["report"] = calculate_panel(
            motors=motor_list, supply_voltage=int(pn_v), phase=pn_ph, start_method=pn_method,
            control=pn_control, ip_rating=pn_ip, standard=pn_std,
            client=client.strip(), phone=phone.strip(),
        )
        st.session_state["report_svg"] = panel_single_line(
            "general", pn_method, max(float(m["hp"]) for m in motor_list), int(pn_v), pn_ph
        )
    render_if("panel")

elif section_kind == "sld":
    st.subheader("مخطط أحادي الخط (Single Line Diagram)")
    sl1, sl2, sl3 = st.columns(3)
    with sl1:
        sl_kind = st.selectbox("نوع اللوحة", ["general", "booster", "fire"], key="sl_kind",
                               format_func=lambda v: {"general": "عامة", "booster": "بوستر", "fire": "حريق"}[v])
    with sl2:
        sl_method = st.selectbox("طريقة الإقلاع", list(START_METHODS),
                                 format_func=lambda k: START_METHODS[k]["label"], key="sl_method")
    with sl3:
        sl_hp = st.number_input("قدرة أكبر محرك (حصان)", 0.5, 300.0, 10.0, 0.5, key="sl_hp")
        sl_v = st.selectbox("الجهد", [380, 220], key="sl_v")
        sl_ph = st.selectbox("الطور", ["3 Phase", "1 Phase"], key="sl_ph")
    svg = panel_single_line(sl_kind, sl_method, float(sl_hp), int(sl_v), sl_ph)
    st.markdown(svg, unsafe_allow_html=True)
    st.download_button("💾 تحميل المخطط SVG", data=svg.encode("utf-8"),
                       file_name="لوحة_أحادي_الخط.svg", mime="image/svg+xml", key="sl_dl")
    st.caption("المخطط: تغذية داخلة → قاطع رئيسي → قاطع فرعي → طريقة الإقلاع → ريليه حمل زائد → محرك، مع تأريض PE ودائرة تحكم.")

elif section_kind == "refs":
    st.subheader("المعايير والمراجع المعتمدة")
    st.info("جميع القيم استرشادية للتسعير الأولي. الاعتماد النهائي بحساب هيدروليكي/كهربائي معتمد ووفق نسخة الكود المعمول بها في بلد المشروع (AHJ).")
    st.markdown("### 🔥 معايير مكافحة الحريق")
    for std in FIRE_STANDARDS.values():
        st.markdown(
            f'<div class="ref-card"><b>{std["label"]}</b><br><small>{std["refs"]}</small>'
            f'<br>{std["note"]}</div>', unsafe_allow_html=True,
        )
    st.markdown("### ⚡ معايير اللوحات الكهربائية")
    for std in PANEL_STANDARDS.values():
        st.markdown(
            f'<div class="ref-card"><b>{std["label"]}</b><br><small>{std["refs"]}</small></div>',
            unsafe_allow_html=True,
        )
    st.markdown("### 🌊 معايير جودة المياه والتحلية")
    for std in DESAL_STANDARDS.values():
        st.markdown(
            f'<div class="ref-card"><b>{std["label"]}</b><br><small>{std["refs"]}</small></div>',
            unsafe_allow_html=True,
        )
    st.markdown("### 📐 مراجع هندسية عامة")
    for source in REFERENCE_SOURCES:
        st.markdown("• " + source)
    st.caption("النسخة المعمول بها في بلد المشروع (AHJ) هي المرجع المعتمد عند التنفيذ.")
    st.markdown("### 🗂️ نموذج التقرير الفني")
    st.markdown(
        "كل تقرير يُخرج بصيغة موحّدة: **رأس بالهوية** → **بيانات المشروع** → **مؤشرات سريعة (KPI)** → "
        "**جدول المواصفات والحسابات** → **التفاصيل الهندسية** → **التنبيهات** → **مخطط اللوحة** → "
        "**الافتراضات والمراجع** → **الإجمالي المالي (إن وُجد)** → **تذييل التوقيع والصلاحية**. "
        "التقرير متاح بصيغ TXT وHTML وPDF بالعربية RTL."
    )

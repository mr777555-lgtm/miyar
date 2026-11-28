"""
مِعْيار — المحرك الهندسي لحساب أنظمة المضخات
==============================================
وحدة نقية (بدون Streamlit) قابلة للاختبار، تخدم ثلاثة أنظمة:
  1) غاطس الآبار        submersible
  2) بوستر المباني      booster
  3) مضخات الحريق       fire

المراجع الهندسية المعتمدة في الافتراضات:
  - Grundfos: Total Dynamic Head = pumping level + elevation + friction + pressure head
  - Grundfos Pump Curve / PUMP HANDBOOK: الاختيار عند نقطة التشغيل قرب BEP، وتجنّب الإغلاق (shut-off)
  - Grundfos Submersible Motor Guide + NEC: هبوط جهد 3% بتيار المحرك عند الحمل الكامل
  - Darcy–Weisbach / Swamee–Jain لفاقد الاحتكاك
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import pandas as pd

# ---------------------------------------------------------------------------
# ثوابت هندسية
# ---------------------------------------------------------------------------
VAT_RATE = 0.15

# خصائص الماء عند 20°م (ITERM/IAPWS)
WATER_DENSITY = 998.2        # كجم/م³
WATER_DYNAMIC_VISCOSITY = 1.002e-3  # Pa·s
G = 9.80665                  # م/ث²

# النحاس IEC 60228: المقاومة عند 20°م ومعامل الحرارة
COPPER_RHO_20 = 0.01724      # Ω·مم²/م
COPPER_ALPHA = 0.00393       # 1/°م
CABLE_DROP_TEMP_C = 20.0        # أساس جداول هبوط الجهد المعتمدة للمصنّعين
CABLE_OPERATING_TEMP_C = 70.0
COPPER_RHO = COPPER_RHO_20 * (1 + COPPER_ALPHA * (CABLE_OPERATING_TEMP_C - 20))  # ≈0.0213

#reactance الكابل أحادي النواة في الهواء (Ω/كم) حسب IEC 60364-5-52
CABLE_REACTANCE_OHM_KM = {
    1.5: 0.110, 2.5: 0.100, 4: 0.090, 6: 0.085, 10: 0.080,
    16: 0.078, 25: 0.075, 35: 0.073, 50: 0.071, 70: 0.069,
}
POWER_FACTOR = 0.85          # يُستبدل بقيمة لوحة المحرك إن وُجدت
MOTOR_EFF = 0.85             # يُستبدل بقيمة لوحة المحرك إن وُجدت
MOTOR_SERVICE_FACTOR = 1.25  # NEC 430: سعة الموصل = 125% من FLC
MAX_VOLTAGE_DROP = 3.0       # %
DUTY_HEAD_RATIO = 0.85       # للكتالوج المستورد إن غاب منحنى QH
DEFAULT_SAFETY_PCT = 10.0    # هامش واحد على TDH الكلي
MAX_SUBMERSIBLE_MOTOR_HP = 15.0
BASE_AMBIENT_C = 30.0        # درجة مرجعية لجداول التخفيض (IEC 60364-5-52)
MAX_CABLE_TEMP_C = 90.0      # عزل XLPE
GROUPING_DERATING = {1: 1.0, 2: 0.90, 3: 0.80, 4: 0.75, 6: 0.70, 9: 0.65}
STANDARD_MOTOR_HP = [1.0, 1.5, 2.0, 3.0, 4.0, 5.5, 7.5, 10.0, 11.0, 15.0, 20.0]
PRESSURE_HEAD_PER_BAR = 10.197  # م/بار لماء بكثافة 1000 كجم/م³
FITTING_K = 0.3             # معامل فقد التركيبات الواحدة

# مراجع موحّدة تُلحق بكل تقرير — النسخة المعمول بها تُحدد حسب بلد المشروع (AHJ)
REFERENCE_SOURCES: list[str] = [
    "Grundfos, PUMP HANDBOOK — TDH واختيار نقطة التشغيل قرب BEP.",
    "Grundfos, SP Submersible Pumps / Submersible Motor Guide — جداول الكابلات وهبوط الجهد.",
    "NFPA 70 (NEC) 210.19(A) و430؛ IEC 60364-5-52، IEC 60204-1، IEC 61439 — الكابلات والحماية واللوحات.",
    "Darcy–Weisbach مع Colebrook–White التكراري — فقد الاحتكاك في المواسير.",
    "Bell & Gossett TEH-1096B / Grundfos Pressure Boosting — البوستر ووحدات التركيب (Hunter) وNPSH.",
    "NFPA 13/20/22، SASO SBC 401، EN 12845، IS 15105، AS 2419.1، الدفاع المدني المصري — مكافحة الحريق.",
    "WHO Guidelines for Drinking-water Quality، SASO/GSO، NSF/ANSI 58، EU 2020/2184 — جودة المياه والتحلية.",
    "تُطبَّق النسخة المحدّثة المعتمدة في بلد المشروع (AHJ) عند الاعتماد النهائي.",
]

MATERIAL_ROUGHNESS = {
    "PE بولي إيثيلين": 0.0015,
    "PVC": 0.0070,
    "فولاذ": 0.0450,
}
EXTRAS = {
    "صمام عدم رجوع": 350,
    "خزان ضغط 80 لتر": 900,
    "حساس مستوى (Float)": 450,
}
STARTERS = {
    "_direct": ("مباشر (DOL)", 0),
    "soft": ("سوفت ستارتر", 1200),
    "star_delta": ("ستار-دلتا", 1800),
}
DEFAULT_PUMPS: list[dict[str, Any]] = [
    {"model": "Pedrollo 4SR 2/13", "hp": 1.5, "duty_head": 72, "max_head": 85, "flow": 3.6, "price": 1850, "phase": "1 Phase", "eff": 0.70, "curve": [(0, 85), (3.6, 72), (5.0, 58)]},
    {"model": "Local 4SD 3/14", "hp": 2.0, "duty_head": 81, "max_head": 95, "flow": 4.5, "price": 1250, "phase": "1 Phase", "eff": 0.68, "curve": [(0, 95), (4.5, 81), (6.0, 65)]},
    {"model": "Pedrollo 4SR 4/18", "hp": 3.0, "duty_head": 98, "max_head": 115, "flow": 6.0, "price": 2900, "phase": "3 Phase", "eff": 0.72, "curve": [(0, 115), (6.0, 98), (8.0, 80)]},
    {"model": "Grundfos SP 5A-25", "hp": 4.0, "duty_head": 128, "max_head": 150, "flow": 7.0, "price": 4800, "phase": "3 Phase", "eff": 0.76, "curve": [(0, 150), (7.0, 128), (10.0, 100)]},
    {"model": "Pedrollo 4SR 6/20", "hp": 5.5, "duty_head": 140, "max_head": 165, "flow": 9.0, "price": 5600, "phase": "3 Phase", "eff": 0.75, "curve": [(0, 165), (9.0, 140), (12.0, 115)]},
    {"model": "Grundfos SP 8A-30", "hp": 7.5, "duty_head": 157, "max_head": 185, "flow": 10.5, "price": 7500, "phase": "3 Phase", "eff": 0.78, "curve": [(0, 185), (10.5, 157), (14.0, 125)]},
    {"model": "sp5A-52", "hp": 10.0, "duty_head": 430, "max_head": 470, "flow": 5.0, "price": 9800, "phase": "3 Phase", "eff": 0.78, "max_hp": 15.0, "curve": [(0, 470), (5.0, 430), (8.0, 360)]},
    {"model": "Caprari E6P 15/12", "hp": 15.0, "duty_head": 187, "max_head": 220, "flow": 18.0, "price": 13500, "phase": "3 Phase", "eff": 0.80, "max_hp": 15.0, "curve": [(0, 220), (18.0, 187), (24.0, 150)]},
]
DEFAULT_CABLES: list[dict[str, Any]] = [
    {"size": 1.5, "price": 9, "ampacity": 18},
    {"size": 2.5, "price": 12, "ampacity": 24},
    {"size": 4, "price": 18, "ampacity": 32},
    {"size": 6, "price": 26, "ampacity": 42},
    {"size": 10, "price": 42, "ampacity": 58},
    {"size": 16, "price": 65, "ampacity": 78},
    {"size": 25, "price": 95, "ampacity": 105},
    {"size": 35, "price": 130, "ampacity": 125},
    {"size": 50, "price": 180, "ampacity": 155},
    {"size": 70, "price": 250, "ampacity": 195},
]
COLUMN_ALIASES = {
    "model": ["model", "الموديل", "الغطاس"],
    "hp": ["hp", "القدرة", "قدرة"],
    "max_head": ["max_head", "head", "الرفع", "أقصى ارتفاع"],
    "duty_head": ["duty_head", "الرفع عند التشغيل", "رفع التشغيل"],
    "flow": ["flow", "flow_m3h", "التدفق", "الكمية"],
    "price": ["price", "السعر"],
    "phase": ["phase", "الطور"],
    "eff": ["eff", "efficiency", "الكفاءة"],
}

# ---------------------------------------------------------------------------
# نتيجة موحّدة لكل الأنظمة
# ---------------------------------------------------------------------------
@dataclass
class SizingResult:
    kind: str                       # submersible | booster | fire
    title: str
    quote_no: str
    client: str
    phone: str
    lines: list[tuple[str, str]]    # صفوف عرض السعر / التقرير الفني
    details: list[tuple[str, str]]  # تفاصيل هندسية إضافية (الوضع التفصيلي)
    assumptions: list[str]
    warnings: list[str]
    net_total: float
    vat_amount: float
    gross_total: float
    kpis: list[tuple[str, str]]
    # حقول اختيارية للنظام الغاطس (للتوافق مع الواجهة القديمة)
    tdh: float = 0.0
    friction: float = 0.0
    static_head: float = 0.0
    pipe_length: float = 0.0
    velocity: float = 0.0
    pressure_head: float = 0.0
    current: float = 0.0
    cable_length: float = 0.0
    cable_size: float = 0.0
    voltage_drop: float = 0.0
    pump: dict[str, Any] = field(default_factory=dict)
    max_motor_hp: float = 0.0  # الحد الأقصى المسموح لمحرك المضخة
    exact_match: bool = False
    cable_cost: float = 0.0
    panel_cost: float = 0.0
    extras_cost: float = 0.0
    cable_price_m: float = 0.0
    mode: str = ""
    priced: bool = True          # False = تقرير فني فقط بلا إجمالي مالي
    standard_key: str = ""       # مفتاح المعيار المستخدم (إن وُجد)
    panel_text: str = ""         # وصف مخطط اللوحة أحادي الخط (إن وُجد)
    quote_items: list[dict[str, Any]] = field(default_factory=list)  # بنود قابلة للتحويل إلى عرض سعر



@dataclass
class FrictionResult:
    """نتيجة دقيقة لفقد الاحتكاك وفق Darcy–Weisbach + Colebrook–White."""
    loss: float
    velocity: float
    reynolds: float
    darcy_f: float
    major: float
    minor: float


# ---------------------------------------------------------------------------
# دوال مساعدة
# ---------------------------------------------------------------------------
def normalize_columns(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.columns = [str(c).strip().lower().replace(" ", "_") for c in df.columns]
    rename: dict[str, str] = {}
    for col in df.columns:
        for canonical, aliases in COLUMN_ALIASES.items():
            if col in [a.lower().replace(" ", "_") for a in aliases]:
                rename[col] = canonical
                break
    return df.rename(columns=rename)


def choose_pipe_diameter(flow: float) -> int:
    """اختيار قطر أولي حتى 6 بوصات (160 مم) حسب التدفق."""
    if flow <= 4:
        return 32
    if flow <= 8:
        return 40
    if flow <= 15:
        return 50
    if flow <= 30:
        return 75
    if flow <= 60:
        return 110
    return 160


def friction_loss(
    flow_m3h: float, diameter_mm: int, length_m: float, material: str, fittings: int,
) -> FrictionResult:
    """
    Darcy–Weisbach مع حل Colebrook–White التكراري (لا تقريب Swamee–Jain):
        1/√f = -2·log10( ε/(3.7D) + 2.51/(Re·√f) )
    ويُضاف فقد التركيبات K·v²/2g.
    """
    d = diameter_mm / 1000.0
    area = math.pi * d * d / 4.0
    q = max(flow_m3h, 1e-6) / 3600.0
    v = q / area
    reynolds = WATER_DENSITY * v * d / WATER_DYNAMIC_VISCOSITY
    eps = MATERIAL_ROUGHNESS.get(material, 0.0015) / 1000.0

    if reynolds < 1.0:
        reynolds = 1.0
    if reynolds < 2300:
        darcy_f = 64.0 / reynolds                      # تدفق طبقي — حل مغلق
    elif reynolds < 4000:
        f_lam = 64.0 / reynolds
        f_turb = 0.3164 / (reynolds ** 0.25)
        darcy_f = (f_lam + f_turb) / 2.0                # منطقة انتقالية
    else:
        darcy_f = 0.02
        for _ in range(100):
            term = eps / (3.7 * d) + 2.51 / (reynolds * math.sqrt(darcy_f))
            next_f = 1.0 / (-2.0 * math.log10(term)) ** 2
            if abs(next_f - darcy_f) < 1e-12:
                darcy_f = next_f
                break
            darcy_f = next_f

    velocity_head = v * v / (2.0 * G)
    major = darcy_f * (length_m / d) * velocity_head
    minor = fittings * FITTING_K * velocity_head
    return FrictionResult(major + minor, v, reynolds, darcy_f, major, minor)


def motor_power_detail(
    hp: float, phase: str, voltage: int,
    motor_eff: float = MOTOR_EFF, power_factor: float = POWER_FACTOR,
) -> dict[str, float]:
    """حساب دقيق لتيار المحرك من القدرة الميكانيكية وكفاءة المحرك ومعامل القدرة."""
    shaft_kw = hp * 0.746
    input_kw = shaft_kw / max(motor_eff, 0.1)
    denominator = voltage * max(power_factor, 0.1)
    if str(phase).startswith("1"):
        flc = input_kw * 1000.0 / denominator
        factor = 2.0
    else:
        flc = input_kw * 1000.0 / (math.sqrt(3) * denominator)
        factor = math.sqrt(3)
    return {
        "shaft_kw": shaft_kw, "input_kw": input_kw, "flc": flc,
        "design_current": flc * MOTOR_SERVICE_FACTOR, "drop_factor": factor,
        "motor_eff": motor_eff, "power_factor": power_factor,
    }


def motor_current(
    hp: float, phase: str, voltage: int,
    motor_eff: float = MOTOR_EFF, power_factor: float = POWER_FACTOR,
) -> tuple[float, float]:
    """تيار الحمل الكامل وتيار التصميم (125%) — واجهة متوافقة مع بقية الحاسبات."""
    d = motor_power_detail(hp, phase, voltage, motor_eff, power_factor)
    return d["flc"], d["design_current"]


def temperature_derating(ambient_c: float) -> float:
    """IEC 60364-5-52: k₁ = √((θmax−θa)/(θmax−θ₀)) للعزل XLPE 90°م."""
    ambient = min(max(ambient_c, BASE_AMBIENT_C), MAX_CABLE_TEMP_C - 5)
    return math.sqrt((MAX_CABLE_TEMP_C - ambient) / (MAX_CABLE_TEMP_C - BASE_AMBIENT_C))


def grouping_derating(count: int) -> float:
    """IEC 60364-5-52 Table E.6 — مجموعة كابلات في نفس المسار."""
    n = max(int(count), 1)
    factor = 1.0
    for threshold, value in sorted(GROUPING_DERATING.items()):
        if n >= threshold:
            factor = value
    return factor


def conductor_resistance(size_mm2: float, length_m: float, conductor: str = "cu") -> float:
    """مقاومة الموصل عند 20°م وفق جداول هبوط الجهد (Ω لكل نواة)."""
    rho20 = COPPER_RHO_20 if conductor == "cu" else COPPER_RHO_20 * 1.61
    rho = rho20 * (1 + COPPER_ALPHA * (CABLE_DROP_TEMP_C - 20))
    return rho * length_m / max(size_mm2, 0.1)


def conductor_reactance(size_mm2: float, length_m: float) -> float:
    """reactance الموصل (Ω لكل نواة) وفق IEC 60364-5-52."""
    x_per_km = CABLE_REACTANCE_OHM_KM.get(float(size_mm2), 0.070)
    return x_per_km * length_m / 1000.0


def voltage_drop_pct(
    flc: float, voltage: int, phase: str, resistance: float, reactance: float,
    power_factor: float,
) -> float:
    """
    هبوط الجهد المتجهي الدقيق:
      3φ: ΔU% = √3·I·(R·cosφ + X·sinφ)/U·100
      1φ: ΔU% = 2·I·(R·cosφ + X·sinφ)/U·100
    """
    phi = math.acos(min(max(power_factor, 0.1), 1.0))
    factor = 2.0 if str(phase).startswith("1") else math.sqrt(3)
    drop_v = factor * flc * (resistance * math.cos(phi) + reactance * math.sin(phi))
    return drop_v * 100.0 / voltage


def select_cable(
    cables: pd.DataFrame, hp: float, phase: str, voltage: int, length_m: int,
    *, motor_eff: float = MOTOR_EFF, power_factor: float = POWER_FACTOR,
    ambient_c: float = BASE_AMBIENT_C, grouping: int = 1, conductor: str = "cu",
) -> dict[str, Any]:
    """أول مقاس يحقق هبوطاً ≤3% عند FLC وسعة ≥125% FLC بعد معاملات التخفيض."""
    power = motor_power_detail(hp, phase, voltage, motor_eff, power_factor)
    flc, design_i = power["flc"], power["design_current"]
    k_temp = temperature_derating(ambient_c)
    k_group = grouping_derating(grouping)
    chosen: dict[str, Any] | None = None
    best: dict[str, Any] | None = None
    for _, row in cables.sort_values("size").iterrows():
        size = float(row["size"])
        r = conductor_resistance(size, length_m, conductor)
        x = conductor_reactance(size, length_m)
        drop = voltage_drop_pct(flc, voltage, phase, r, x, power_factor)
        usable_ampacity = float(row["ampacity"]) * k_temp * k_group
        candidate = row.to_dict()
        candidate.update({
            "drop_pct": drop, "flc": flc, "design_current": design_i,
            "resistance": r, "reactance": x,
            "ampacity_derated": usable_ampacity,
            "k_temp": k_temp, "k_group": k_group,
        })
        best = candidate
        if drop <= MAX_VOLTAGE_DROP and design_i <= usable_ampacity:
            chosen = candidate
            break
    if chosen is not None:
        return chosen
    result = best or cables.sort_values("size").iloc[-1].to_dict()
    result.setdefault("flc", flc)
    result.setdefault("design_current", design_i)
    size = float(result["size"])
    result["resistance"] = conductor_resistance(size, length_m, conductor)
    result["reactance"] = conductor_reactance(size, length_m)
    result["drop_pct"] = voltage_drop_pct(
        flc, voltage, phase, result["resistance"], result["reactance"], power_factor
    )
    result.setdefault("ampacity_derated", float(result["ampacity"]) * k_temp * k_group)
    result.setdefault("k_temp", k_temp)
    result.setdefault("k_group", k_group)
    result["failed"] = True
    return result


def pump_head_at_flow(pump: dict[str, Any], flow: float) -> tuple[float, bool]:
    """
    الرفع عند نقطة التشغيل من منحنى QH الفعلي (استيفاء خطي بين نقاط المنحنى).
    يعيد (الرفع، داخل_نطاق_المنحنى).
    """
    raw = pump.get("curve")
    points: list[tuple[float, float]]
    if isinstance(raw, (list, tuple)) and len(raw) >= 2:
        points = [(float(q), float(h)) for q, h in raw]
    elif "duty_head" in pump and pd.notna(pump.get("duty_head")):
        points = [(0.0, float(pump["max_head"])), (float(pump["flow"]), float(pump["duty_head"]))]
    else:
        points = [(0.0, float(pump["max_head"])), (float(pump["flow"]), float(pump["max_head"]) * DUTY_HEAD_RATIO)]
    points.sort(key=lambda p: p[0])
    if flow <= points[0][0]:
        return points[0][1], True
    if flow >= points[-1][0]:
        return points[-1][1], False
    for (q1, h1), (q2, h2) in zip(points, points[1:]):
        if q1 <= flow <= q2:
            ratio = (flow - q1) / (q2 - q1) if q2 != q1 else 0.0
            return h1 + ratio * (h2 - h1), True
    return points[-1][1], False


def select_pump(
    pumps: pd.DataFrame, tdh: float, flow: float, phase: str,
    max_hp: float = MAX_SUBMERSIBLE_MOTOR_HP,
) -> tuple[dict[str, Any], bool, list[str]]:
    """
    اختيار المضخة عند نقطة التشغيل من منحنى QH — لا من الرفع الأقصى Shut-off،
    ودون هامش إضافي لأن TDH يحتوي هامش الأمان واحد، مع حد أقصى للمحرك.
    """
    warnings: list[str] = []
    pool = pumps.copy()
    token = str(phase).split()[0] if str(phase).split() else str(phase)
    preferred = pool[pool["phase"].astype(str).str.contains(token, case=False, na=False)]
    if not preferred.empty:
        pool = preferred
    else:
        warnings.append("لا توجد مضخة بالطور المطلوب في المخزون؛ تم البحث في كل الأطوار.")
    capped = pool[pd.to_numeric(pool["hp"], errors="coerce") <= max_hp]
    if capped.empty:
        warnings.append(f"لا توجد مضخة بمحرك ≤ {max_hp:g} حصان؛ تم البحث في كل القدرات.")
    else:
        pool = capped

    scored: list[tuple[dict[str, Any], float, bool]] = []
    for _, row in pool.iterrows():
        head, in_curve = pump_head_at_flow(row.to_dict(), flow)
        rated_flow = float(row.get("flow", 0))
        if not in_curve:
            warnings.append(
                f"التدفق {flow:g} م³/ساعة خارج نطاق منحنى مضخة {row['model']}؛ "
                "النتيجة تقديرية ويجب مراجعة المصنّع."
            )
        if head >= tdh and rated_flow >= flow:
            scored.append((row.to_dict(), head, in_curve))

    if not scored:
        ranked = []
        for _, row in pool.iterrows():
            head, in_curve = pump_head_at_flow(row.to_dict(), flow)
            ranked.append((head, row.to_dict(), in_curve))
        ranked.sort(key=lambda item: item[0], reverse=True)
        fallback = ranked[0][1] if ranked else pool.iloc[0].to_dict()
        warnings.append(
            "لا توجد مضخة تغطي الطلب عند نقطة التشغيل؛ المعروض هو الأقرب من منحنى QH. "
            "راجع اختيار مرحلة إضافية أو مضخة أخرى قبل الاعتماد."
        )
        return fallback, False, warnings

    scored.sort(key=lambda item: (float(item[0].get("hp", 0)), float(item[0].get("price", 0))))
    chosen = scored[0][0]
    return chosen, True, warnings


def money(value: float) -> str:
    return f"{value:,.0f}"


def _totals(items: list[tuple[str, float]]) -> tuple[float, float, float]:
    net = sum(v for _, v in items)
    vat = net * VAT_RATE
    return net, vat, net + vat


def _quote_items(items: list[tuple[str, float, str]]) -> list[dict[str, Any]]:
    """بنود صافية قبل الضريبة تُرسل إلى مِعْيار لتحويلها إلى عرض سعر.

    تُستبعد الأصفار حتى لا تظهر بنود شكلية، ويُحفظ الوصف فقط للمراجعة البشرية.
    """
    return [
        {
            "itemName": str(name)[:120],
            "description": str(spec)[:300],
            "quantity": 1,
            "unitPrice": round(float(amount), 2),
        }
        for name, amount, spec in items
        if float(amount) > 0
    ]


def _base_result(kind: str, title: str, client: str, phone: str) -> tuple[str, str]:
    now = datetime.now()
    return (
        kind.upper() + "-" + now.strftime("%Y%m%d-%H%M%S"),
        now.strftime("%Y-%m-%d"),
    )


# ---------------------------------------------------------------------------
# 1) غاطس الآبار
# ---------------------------------------------------------------------------
def calculate_submersible(
    *, pumps: pd.DataFrame, cables: pd.DataFrame, client: str, phone: str,
    depth: float, drawdown: float, elevation: float, horizontal: float,
    flow: float, phase: str, voltage: int, pressure_bar: float, diameter: int,
    material: str, fittings: int, safety_pct: float, cable_extra: int,
    starter: str, extras: list[str], mode: str = "",
    motor_eff: float = MOTOR_EFF, power_factor: float = POWER_FACTOR,
    ambient_c: float = BASE_AMBIENT_C, grouping: int = 1, conductor: str = "cu",
) -> SizingResult:
    warnings: list[str] = []

    # 1) معادلة الطاقة (Bernoulli) بين مستوى الماء ونقطة الخروج
    pipe_length = depth + drawdown + elevation + horizontal
    fr = friction_loss(flow, diameter, pipe_length, material, fittings)
    friction, velocity = fr.loss, fr.velocity
    pressure_head = pressure_bar * PRESSURE_HEAD_PER_BAR
    pumping_level = depth + drawdown
    static_head = pumping_level + elevation + pressure_head
    velocity_head = velocity ** 2 / (2 * G)
    base_tdh = static_head + friction + velocity_head
    safety = 1.0 + safety_pct / 100.0
    tdh_exact = base_tdh * safety
    tdh = int(math.ceil(tdh_exact))

    # 2) الاختيار من منحنى QH عند التدفق المطلوب (لا من Shut-off)
    pump, exact, pump_warnings = select_pump(
        pumps, tdh, flow, phase, max_hp=MAX_SUBMERSIBLE_MOTOR_HP,
    )
    warnings.extend(pump_warnings)
    max_hp = float(pump.get("max_hp", MAX_SUBMERSIBLE_MOTOR_HP))
    hp = min(float(pump["hp"]), max_hp)
    duty_head, in_curve = pump_head_at_flow(pump, flow)
    if not in_curve:
        warnings.append("نقطة التشغيل خارج نطاق منحنى المضخة؛ راجع المصنّع قبل الاعتماد.")

    # 3) قدرة المحرك من الهيدروليكا وكفاءة المضخة
    eff_pump = float(pump.get("eff", 0.75))
    motor_eff_use = float(pump.get("motor_eff", motor_eff))
    pf_use = float(pump.get("pf", power_factor))
    hydraulic_kw = WATER_DENSITY * G * (flow / 3600.0) * tdh_exact / 1000.0
    shaft_kw = hydraulic_kw / max(eff_pump, 0.1)
    required_hp = shaft_kw / 0.746
    if required_hp > hp * 1.02:
        warnings.append(
            f"القدرة المطلوبة هيدروليكياً ({required_hp:.1f} حصان) أكبر من محرك المضخة "
            f"({hp:g} حصان)؛ يلزم محرك أعلى أو مرحلة إضافية ضمن حد {max_hp:g} حصان."
        )

    # 4) تيار المحرك والكيبل بطريقة متجهية دقيقة
    power = motor_power_detail(hp, str(pump["phase"]), voltage, motor_eff_use, pf_use)
    flc, design_i = power["flc"], power["design_current"]
    cable_length = int(math.ceil(pumping_level + cable_extra))
    cable = select_cable(
        cables, hp, str(pump["phase"]), voltage, cable_length,
        motor_eff=motor_eff_use, power_factor=pf_use,
        ambient_c=ambient_c, grouping=grouping, conductor=conductor,
    )
    drop_pct = float(cable["drop_pct"])
    r_ohm = float(cable["resistance"])
    x_ohm = float(cable["reactance"])
    derated = float(cable["ampacity_derated"])
    phi = math.acos(min(max(pf_use, 0.1), 1.0))
    if cable.get("failed"):
        warnings.append("أقصى مقاس كيبل متاح لا يزال يتجاوز 3% هبوط جهد أو السعة؛ يلزم تخفيض الطول أو رفع الجهد.")

    cable_cost = cable_length * float(cable["price"])
    panel_base = (650 if hp <= 2 else 1100) if str(pump["phase"]).startswith("1") else (
        1400 if hp <= 4 else 2200 if hp <= 7.5 else 3800 if hp <= 15 else 5500
    )
    panel_cost = panel_base + int(STARTERS.get(starter, STARTERS["_direct"])[1])
    extras_cost = sum(EXTRAS[e] for e in extras)
    quote_items = _quote_items([
        (f"مضخة غاطسة — {pump['model']}", float(pump["price"]),
         f"{hp:g} حصان / {flow:g} م³/ساعة / {tdh} م رفع"),
        ("كيبل غاطس", cable_cost, f"{float(cable['size']):g} مم² × {cable_length} م"),
        ("لوحة تحكم", panel_cost, str(STARTERS.get(starter, STARTERS["_direct"])[0])),
        ("ملحقات إضافية", extras_cost, "، ".join(extras)),
    ])
    net, vat, gross = _totals([
        ("pump", float(pump["price"])), ("cable", cable_cost),
        ("panel", panel_cost), ("extras", extras_cost),
    ])

    starter_label = STARTERS.get(starter, STARTERS["_direct"])[0]
    lines = [
        ("موديل المضخة", str(pump["model"])),
        ("حجم المحرك", f"{hp:g} حصان — بحد أقصى {max_hp:g} حصان ({pump['phase']})"),
        ("الطلب الهيدروليكي", f"{flow:g} م³/ساعة عند {tdh} م رفع (TDH)"),
        ("رفع نقطة التشغيل", f"{duty_head:g} م عند {flow:g} م³/ساعة (Shut-off {float(pump['max_head']):g} م)"),
        ("القدرة المطلوبة", f"هيدروليكي {hydraulic_kw:.2f} ك.و → عمود {shaft_kw:.2f} ك.و ({required_hp:.1f} حصان)"),
        ("معادلة TDH", f"({pumping_level:.1f}+{elevation:g}+{pressure_head:.2f}+{friction:.2f}+{velocity_head:.3f})×{safety:.2f}={tdh_exact:.1f}≈{tdh} م"),
        ("فاقد الاحتكاك", f"{friction:.2f} م (رئيسي {fr.major:.2f} + تركيبات {fr.minor:.2f}) — ماسورة {diameter} مم / {pipe_length:.0f} م"),
        ("معادلة تيار المحرك", f"{hp:g}×0.746÷{motor_eff_use:.2f}÷(√3×{voltage}×{pf_use:.2f})={flc:.2f} A"),
        ("الكيبل الغاطس", f"{float(cable['size']):g} مم² × {cable_length} م — {money(cable_cost)} ريال"),
        ("سعة الكيبل بعد التخفيض", f"{float(cable['ampacity']):g}×{cable['k_temp']:.2f}×{cable['k_group']:.2f}={derated:.1f} A ≥ {design_i:.1f} A"),
        ("هبوط جهد الكيبل", f"{drop_pct:.2f}% (الحد {MAX_VOLTAGE_DROP:g}%)"),
        ("لوحة التحكم", f"{starter_label} — {money(panel_cost)} ريال"),
        ("ملحقات إضافية", money(extras_cost) + " ريال" if extras_cost else "لا يوجد"),
        ("الإجمالي قبل الضريبة", money(net) + " ريال"),
        ("ضريبة القيمة المضافة 15%", money(vat) + " ريال"),
    ]
    details = [
        ("مستوى الماء عند الضخ (PWL)", f"{pumping_level:.1f} م"),
        ("رأس السرعة v²/2g", f"{velocity_head:.3f} م عند سرعة {velocity:.2f} م/ث"),
        ("رقم رينولدز Re", f"{fr.reynolds:,.0f} — {'طبقي' if fr.reynolds < 2300 else 'مضطرب'}"),
        ("معامل دارسي f (Colebrook–White)", f"{fr.darcy_f:.6f}"),
        ("معامل فقد التركيبات", f"{fittings} × K={FITTING_K}"),
        ("هامش الأمان المضاف", f"{safety_pct:g}% من TDH الكلي بعد الاحتكاك"),
        ("كفاءة المضخة / المحرك", f"{eff_pump:.0%} / {motor_eff_use:.0%}"),
        ("معامل قدرة المحرك cosφ", f"{pf_use:.2f} (زاوية {math.degrees(phi):.1f}°)"),
        ("الحد الأقصى لمحرك المضخة", f"{max_hp:g} حصان"),
        ("مقاومة النحاس عند 20°م", f"R={r_ohm:.4f} Ω / نواة"),
        ("reactance الكابل", f"X={x_ohm:.4f} Ω / نواة"),
        ("معادلة هبوط الجهد", f"√3×{flc:.2f}×({r_ohm:.4f}×{pf_use:.2f}+{x_ohm:.4f}×{math.sin(phi):.3f})÷{voltage}×100={drop_pct:.2f}%"),
        ("درجة الحرارة / التجميع", f"{ambient_c:g}°م / {grouping} كابلات — k₁={cable['k_temp']:.2f}، k₂={cable['k_group']:.2f}"),
        ("سعر الكيبل للمتر", f"{float(cable['price']):g} ريال"),
    ]
    assumptions = [
        "TDH = (مستوى الماء عند الضخ + الارتفاع + الضغط المكافئ + فقد Darcy–Weisbach + فقد التركيبات + رأس السرعة) × هامش واحد (Grundfos PUMP HANDBOOK / Bernoulli).",
        f"معامل دارسي يُحل من Colebrook–White تكرارياً: 1/√f = −2log₁₀(ε/(3.7D)+2.51/(Re√f))؛ Re = ρvD/μ بماء 20°م.",
        "اختيار المضخة يتم من منحنى QH عند التدفق المطلوب (لا من Shut-off)، وهامش الأمان مُطبَّق مرة واحدة فقط داخل TDH.",
        f"تيار المحرك: I = (حصان×0.746)/(ηmotor×cosφ×√3×U)؛ سعة الموصل = 125%×I بعد معاملات الحرارة والتجميع (NEC 430 / IEC 60364-5-52).",
        f"هبوط الجهد المتجهي: ΔU% = عامل الطور×I×(R·cosφ+X·sinφ)/U×100، وR محسوب عند 20°م وفق جداول المصنّع؛ الحد {MAX_VOLTAGE_DROP:g}% (NEC 210.19(A)).",
        "المقاس هو الأصغر الذي يحقق الهبوط والسعة معاً؛ لا يُكبر إلا عند تجاوز أحد الشرطين.",
        "الأسعار والمنحنيات استرشادية ويجب التحقق من منحنى المصنّع ولوحة المحرك قبل الاعتماد النهائي.",
    ]
    quote_no, _ = _base_result("sub", "", client, phone)
    return SizingResult(
        kind="submersible", title="عرض سعر فني ومالي — غاطس بئر", quote_no=quote_no,
        client=client or "عميلنا العزيز", phone=phone or "—",
        lines=lines, details=details, assumptions=assumptions, warnings=warnings,
        net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[
            ("الرفع الكلي TDH", f"{tdh} م"), ("موديل المضخة", str(pump["model"])),
            ("حجم المحرك", f"{hp:g} حصان"), ("مقاس الكيبل", f"{float(cable['size']):g} مم²"),
            ("هبوط الجهد", f"{drop_pct:.2f}%"),
        ],
        tdh=tdh, friction=friction, static_head=static_head, pipe_length=pipe_length,
        velocity=velocity, pressure_head=pressure_head, current=design_i,
        cable_length=cable_length, cable_size=float(cable["size"]), voltage_drop=drop_pct,
        pump=pump, max_motor_hp=max_hp, exact_match=exact, cable_cost=cable_cost, panel_cost=panel_cost,
        extras_cost=extras_cost, cable_price_m=float(cable["price"]), mode=mode,
        quote_items=quote_items,
    )


# ---------------------------------------------------------------------------
# 4) حاسبة الماسورة (قطر / سرعة / فاقد)
# ---------------------------------------------------------------------------
STANDARD_DIAMETERS = [25, 32, 40, 50, 63, 75, 90, 110, 125, 160, 200]


def calculate_pipe(*, flow: float, length: float, material: str, fittings: int,
                   max_velocity: float = 2.0, client: str = "", phone: str = "") -> SizingResult:
    chosen = None
    for d in STANDARD_DIAMETERS:
        fr = friction_loss(flow, d, length, material, fittings)
        if fr.velocity <= max_velocity:
            chosen = (d, fr.loss, fr.velocity)
            break
    if chosen is None:
        d = STANDARD_DIAMETERS[-1]
        fr = friction_loss(flow, d, length, material, fittings)
        chosen = (d, fr.loss, fr.velocity)
    d, loss, v = chosen
    net, vat, gross = _totals([("فحص هندسي", 0)])
    quote_no, _ = _base_result("pipe", "", client, phone)
    lines = [
        ("التدفق المطلوب", f"{flow:g} م³/ساعة"),
        ("القطر المقترح", f"{d} مم (طبقاً لسرعة ≤ {max_velocity:g} م/ث)"),
        ("سرعة الماء", f"{v:.2f} م/ث"),
        ("طول الماسورة", f"{length:g} م + {fittings} تركيبات"),
        ("فاقد الاحتكاك", f"{loss:.2f} م ({loss * 0.0981:.2f} بار)"),
        ("مادة الماسورة", material),
    ]
    return SizingResult(
        kind="pipe", title="تقرير فني — اختيار قطر الماسورة", quote_no=quote_no,
        client=client or "—", phone=phone or "—", lines=lines, details=[],
        assumptions=[
            "Darcy–Weisbach مع حل Colebrook–White التكراري، مع فقد التركيبات K=0.3 للوحدة.",
            "السرعة الاقتصادية للماء في مواسير الضخ: 0.6–2.0 م/ث (تُخفض في خط الشفط).",
        ],
        warnings=[] if v <= max_velocity else ["لا قطر قياسي يحقق السرعة المطلوبة؛ راجع التدفق أو عدد الخطوط."],
        net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[("القطر", f"{d} مم"), ("السرعة", f"{v:.2f} م/ث"), ("الفاقد", f"{loss:.1f} م")],
        velocity=v, friction=loss, pipe_length=length,
        priced=False,
    )


# ---------------------------------------------------------------------------
# 5) حاسبة الكيبل والحماية الكهربائية
# ---------------------------------------------------------------------------
def calculate_electrical(*, hp: float, phase: str, voltage: int, length: int,
                         conductor: str = "cu", ambient_c: int = 40, grouped: int = 1,
                         client: str = "", phone: str = "") -> SizingResult:
    flc, design_i = motor_current(hp, phase, voltage)
    rho = COPPER_RHO if conductor == "cu" else COPPER_RHO * 1.64
    drop_factor = 2.0 if str(phase).startswith("1") else math.sqrt(3)
    temp_factor = 1.0 if ambient_c <= 30 else (0.94 if ambient_c <= 40 else (0.88 if ambient_c <= 50 else 0.81))
    group_factor = 1.0 if grouped <= 1 else (0.85 if grouped <= 3 else (0.75 if grouped <= 6 else 0.65))
    derate = temp_factor * group_factor
    sizes = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120]
    base_ampacity = {1.5: 18, 2.5: 24, 4: 32, 6: 42, 10: 58, 16: 78, 25: 105,
                     35: 125, 50: 155, 70: 195, 95: 225, 120: 260}
    chosen = None
    for s in sizes:
        r = rho * length / s
        drop = drop_factor * design_i * r * 100 / voltage
        amp = base_ampacity[s] * derate
        if drop <= MAX_VOLTAGE_DROP and design_i <= amp:
            chosen = (s, drop, amp)
            break
    if chosen is None:
        s = sizes[-1]
        r = rho * length / s
        chosen = (s, drop_factor * design_i * r * 100 / voltage, base_ampacity[s] * derate)
    size, drop, amp = chosen
    mcb = next((v for v in [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125] if v >= design_i * 1.25), 125)
    earth = size if size <= 16 else max(16, size / 2)
    warning = []
    if drop > MAX_VOLTAGE_DROP:
        warning.append("لا مقاس قياسي يحقق 3% هبوط جهد؛ قصّر المسافة أو ارفع الجهد أو استخدم محولاً.")
    quote_no, _ = _base_result("elec", "", client, phone)
    lines = [
        ("قدرة المحرك", f"{hp:g} حصان — {phase} / {voltage} فولت"),
        ("تيار الحمل الكامل (FLC)", f"{flc:.1f} A"),
        ("تيار التصميم (125%)", f"{design_i:.1f} A"),
        ("مقاس الكيبل المقترح", f"{size:g} مم² ({'نحاس' if conductor == 'cu' else 'ألمنيوم'})"),
        ("السعة بعد عوامل التخفيض", f"{amp:.0f} A (حرارة {ambient_c}°م / تجميع {grouped})"),
        ("هبوط الجهد", f"{drop:.2f}% (الحد 3%)"),
        ("قاطع MCB/MCCB", f"{mcb} A — منحنى C أو D للمحركات"),
        ("كونتاكتور (AC-3)", f"≥ {math.ceil(design_i / 5) * 5} A"),
        ("ريليه الحمل الزائد", f"ضبط على {flc:.1f} A"),
        ("كيبل التأريض (PE)", f"{earth:g} مم²"),
    ]
    net, vat, gross = _totals([("فحص هندسي", 0)])
    return SizingResult(
        kind="electrical", title="تقرير فني — الكيبل والحماية", quote_no=quote_no,
        client=client or "—", phone=phone or "—", lines=lines, details=[],
        assumptions=[
            "تيار التصميم = 125% من تيار الحمل الكامل (استخدام متواصل).",
            "كفاءة المحرك 85% ومعامل قدرة 0.85 (Grundfos Submersible Motor Guide).",
            "هبوط الجهد ≤3% طبقاً لـ NEC Informational Notes 210.19(A) / Grundfos cable sizing.",
            "قاطع المحرك يُختار 125% من تيار التصميم مع منحنى C/D لتحمل تيار الإقلاع.",
            "مقطع التأريض وفق IEC 60364: نفس مقطع الطور حتى 16 مم² ثم نصفه.",
        ],
        warnings=warning, net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[("الكيبل", f"{size:g} مم²"), ("القاطع", f"{mcb} A"), ("هبوط الجهد", f"{drop:.2f}%")],
        current=design_i, voltage_drop=drop, cable_size=size,
        priced=False,
    )


# ---------------------------------------------------------------------------
# 6) حاسبة المولد
# ---------------------------------------------------------------------------
START_FACTOR = {"DOL": 5.5, "star_delta": 2.5, "soft": 2.0, "vfd": 1.2}


def calculate_generator(*, motors: list[dict[str, Any]], other_kw: float = 0,
                        client: str = "", phone: str = "") -> SizingResult:
    running_kw = other_kw
    worst_start_kw = 0.0
    for m in motors:
        hp = float(m.get("hp", 0))
        start = m.get("start", "DOL")
        flc, _ = motor_current(hp, m.get("phase", "3 Phase"), int(m.get("voltage", 380)))
        kw = hp * 0.746 / MOTOR_EFF
        running_kw += kw
        start_kw = kw * START_FACTOR.get(start, 5.5)
        worst_start_kw = max(worst_start_kw, start_kw)
    needed_kw = (running_kw - max((float(m.get("hp", 0)) * 0.746 / MOTOR_EFF for m in motors), default=0)
                 + worst_start_kw) * 1.15
    kva = needed_kw / 0.8
    standard = next((v for v in [10, 15, 20, 25, 30, 40, 50, 65, 80, 100, 125, 150, 200, 250] if v >= kva), 250)
    quote_no, _ = _base_result("gen", "", client, phone)
    lines = [
        ("عدد المحركات", f"{len(motors)} محرك"),
        ("القدرة التشغيلية", f"{running_kw:.1f} كيلوواط"),
        ("أعلى قدرة إقلاع", f"{worst_start_kw:.1f} كيلوواط"),
        ("القدرة المطلوبة (شامل 15%)", f"{needed_kw:.1f} كيلوواط"),
        ("القدرة الظاهرية", f"{kva:.1f} كيلو فولت أمبير (cosφ=0.8)"),
        ("مولد موصى به", f"{standard} كيلو فولت أمبير"),
    ]
    net, vat, gross = _totals([("فحص هندسي", 0)])
    return SizingResult(
        kind="generator", title="تقرير فني — تحديد حجم المولد", quote_no=quote_no,
        client=client or "—", phone=phone or "—", lines=lines, details=[],
        assumptions=[
            "قدرة الإقلاع: DOL 5.5×، ستار-دلتا 2.5×، سوفت ستارتر 2×، VFD 1.2× من قدرة المحرك.",
            "يُضاف 15% هامش، وتُحسب القدرة الظاهرية بمعامل قدرة 0.8.",
            "لأحمال متعددة يُحتسب أكبر محرك إقلاعاً مع باقي الأحمال التشغيلية.",
        ],
        warnings=[], net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[("المولد", f"{standard} kVA"), ("التشغيل", f"{running_kw:.0f} kW"), ("الإقلاع", f"{worst_start_kw:.0f} kW")],
        priced=False,
    )


# ---------------------------------------------------------------------------
# 7) حاسبة الطاقة الشمسية للضخ
# ---------------------------------------------------------------------------
def calculate_solar(*, hp: float, hours: float, sun_hours: float = 5.5,
                    autonomy_days: float = 0, battery: bool = False,
                    client: str = "", phone: str = "") -> SizingResult:
    input_kw = hp * 0.746 / MOTOR_EFF
    daily_kwh = input_kw * hours
    system_eff = 0.78
    pv_kwp = daily_kwh / (max(sun_hours, 1) * system_eff)
    panels = math.ceil(pv_kwp / 0.55)
    inverter = math.ceil(input_kw * 1.25)
    battery_kwh = daily_kwh * autonomy_days / (0.8 * 0.9) if battery else 0
    quote_no, _ = _base_result("solar", "", client, phone)
    lines = [
        ("قدرة المحرك الكهربائية", f"{input_kw:.2f} كيلوواط"),
        ("ساعات التشغيل اليومية", f"{hours:g} ساعة"),
        ("الطاقة اليومية المطلوبة", f"{daily_kwh:.1f} كيلو واط/ساعة"),
        ("ساعات الشمس الذروة", f"{sun_hours:g} ساعة/يوم"),
        ("القدرة الشمسية المطلوبة", f"{pv_kwp:.2f} كيلو واط ذروة"),
        ("عدد الألواح (550 واط)", f"{panels} لوح"),
        ("المحول (إنفرتر)", f"{inverter} كيلوواط — محول مضخات شمسي مع MPPT"),
        ("البطارية", f"{battery_kwh:.1f} كيلو واط/ساعة" if battery else "لا يوجد (شبكة/تشغيل نهاري)"),
    ]
    net, vat, gross = _totals([("فحص هندسي", 0)])
    return SizingResult(
        kind="solar", title="تقرير فني — منظومة ضخ شمسية", quote_no=quote_no,
        client=client or "—", phone=phone or "—", lines=lines, details=[],
        assumptions=[
            "كفاءة المنظومة 78% (فقد الألواح + المحول + الكيبل).",
            "متوسط ساعات الذروة في السعودية 5–6.5 حسب المنطقة (استخدم قيمة موقعك).",
            "المحول يُختار 125% من قدرة المحرك، ويفضّل محول مضخات شمسي مع MPPT.",
            "البطارية تحسب بعمق تفريغ 80% وكفاءة 90% إن وُجدت.",
        ],
        warnings=[], net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[("ألواح", f"{panels} × 550W"), ("المحول", f"{inverter} kW"), ("الطاقة/يوم", f"{daily_kwh:.0f} kWh")],
        priced=False,
    )


# ---------------------------------------------------------------------------
# 8) طرق التشغيل / الإقلاع
# ---------------------------------------------------------------------------
START_METHODS: dict[str, dict[str, Any]] = {
    "direct": {
        "label": "مباشر (DOL)", "current": "6–8 × FLC", "torque": "150–200%",
        "cost": 0, "max_kw": 5.5, "use": "محركات صغيرة، خطوط تغذية قوية",
        "note": "أقل تكلفة، لكن تيار الإقلاع مرتفع ويُسبب صدمة ميكانيكية وضغط مائي (Water hammer).",
    },
    "star_delta": {
        "label": "نجمة-مثلث (Star-Delta)", "current": "2–2.5 × FLC", "torque": "33–50%",
        "cost": 1800, "max_kw": 15, "use": "محركات 4–15 كيلوواط، إقلاع بدون حمل",
        "note": "يحتاج 6 أطراف للمحرك؛ عزم الإقلاع منخفض فلا يصلح لحمولات عالية العزم.",
    },
    "autotransformer": {
        "label": "محول ذاتي (Autotransformer)", "current": "1.5–2.5 × FLC", "torque": "30–60%",
        "cost": 2600, "max_kw": 40, "use": "محركات متوسطة/كبيرة مع خط تغذية محدود",
        "note": "يوفّر عزم أعلى من نجمة-مثلث بخطوات 50/65/80%، ويُفصل بعد الإقلاع.",
    },
    "soft": {
        "label": "سوفت ستارتر (Soft Starter)", "current": "2–4 × FLC (قابل للضبط)", "torque": "قابل للضبط",
        "cost": 4500, "max_kw": 75, "use": "مضخات وخطوط مواسير طويلة — يمنع صدمة الضغط",
        "note": "تحكم إلكتروني في تيار وجهد الإقلاع؛ مناسب جداً للغاطسات والبوسترات.",
    },
    "vfd": {
        "label": "محول تردد (VFD)", "current": "1.2–1.5 × FLC", "torque": "100% عند التردد المُصنّف",
        "cost": 7500, "max_kw": 200, "use": "تحكم بالسرعة والتدفق، توفير طاقة، أنظمة ضغط",
        "note": "الأفضل للمضخات: يحافظ على الضغط، يوفّر كهرباء، ويمنع الاندفاع المائي — الأعلى تكلفة.",
    },
}


def calculate_starting(*, hp: float, phase: str, voltage: int, supply_kva: float = 0,
                       application: str = "مضخة", client: str = "", phone: str = "") -> SizingResult:
    flc, _ = motor_current(hp, phase, voltage)
    kw = hp * 0.746 / MOTOR_EFF
    if application == "مضخة":
        recommended = "vfd" if kw >= 7.5 else "soft"
    elif kw <= 5.5:
        recommended = "direct"
    elif kw <= 15:
        recommended = "star_delta"
    else:
        recommended = "soft"
    if supply_kva and kw / supply_kva > 0.15 and recommended == "direct":
        recommended = "star_delta"
    rec = START_METHODS[recommended]
    quote_no, _ = _base_result("start", "", client, phone)
    lines = [
        ("المحرك", f"{hp:g} حصان = {kw:.1f} كيلوواط — {phase} / {voltage} فولت"),
        ("تيار الحمل الكامل", f"{flc:.1f} A"),
        ("الطريقة الموصى بها", rec["label"]),
        ("تيار الإقلاع", rec["current"]),
        ("عزم الإقلاع", rec["torque"]),
        ("التطبيق المناسب", rec["use"]),
        ("تكلفة الإضافة التقديرية", f"{money(rec['cost'])} ريال" if rec["cost"] else "لا توجد (داخل اللوحة الأساسية)"),
    ]
    for key, m in START_METHODS.items():
        if key != recommended:
            lines.append((f"بديل: {m['label']}", f"تيار {m['current']} — {m['note']}"))
    net, vat, gross = _totals([("طريقة الإقلاع", rec["cost"])])
    return SizingResult(
        kind="starting", title="تقرير فني — اختيار طريقة التشغيل", quote_no=quote_no,
        client=client or "—", phone=phone or "—", lines=lines, details=[],
        assumptions=[
            "الإقلاع المباشر DOL يصل إلى 6–8 أضعاف تيار الحمل الكامل، ويُفضّل ألا تتجاوز قدرة المحرك 10–15% من قدرة المحول.",
            "للمضخات يُفضّل السوفت ستارتر أو المحول الترددي لتقليل الاندفاع المائي وإطالة عمر الماسورة والصمامات.",
            "الاختيار النهائي يتوقف على منحنى العزم/Hp للحمولة ومواصفات المصنّع.",
        ],
        warnings=[], net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[("الطريقة", rec["label"]), ("التيار", rec["current"]), ("التكلفة", f"{money(rec['cost'])} ر.س")],
        priced=False,
    )


def panel_single_line(kind: str, method: str, hp: float, voltage: int, phase: str) -> str:
    """مخطط أحادي الخط (Single Line Diagram) للوحة التحكم بصيغة SVG عربية."""
    method_label = START_METHODS.get(method, START_METHODS["direct"])["label"]
    flc, design_i = motor_current(hp, phase, voltage)
    boxes = [
        ("تغذية داخلة", f"{phase} · {voltage} فولت"),
        ("قاطع رئيسي MCCB", f"{math.ceil(design_i / 5) * 5 + 10} A"),
        ("قاطع/فيوز فرعي", f"{math.ceil(design_i / 5) * 5} A"),
        (method_label, f"تيار إقلاع مُتحكّم به"),
        ("ريليه الحمل الزائد", f"ضبط {flc:.1f} A"),
        ("المحرك (M)", f"{hp:g} حصان"),
    ]
    if kind == "booster":
        boxes.insert(3, ("حساس ضغط / تحكم تسلسلي", "Pressure switch + PLC"))
    if kind == "fire":
        boxes.insert(3, ("مراقبة الحريق + إنذار", "Fire alarm interface"))
    y0, gap, h = 30, 78, 56
    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 {y0 + gap * len(boxes) + 40}" '
           f'style="direction:rtl;max-width:680px;width:100%;background:#fffdf7;border:1px solid #c89937">']
    svg.append('<text x="340" y="20" text-anchor="middle" font-family="Tahoma,Arial" font-size="15" font-weight="bold" fill="#111820">'
               f'مخطط أحادي الخط — لوحة {kind} — {method_label}</text>')
    for i, (label, sub) in enumerate(boxes):
        y = y0 + i * gap
        svg.append(f'<rect x="160" y="{y}" width="360" height="{h}" fill="#f6f3ea" stroke="#111820" stroke-width="1.2"/>')
        svg.append(f'<rect x="160" y="{y}" width="6" height="{h}" fill="#c89937"/>')
        svg.append(f'<text x="500" y="{y+23}" text-anchor="end" font-family="Tahoma,Arial" font-size="13" font-weight="bold" fill="#111820">{label}</text>')
        svg.append(f'<text x="500" y="{y+43}" text-anchor="end" font-family="Tahoma,Arial" font-size="11" fill="#6b7280">{sub}</text>')
        if i < len(boxes) - 1:
            svg.append(f'<line x1="340" y1="{y+h}" x2="340" y2="{y+gap}" stroke="#c89937" stroke-width="2"/>')
            svg.append(f'<polygon points="340,{y+gap} 335,{y+gap-7} 345,{y+gap-7}" fill="#c89937"/>')
    svg.append('<text x="340" y="' + str(y0 + gap * len(boxes) + 22) +
               '" text-anchor="middle" font-family="Tahoma,Arial" font-size="11" fill="#6b7280">'
               'PE: كيبل تأريض موازٍ لكل المسار · دائرة التحكم: START/STOP + حساس مستوى/ضغط + إنذار</text>')
    svg.append('</svg>')
    return "".join(svg)


def panel_single_line_text(kind: str, method: str, hp: float, voltage: int, phase: str) -> str:
    method_label = START_METHODS.get(method, START_METHODS["direct"])["label"]
    flc, design_i = motor_current(hp, phase, voltage)
    steps = [
        f"1) تغذية داخلة {phase} / {voltage} فولت",
        f"2) قاطع رئيسي MCCB {math.ceil(design_i / 5) * 5 + 10} أمبير",
        f"3) قاطع فرعي {math.ceil(design_i / 5) * 5} أمبير",
        f"4) {method_label}",
        f"5) ريليه حمل زائد مضبوط على {flc:.1f} أمبير",
        f"6) المحرك {hp:g} حصان",
    ]
    if kind == "booster":
        steps.insert(3, "3ب) حساس ضغط + تحكم تسلسلي بين المضخات")
    if kind == "fire":
        steps.insert(3, "3ب) إنذار حريق + مراقبة حالة المضخة")
    steps.append("7) كيبل تأريض PE موازٍ + دائرة تحكم START/STOP وحساس مستوى/ضغط")
    return " → ".join(steps)


# ---------------------------------------------------------------------------
# 8ب) طريقة تصميم اللوحات الكهربائية
# ---------------------------------------------------------------------------
PANEL_STANDARDS: dict[str, dict[str, str]] = {
    "IEC": {"label": "IEC 61439 / IEC 60204 — دولي", "refs": "IEC 61439-1/2 · IEC 60204-1 · IEC 60529 (IP) · IEC 60947"},
    "NEC": {"label": "NEC / UL 508A — أمريكي", "refs": "NEC Article 430 (Motors) · Article 409 · UL 508A · NFPA 70"},
    "SASO": {"label": "SASO / Saudi Electricity — سعودي", "refs": "SASO IEC 61439 · SEC Distribution Code · NEC 430 مرجعاً"},
    "EGYPT": {"label": "المصري / IEC — مصر", "refs": "Egyptian Electricity Code · IEC 61439 · IEC 60204"},
}


def panel_standard_options() -> list[tuple[str, str]]:
    return [(key, value["label"]) for key, value in PANEL_STANDARDS.items()]


def _standard_breaker(current: float) -> int:
    return next((v for v in [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250] if v >= current), 250)


def calculate_panel(*, motors: list[dict[str, Any]], supply_voltage: int = 380,
                    phase: str = "3 Phase", start_method: str = "direct",
                    control: str = "حساس ضغط", installation: str = "داخلي",
                    ip_rating: str = "IP54", standard: str = "IEC",
                    client: str = "", phone: str = "") -> SizingResult:
    """تصميم لوحة تحكم: قواطع، كونتاكتورات، ريليهات، بار، أبعاد، ومخطط أحادي الخط."""
    warnings: list[str] = []
    if not motors:
        motors = [{"hp": 5.5, "phase": phase, "voltage": supply_voltage, "start": start_method}]
    items: list[dict[str, Any]] = []
    total_kw = 0.0
    max_flc = 0.0
    for idx, motor in enumerate(motors, start=1):
        hp = float(motor.get("hp", 0))
        m_phase = str(motor.get("phase", phase))
        m_voltage = int(motor.get("voltage", supply_voltage))
        method = str(motor.get("start", start_method))
        flc, design_i = motor_current(hp, m_phase, m_voltage)
        kw = hp * 0.746 / MOTOR_EFF
        total_kw += kw
        max_flc = max(max_flc, flc)
        items.append({
            "tag": f"M{idx}", "hp": hp, "kw": kw, "flc": flc,
            "design_i": design_i, "breaker": _standard_breaker(design_i * 1.25),
            "contactor": next((v for v in [9, 12, 16, 25, 32, 40, 50, 65, 80, 95] if v >= design_i), 95),
            "overload": flc, "method": START_METHODS.get(method, START_METHODS["direct"])["label"],
        })
    others = sum(i["flc"] for i in items) - max_flc
    incoming = 1.25 * max_flc + others          # NEC 430: أكبر محرك 125% + الباقي 100%
    main_breaker = _standard_breaker(incoming * 1.25)
    busbar = next((v for v in [100, 125, 160, 200, 250, 400, 630] if v >= incoming), 630)
    earth = busbar / 2 if busbar > 100 else busbar
    contactor_total = sum(i["contactor"] for i in items)
    starter_cost = START_METHODS.get(start_method, START_METHODS["direct"])["cost"] * len(items)
    panel_cost = 2500 + 350 * len(items) + contactor_total * 8 + starter_cost + main_breaker * 6
    quote_items = _quote_items([
        ("لوحة تحكم كهربائية", panel_cost,
         f"{len(items)} محرك / {main_breaker} A قاطع رئيسي / {busbar} A بار"),
    ])
    net, vat, gross = _totals([("لوحة التحكم", panel_cost)])
    n = len(items)
    width = 400 + 180 * n
    height = 600 + 90 * math.ceil(n / 2)
    depth = 200 if n <= 2 else 250
    heat_w = total_kw * 30
    std = PANEL_STANDARDS.get(standard, PANEL_STANDARDS["IEC"])
    quote_no, _ = _base_result("panel", "", client, phone)
    lines = [
        ("المعيار المعتمد", std["label"]),
        ("التغذية", f"{phase} / {supply_voltage} فولت — {installation} — {ip_rating}"),
        ("عدد المحركات", f"{n} محرك — القدرة الإجمالية {total_kw:.1f} كيلوواط"),
        ("تيار الدخول المحسوب", f"{incoming:.1f} A (أكبر محرك 125% + الباقي 100%)"),
        ("القاطع الرئيسي MCCB", f"{main_breaker} A — 3P، قدرة قطع مناسبة للمصدر"),
        ("البار الرئيسي", f"{busbar} A نحاس — كيبل تأريض PE {earth:g} مم²"),
        ("طريقة الإقلاع", START_METHODS.get(start_method, START_METHODS["direct"])["label"]),
        ("كونتاكتورات AC-3", f"{contactor_total} A إجمالي ({' + '.join(str(i['contactor']) for i in items)} A)"),
        ("ريليهات الحمل الزائد", " + ".join(f"{i['tag']}: {i['overload']:.1f} A" for i in items)),
        ("دائرة التحكم", f"START/STOP + {control} + إنذار + مراقبة الطور"),
        ("الأبعاد المقترحة (عرض×ارتفاع×عمق)", f"{width} × {height} × {depth} مم"),
        ("الفقد الحراري التقديري", f"{heat_w:.0f} واط" + (" — يلزم تهوية/مروحة" if heat_w > 250 else "")),
        ("السعر التقديري للوحة", money(panel_cost) + " ريال"),
        ("الإجمالي قبل الضريبة", money(net) + " ريال"),
        ("ضريبة القيمة المضافة 15%", money(vat) + " ريال"),
    ]
    details = [
        (f"محرك {i['tag']}", f"{i['hp']:g} حصان | FLC {i['flc']:.1f} A | قاطع {i['breaker']} A | كونتاكتور {i['contactor']} A | أوفرلود {i['overload']:.1f} A")
        for i in items
    ]
    details.append(("المراجع", std["refs"]))
    if main_breaker < incoming:
        warnings.append("القاطع الرئيسي أصغر من تيار الدخول؛ راجع الحساب.")
    if heat_w > 500:
        warnings.append("الفقد الحراري مرتفع؛ خصّص تهوية قسرية أو لوحة مكيفة.")
    return SizingResult(
        kind="panel", title="تقرير فني — تصميم لوحة التحكم الكهربائية", quote_no=quote_no,
        client=client or "—", phone=phone or "—", lines=lines, details=details,
        assumptions=[
            "تيار التصميم للدخول = 125% من تيار أكبر محرك + 100% من بقية المحركات (NEC 430 / IEC 61439).",
            "قواطع الأفرع والكونتاكتورات تُختار من مقاسات قياسية أعلى من تيار التصميم، مع منحنى C/D للمحركات.",
            "ريليه الحمل الزائد يُضبط على تيار الحمل الكامل (FLC) مع مجال ضبط ±20%.",
            "التأريض PE بمقطع لا يقل عن نصف مقطع البار، ويُوصل لقضiban تأريض مستقل.",
            "دائرة التحكم تشغّل من محول 380/220 فولت مع فيوزات، وتشمل مراقبة الطور والإنذار.",
            "الأبعاد والأسعار تقديرية ويجب مراجعتها مع المصنّع ورسومات التصنيع (GA/SLD).",
        ],
        warnings=warnings, net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[("التيار الداخل", f"{incoming:.0f} A"), ("القاطع الرئيسي", f"{main_breaker} A"),
              ("البار", f"{busbar} A"), ("اللوحة", f"{width}×{height} مم")],
        panel_text=panel_single_line_text("general", start_method,
                                          max(float(m.get("hp", 0)) for m in motors),
                                          supply_voltage, phase),
        standard_key=standard, current=incoming, quote_items=quote_items,
    )


# ---------------------------------------------------------------------------
# 8ج) محطات التحلية (RO / EDR / MED)
# ---------------------------------------------------------------------------
DESAL_STANDARDS: dict[str, dict[str, str]] = {
    "WHO": {"label": "WHO Guidelines — منظمة الصحة العالمية", "tds": 500, "refs": "WHO Guidelines for Drinking-water Quality · التذوق/الصحة"},
    "SASO": {"label": "SASO / GSO — الخليج والسعودية", "tds": 500, "refs": "SASO/GSO Drinking-water requirements · مواصفات المياه المعبأة"},
    "NSF58": {"label": "NSF/ANSI 58 — وحدات التناضح العكسي", "tds": 500, "refs": "NSF/ANSI 58 · NSF/ANSI 42/53 حسب المعالجة"},
    "EU": {"label": "EU Drinking Water Directive — أوروبا", "tds": 500, "refs": "EU 2020/2184 · معايير المياه الصالحة للشرب"},
}


def desal_standard_options() -> list[tuple[str, str]]:
    return [(key, value["label"]) for key, value in DESAL_STANDARDS.items()]


def calculate_desalination(*, product_m3day: float, feed_tds: float, recovery: float,
                           source: str = "مياه بحر", method: str = "RO",
                           energy_recovery: bool = False, product_tds_target: float = 300,
                           hours: float = 24, standard: str = "WHO",
                           client: str = "", phone: str = "") -> SizingResult:
    """تصميم أولي لمحطة تحلية بالتناضح العكسي مع المعالجة المسبقة والتكلفة التقديرية."""
    warnings: list[str] = []
    recovery = min(max(recovery, 20.0), 85.0) / 100.0
    product_m3h = product_m3day / max(hours, 1)
    feed_m3h = product_m3h / recovery
    brine_m3h = feed_m3h - product_m3h
    brine_tds = feed_tds / (1.0 - recovery) if recovery < 1 else feed_tds

    # الضغط الأسمولي التقريبي عند 25°م: π(bar) ≈ 0.00078 × TDS(mg/L)
    osmotic_bar = 0.00078 * feed_tds
    ndp_bar = 18.0 if source == "مياه بحر" else 12.0
    feed_bar = osmotic_bar + ndp_bar + 3.0
    if source == "مياه بحر":
        feed_bar = min(max(feed_bar, 55), 80)
    else:
        feed_bar = min(max(feed_bar, 12), 30)

    pump_hyd_kw = feed_m3h * feed_bar / (36 * 0.75)
    erd_saving = 0.45 if (energy_recovery and source == "مياه بحر") else 0.0
    hp_kw = pump_hyd_kw * (1 - erd_saving)
    low_kw = feed_m3h * 3.0 / (36 * 0.70)
    total_kw = hp_kw + low_kw + 3.5    # معالجة مسبقة وجرعات
    specific_kwh = total_kw * hours / max(product_m3day, 1)

    element_capacity = 0.25 if source == "مياه بحر" else 0.50
    elements = math.ceil(product_m3h / element_capacity)
    vessels = math.ceil(elements / 6)
    trains = max(1, math.ceil(vessels / 12))

    membrane_unit = 2200 if source == "مياه بحر" else 1200
    membrane_cost = elements * membrane_unit
    vessel_cost = vessels * 3800
    hp_cost = hp_kw * 9000
    low_cost = low_kw * 5000
    aux_cost = 45000 + 25000 + 15000
    erd_cost = 60000 if energy_recovery else 0
    capital = membrane_cost + vessel_cost + hp_cost + low_cost + aux_cost + erd_cost
    quote_items = _quote_items([
        ("أغشية التناضح", membrane_cost, f"{elements} عنصر 8 بوصة"),
        ("أوعية الضغط", vessel_cost, f"{vessels} وعاء"),
        ("مضخة الضغط العالي", hp_cost, f"{hp_kw:g} كيلوواط"),
        ("مضخة التغذية", low_cost, f"{low_kw:g} كيلوواط"),
        ("المعالجة المسبقة ولوحة التحكم", aux_cost, "رمل + خرطوش + جرعات + UV"),
        ("مسترد الطاقة", erd_cost, "PX/ERD" if energy_recovery else "غير مُركَّب"),
    ])
    net, vat, gross = _totals([("محطة التحلية", capital)])
    std = DESAL_STANDARDS.get(standard, DESAL_STANDARDS["WHO"])
    salt_rejection = 99.4 if source == "مياه بحر" else 98.0
    estimated_product_tds = feed_tds * (1 - salt_rejection / 100)
    if estimated_product_tds > float(product_tds_target):
        warnings.append("الملوحة المتوقعة أعلى من الهدف؛ يلزم مرحلة تناضح ثانية (Pass 2) أو أغشية أعلى رفضاً.")
    if recovery > (0.45 if source == "مياه بحر" else 0.75):
        warnings.append("معدل الاسترداد مرتفع؛ راجع خطر التكلس والتركيز واستخدم مضاد تكلس مناسباً.")

    quote_no, _ = _base_result("desal", "", client, phone)
    lines = [
        ("المعيار المعتمد", std["label"]),
        ("الطريقة / المصدر", f"{method} — {source} — {hours:g} ساعة/يوم"),
        ("الإنتاج المطلوب", f"{product_m3day:g} م³/يوم = {product_m3h:.1f} م³/ساعة"),
        ("تدفق التغذية", f"{feed_m3h:.1f} م³/ساعة عند استرداد {recovery:.0%}"),
        ("تدفق المحلول الملحي", f"{brine_m3h:.1f} م³/ساعة بملوحة {brine_tds:,.0f} ملجم/لتر"),
        ("الضغط الأسمولي التقديري", f"{osmotic_bar:.1f} بار"),
        ("ضغط تغذية الأغشية", f"{feed_bar:.0f} بار" + (" مع مسترد طاقة (PX)" if erd_saving else "")),
        ("مضخة الضغط العالي", f"{hp_kw:.1f} كيلوواط" + (f" — توفير {erd_saving:.0%} ERD" if erd_saving else "")),
        ("مضخة التغذية والمعالجة", f"{low_kw:.1f} كيلوواط"),
        ("الاستهلاك النوعي", f"{specific_kwh:.1f} كيلو واط/ساعة لكل م³"),
        ("الأغشية 8 بوصة", f"{elements} عنصر — {vessels} وعاء ضغط — {trains} خطوط"),
        ("المعالجة المسبقة", "مرشح رمل + مرشح خرطوش 5 ميكرون + مضاد تكلس + معقم UV"),
        ("الملوحة المتوقعة", f"≈{estimated_product_tds:.0f} ملجم/لتر (الهدف {product_tds_target:g})"),
        ("التكلفة الرأسمالية التقديرية", money(net) + " ريال"),
        ("ضريبة القيمة المضافة 15%", money(vat) + " ريال"),
    ]
    details = [("المراجع", std["refs"]), ("رفض الأملاح المفترض", f"{salt_rejection:.1f}%")]
    return SizingResult(
        kind="desalination", title="تقرير فني — محطة تحلية مياه", quote_no=quote_no,
        client=client or "—", phone=phone or "—", lines=lines, details=details,
        assumptions=[
            "الضغط الأسمولي ≈ 0.00078 × TDS (ملجم/لتر) عند 25°م؛ يُضاف NDP 18 بار للبحر و12 بار للمياه الجوفية.",
            "الاسترداد يؤثر مباشرة على ملوحة المحلول الملحي وخطر التكلس؛ القيم القصوى تحذيرية وليست تصميمية.",
            "إنتاج العنصر الواحد 8 بوصة ≈0.25 م³/ساعة بحر أو 0.50 م³/ساعة جوفية (تقدير أولي).",
            "مسترد الطاقة (PX/ERD) يخفض قدرة مضخة الضغط العالي بنحو 45% في محطات التحلية البحرية.",
            "التكلفة تشمل الأغشية والأوعية والمضخات والمعالجة المسبقة ولوحة التحكم، دون المبنى والخزانات.",
        ],
        warnings=warnings, net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[("الإنتاج", f"{product_m3day:g} م³/يوم"), ("الضغط", f"{feed_bar:.0f} بار"),
              ("الاستهلاك", f"{specific_kwh:.1f} kWh/m³"), ("الأغشية", f"{elements} عنصر")],
        standard_key=standard, quote_items=quote_items,
    )


# ---------------------------------------------------------------------------
# 9) حاسبة الخزان
# ---------------------------------------------------------------------------
def calculate_tank(*, demand_m3: float, source_m3h: float = 0, days: float = 1,
                   fire_reserve_m3: float = 0, client: str = "", phone: str = "") -> SizingResult:
    domestic = demand_m3 * days
    total = domestic + fire_reserve_m3
    diameter = max(2.0, (4 * total / (math.pi * 3.0)) ** (1 / 3) * 2)
    height = total / (math.pi * (diameter / 2) ** 2)
    quote_no, _ = _base_result("tank", "", client, phone)
    lines = [
        ("الاستهلاك اليومي", f"{demand_m3:g} م³/يوم"),
        ("أيام التخزين", f"{days:g} يوم"),
        ("حجم الاستخدام", f"{domestic:.1f} م³"),
        ("احتياطي الحريق", f"{fire_reserve_m3:g} م³"),
        ("الحجم الكلي المطلوب", f"{total:.1f} م³"),
        ("أبعاد مقترحة (أسطواني)", f"قطر {diameter:.1f} م × ارتفاع {height:.1f} م"),
        ("مصدر التغذية", f"{source_m3h:g} م³/ساعة" if source_m3h else "غير محدد"),
    ]
    net, vat, gross = _totals([("فحص هندسي", 0)])
    return SizingResult(
        kind="tank", title="تقرير فني — تحديد حجم الخزان", quote_no=quote_no,
        client=client or "—", phone=phone or "—", lines=lines, details=[],
        assumptions=[
            "الحجم = الاستهلاك اليومي × أيام التخزين + احتياطي الحريق.",
            "الأبعاد مقتربة لخزان أسطواني بنسبة ارتفاع/قطر ≈ 1.5؛ راجع القيود الإنشائية.",
            "احتياطي الحريق يُحدد وفق NFPA 22 / متطلبات الدفاع المدني المحلية.",
        ],
        warnings=[], net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[("الحجم", f"{total:.0f} م³"), ("القطر", f"{diameter:.1f} م"), ("الارتفاع", f"{height:.1f} م")],
        priced=False,
    )


# ---------------------------------------------------------------------------
# 2) بوستر المباني (ضغط المباني)
# ---------------------------------------------------------------------------
DEFAULT_BOOSTERS: list[dict[str, Any]] = [
    {"model": "CR 5-2", "flow": 5, "head": 25, "kw": 0.75, "price": 2500, "eff": 0.62},
    {"model": "CR 10-3", "flow": 10, "head": 35, "kw": 1.5, "price": 3800, "eff": 0.66},
    {"model": "CR 15-4", "flow": 15, "head": 45, "kw": 3.0, "price": 5500, "eff": 0.70},
    {"model": "CR 20-5", "flow": 20, "head": 55, "kw": 4.0, "price": 7800, "eff": 0.72},
    {"model": "CR 30-6", "flow": 30, "head": 70, "kw": 7.5, "price": 13500, "eff": 0.75},
    {"model": "CR 45-8", "flow": 45, "head": 90, "kw": 15.0, "price": 24000, "eff": 0.78},
    {"model": "CR 60-10", "flow": 60, "head": 110, "kw": 22.0, "price": 38000, "eff": 0.80},
]
BUILDING_FACTORS = {
    "سكني": (0.60, 0.50),      # م³/ساعة لكل وحدة، عامل تنوع
    "تجاري": (1.00, 0.60),
    "فندقي": (1.50, 0.60),
    "مستشفى": (2.00, 0.70),
}


def calculate_booster(*, building: str, units: int, height: float,
                      inlet_bar: float, outlet_bar: float, pipe_length: float,
                      diameter: int, material: str, fittings: int,
                      n_duty: int, n_standby: int, client: str = "", phone: str = "") -> SizingResult:
    warnings: list[str] = []
    per_unit, diversity = BUILDING_FACTORS.get(building, BUILDING_FACTORS["سكني"])
    total_flow = units * per_unit * diversity
    flow_per_pump = total_flow / max(n_duty, 1)
    static = height + (outlet_bar - inlet_bar) * PRESSURE_HEAD_PER_BAR
    fr = friction_loss(flow_per_pump, diameter, pipe_length, material, fittings)
    friction, velocity = fr.loss, fr.velocity
    tdh = (static + friction) * 1.10
    boosters = pd.DataFrame(DEFAULT_BOOSTERS)
    valid = boosters[(boosters["flow"] >= flow_per_pump) & (boosters["head"] >= tdh)]
    if valid.empty:
        pump = boosters.sort_values(["head", "flow"], ascending=False).iloc[0].to_dict()
        warnings.append("لا مضخة بوستر في الكتالوج تغطي الطلب؛ المعروض هو الأقرب — راجع منحنى المصنّع.")
        exact = False
    else:
        pump = valid.sort_values("kw").iloc[0].to_dict()
        exact = True
    n_total = n_duty + n_standby
    pump_cost = float(pump["price"]) * n_total
    panel_cost = 3500 + 1200 * n_total
    tank_cost = 2800 if n_total <= 3 else 4500
    quote_items = _quote_items([
        (f"مضخة بوستر — {pump['model']}", pump_cost, f"{float(pump['kw']):g} كيلوواط × {n_total}"),
        ("لوحة تحكم + VFD", panel_cost, "تحويل ترددي + تحكم تسلسلي"),
        ("خزان ضغط", tank_cost, f"{n_total} مضخة"),
    ])
    net, vat, gross = _totals([("pumps", pump_cost), ("panel", panel_cost), ("tank", tank_cost)])
    quote_no, _ = _base_result("booster", "", client, phone)
    lines = [
        ("نوع المبنى / الوحدات", f"{building} — {units} وحدة"),
        ("التدفق التصميمي الكلي", f"{total_flow:.1f} م³/ساعة (تنوع {diversity:.0%})"),
        ("عدد المضخات", f"{n_duty} تشغيل + {n_standby} احتياطي = {n_total} مضخة"),
        ("التدفق لكل مضخة", f"{flow_per_pump:.1f} م³/ساعة"),
        ("الرفع المطلوب (TDH)", f"{tdh:.0f} م — ارتفاع {height:g} م + فرق ضغط {(outlet_bar - inlet_bar):g} بار"),
        ("فاقد الاحتكاك", f"{friction:.1f} م — ماسورة {diameter} مم، {pipe_length:g} م"),
        ("المضخة المقترحة", f"{pump['model']} — {float(pump['kw']):g} كيلوواط × {n_total}"),
        ("لوحة التحكم + VFD", f"{money(panel_cost)} ريال (تحويل ترددي + تحكم تسلسلي)"),
        ("خزان الضغط", f"{money(tank_cost)} ريال"),
        ("الإجمالي قبل الضريبة", money(net) + " ريال"),
        ("ضريبة القيمة المضافة 15%", money(vat) + " ريال"),
    ]
    details = [("سرعة الماء", f"{velocity:.2f} م/ث"), ("ضغط الدخول", f"{inlet_bar:g} بار"),
               ("ضغط المخرج المطلوب", f"{outlet_bar:g} بار"), ("هامش التصميم", "10%"),
               ("حساس الضغط", "يُفضّل تركيزه عند أبعد/أعلى نقطة لتقليل استهلاك الطاقة")]
    assumptions = [
        "التدفق التقديري = عدد الوحدات × الاستهلاك لكل وحدة × عامل التنوع (Grundfos/Wilo). للمباني الكبيرة يُفضّل طريقة وحدات التركيب (Hunter/ASPE Water Demand Calculator) بدلاً من الجمع المباشر.",
        "TDH = ضغط المخرج المطلوب + الارتفاع + فاقد التوزيع + فقد المجموعة − أدنى ضغط شفط متاح (B&G: A+B+C−D)، مع هامش 10%.",
        "المضخات متعددة متوازية مع احتياطي N+1 وتحكم VFD؛ لا حاجة لجوكي منفصل في أنظمة VFD متعددة المضخات.",
        "ضغط المخرج النموذجي 3 بار (≈25–30 psi) عند أعلى وأبعد نقطة؛ ضغط الدخول يُخصم من الطلب.",
        "يشترط الشفط المغمور (Flooded suction) والتحقق من NPSHa ≥ NPSHr + 0.5 م وأدنى تدفق لكل مضخة عند أقل حمل.",
        "خزان الضغط يُضبط مسبقاً بنحو 70% من ضغط السيت بوينت، ويُحسب من حجم القبول وزمن الإيقاف.",
    ]
    return SizingResult(
        kind="booster", title="عرض سعر فني — منظومة بوستر", quote_no=quote_no,
        client=client or "—", phone=phone or "—", lines=lines, details=details,
        assumptions=assumptions, warnings=warnings,
        net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[("التدفق", f"{total_flow:.0f} م³/ساعة"), ("الرفع", f"{tdh:.0f} م"),
              ("المضخات", f"{n_duty}+{n_standby}"), ("الإجمالي", f"{money(gross)} ر.س")],
        tdh=tdh, friction=friction, velocity=velocity, pump=pump, exact_match=exact,
        panel_cost=panel_cost, quote_items=quote_items,
    )


# ---------------------------------------------------------------------------
# 3) مضخات الحريق (NFPA 20 / NFPA 13)
# ---------------------------------------------------------------------------
# كل المعايير قيمها استرشادية للتسعير الأولي؛ الاعتماد النهائي يكون لحساب هيدروليكي
# معتمد من مهندس دفاع مدني ووفق نسخة الكود المعمول بها في بلد المشروع (AHJ).
FIRE_STANDARDS: dict[str, dict[str, Any]] = {
    "NFPA": {
        "label": "NFPA 13/20/22 — أمريكي / دولي",
        "short": "NFPA",
        "hazards": {
            "خطير خفيف": {"density": 4.1, "area": 139, "hose": 379, "duration": 30},
            "عادي 1": {"density": 6.1, "area": 139, "hose": 946, "duration": 60},
            "عادي 2": {"density": 8.1, "area": 139, "hose": 946, "duration": 60},
            "إضافي 1": {"density": 12.2, "area": 232, "hose": 1893, "duration": 90},
            "إضافي 2": {"density": 16.3, "area": 232, "hose": 1893, "duration": 90},
        },
        "curve": "100% تدفق عند الرفع المُصنّف · 150% تدفق عند ≥65% من الرفع · الشوط 101–140%",
        "jockey": "1% من تدفق المضخة الرئيسية (ممارسة شائعة) — الملحق: تعويض التسرب خلال 10 دقائق أو 1 جالون/دقيقة",
        "note": "أكثر المعايير استخداماً عالمياً، والأساس الذي تُبنى عليه معايير الخليج.",
        "refs": "NFPA 13 Tables 19.2.3.1.1/1.2 · NFPA 20 §4.8.1/§6.2.1 · NFPA 22",
    },
    "SASO": {
        "label": "SASO / الدفاع المدني السعودي (SBC 401)",
        "short": "السعودي",
        "hazards": {
            "خطير خفيف": {"density": 4.1, "area": 139, "hose": 379, "duration": 30},
            "عادي 1": {"density": 6.1, "area": 139, "hose": 946, "duration": 90},
            "عادي 2": {"density": 8.1, "area": 139, "hose": 946, "duration": 90},
            "إضافي 1": {"density": 12.2, "area": 232, "hose": 1893, "duration": 120},
            "إضافي 2": {"density": 16.3, "area": 232, "hose": 1893, "duration": 120},
        },
        "curve": "كما في NFPA 20، مع زمن استمرارية أطول وفق متطلبات الدفاع المدني السعودي",
        "jockey": "1% من تدفق المضخة الرئيسية، بضغط أعلى بـ 10 psi من ضغط الشوط",
        "note": "زمن الاستمرارية أطول من NFPA الأساسي — يجب مراجعة اعتماد المشروع والدفاع المدني.",
        "refs": "SASO Fire Code · Saudi Building Code SBC 401 · NFPA 13/20/22 مرجعاً",
    },
    "EGYPT": {
        "label": "الدفاع المدني المصري / EPC — مصري",
        "short": "المصري",
        "hazards": {
            "خطير خفيف": {"density": 4.1, "area": 139, "hose": 379, "duration": 30},
            "عادي": {"density": 6.1, "area": 139, "hose": 946, "duration": 60},
            "مرتفع": {"density": 8.1, "area": 139, "hose": 946, "duration": 90},
            "مستودع": {"density": 12.2, "area": 232, "hose": 1893, "duration": 120},
        },
        "curve": "100% عند الرفع المُصنّف · 150% عند ≥65% من الرفع (متوافق مع NFPA 20)",
        "jockey": "≈1% من تدفق المضخة الرئيسية، بضغط أعلى بـ 10 psi من ضغط الشوط",
        "note": "قيم استرشادية مبنية على NFPA مع زمن استمرارية محلي؛ تُراجع مع الدفاع المدني المصري والاستشاري.",
        "refs": "Egyptian Civil Defence / EPC fire code (NFPA-derived) · NFPA 13/20/22",
    },
    "GCC": {
        "label": "خليجي — UAE Fire & Life Safety / GCC",
        "short": "الخليجي",
        "hazards": {
            "خطير خفيف": {"density": 4.1, "area": 139, "hose": 379, "duration": 30},
            "عادي 1": {"density": 6.1, "area": 139, "hose": 946, "duration": 60},
            "عادي 2": {"density": 8.1, "area": 139, "hose": 946, "duration": 90},
            "إضافي 1": {"density": 12.2, "area": 232, "hose": 1893, "duration": 120},
            "إضافي 2": {"density": 16.3, "area": 232, "hose": 1893, "duration": 120},
        },
        "curve": "كما في NFPA 20 — 100% عند الرفع المُصنّف و150% عند ≥65% من الرفع",
        "jockey": "1% من تدفق المضخة الرئيسية، بخطوات ضغط 10 psi",
        "note": "كود الحريق الإماراتي واشتراطات الخليج مبنية على NFPA مع متطلبات محلية إضافية (اعتماد UL/FM).",
        "refs": "UAE Fire & Life Safety Code · NFPA 13/20/22 · UL 218 / FM 1311",
    },
    "EN12845": {
        "label": "EN 12845 — أوروبي",
        "short": "الأوروبي",
        "hazards": {
            "خطير خفيف": {"density": 4.5, "area": 200, "hose": 300, "duration": 30},
            "عادي": {"density": 8.0, "area": 250, "hose": 500, "duration": 60},
            "مرتفع": {"density": 12.0, "area": 300, "hose": 800, "duration": 90},
        },
        "curve": "100% عند الرفع المُصنّف · 150% عند ≥65% من الرفع (متوافق مع EN 12259)",
        "jockey": "≈1% من تدفق المضخة الرئيسية، بضغط أعلى بـ 1 بار من ضغط الإيقاف",
        "note": "قيم تقديرية للإرشاد — راجع الجدول المعتمد في EN 12845 والنسخة الوطنية (BS/DIN).",
        "refs": "EN 12845 · EN 12259 · EN 805/1074 للمواسير",
    },
    "IS": {
        "label": "IS 3844 / IS 15105 — هندي",
        "short": "الهندي",
        "hazards": {
            "خطير خفيف": {"density": 4.1, "area": 139, "hose": 379, "duration": 30},
            "عادي": {"density": 6.1, "area": 139, "hose": 946, "duration": 60},
            "مرتفع": {"density": 8.1, "area": 139, "hose": 946, "duration": 90},
            "مستودع": {"density": 12.2, "area": 232, "hose": 1893, "duration": 120},
        },
        "curve": "100% عند الرفع المُصنّف · 150% عند ≥65% من الرفع",
        "jockey": "3% من تدفق المضخة الرئيسية وضغط أعلى بـ 10 psi — قاعدة IS 15105 (ليست NFPA)",
        "note": "يختلف عن NFPA في قاعدة الجوكي (3%)؛ تُستخدم عند طلب اعتماد هندي صريح.",
        "refs": "IS 15105:2002 · IS 3844 · NFPA 20 مرجعاً",
    },
    "AU": {
        "label": "AS 2118 / AS 2411 — أسترالي",
        "short": "الأسترالي",
        "hazards": {
            "خطير خفيف": {"density": 3.5, "area": 140, "hose": 379, "duration": 30},
            "عادي": {"density": 6.5, "area": 140, "hose": 946, "duration": 60},
            "مرتفع": {"density": 10.0, "area": 200, "hose": 1893, "duration": 90},
        },
        "curve": "كما في AS 2411 مع اختبار أداء عند 100% و150% من التدفق المُصنّف",
        "jockey": "≈1% من تدفق المضخة الرئيسية لتعويض التسرب",
        "note": "قيم استرشادية مبسّطة — التصميم النهائي وفق AS 2118/2411 والنسخة المعتمدة محلياً.",
        "refs": "AS 2118 · AS 2411 · AS 1851 للصيانة",
    },
}


def fire_standard_options() -> list[tuple[str, str]]:
    """خيارات المعايير للواجهة: (المفتاح، الاسم المعروض)."""
    return [(key, std["label"]) for key, std in FIRE_STANDARDS.items()]


def fire_hazard_options(standard: str) -> list[str]:
    """أسماء تصنيفات الخطورة المتاحة داخل المعيار المختار."""
    std = FIRE_STANDARDS.get(standard, FIRE_STANDARDS["NFPA"])
    return list(std["hazards"].keys())

FIRE_PUMPS = [
    {"model": "250 GPM", "flow_m3h": 15.8, "kw": 11, "price": 65000},
    {"model": "500 GPM", "flow_m3h": 31.5, "kw": 30, "price": 95000},
    {"model": "750 GPM", "flow_m3h": 47.3, "kw": 45, "price": 125000},
    {"model": "1000 GPM", "flow_m3h": 63.1, "kw": 55, "price": 165000},
    {"model": "1250 GPM", "flow_m3h": 78.9, "kw": 75, "price": 205000},
    {"model": "1500 GPM", "flow_m3h": 94.6, "kw": 90, "price": 240000},
    {"model": "2000 GPM", "flow_m3h": 126.2, "kw": 110, "price": 310000},
    {"model": "2500 GPM", "flow_m3h": 157.7, "kw": 150, "price": 390000},
]


def calculate_fire(*, hazard: str, area_m2: float, floors: int, elevation: float,
                   friction_m: float, residual_bar: float, driver: str = "electric",
                   duration_min: int = 0, standard: str = "NFPA", suction_bar: float = 0,
                   client: str = "", phone: str = "") -> SizingResult:
    warnings: list[str] = []
    std = FIRE_STANDARDS.get(standard, FIRE_STANDARDS["NFPA"])
    hz = std["hazards"].get(hazard, next(iter(std["hazards"].values())))
    density = float(hz["density"])
    design_area = float(hz["area"])
    hose_lpm = float(hz["hose"])
    duration = duration_min or int(hz["duration"])
    area = min(area_m2, design_area)
    theoretical_lpm = density * area
    sprinkler_lpm = theoretical_lpm * 1.10   # تقريب للحساب الهيدروليكي (أعلى من النظري)
    total_lpm = sprinkler_lpm + hose_lpm
    total_m3h = total_lpm * 0.06

    # NFPA 20 §4.8.1: الطلب ≤ 150% من التدفق المُصنّف، والممارسة الجيدة 90–140%
    eligible = [p for p in FIRE_PUMPS if total_m3h <= 1.5 * p["flow_m3h"]]
    pump = min(eligible, key=lambda p: p["flow_m3h"]) if eligible else FIRE_PUMPS[-1]
    ratio = total_m3h / pump["flow_m3h"]
    if ratio < 0.9:
        warnings.append(f"المضخة المختارة كبيرة نسبياً (الطلب {ratio:.0%} من التدفق المُصنّف) — المفضل 90–140%.")
    if not eligible:
        warnings.append("الطلب يتجاوز 150% من أكبر مضخة في الكتالوج؛ يلزم تصميم مضخات متوازية من مهندس دفاع مدني.")

    rated_head = elevation + friction_m + residual_bar * PRESSURE_HEAD_PER_BAR - suction_bar * PRESSURE_HEAD_PER_BAR
    rated_head = max(rated_head, 2.7 * PRESSURE_HEAD_PER_BAR)   # NFPA 20: ≥40 psi net
    churn_min, churn_max = 1.01 * rated_head, 1.40 * rated_head
    jockey_lpm = max(3.8, 0.01 * pump["flow_m3h"] * 1000 / 60)
    jockey_m3h = jockey_lpm * 0.06
    jockey_stop = churn_max
    jockey_start = jockey_stop - 0.7 * PRESSURE_HEAD_PER_BAR
    main_start = jockey_start - 0.7 * PRESSURE_HEAD_PER_BAR

    effective_m3 = total_m3h * duration / 60
    tank_m3 = effective_m3 * 1.18   # حجم ميت + مساحة حرة تقريبية
    driver_cost = 45000 if driver == "diesel" else 28000
    jockey_cost = 18000
    controller_cost = 35000 if driver == "diesel" else 25000
    quote_items = _quote_items([
        (f"مضخة حريق — {pump['model']}", float(pump["price"]),
         f"{float(pump['kw']):g} كيلوواط / {pump['flow_m3h']:g} م³/ساعة"),
        ("محرك/طاقة التشغيل", driver_cost, "ديزل" if driver == "diesel" else "كهربائي"),
        ("مضخة جوكي", jockey_cost, f"{jockey_m3h:.1f} م³/ساعة"),
        ("لوحة تحكم الحريق", controller_cost, "NFPA 20"),
    ])
    net = float(pump["price"]) + driver_cost + jockey_cost + controller_cost
    vat = net * VAT_RATE
    gross = net + vat
    quote_no, _ = _base_result("fire", "", client, phone)
    lines = [
        ("المعيار المعتمد", std["label"]),
        ("تصنيف الخطورة", f"{hazard} — مساحة التصميم {design_area:g} م²"),
        ("كثافة الرش", f"{density:g} مم/دقيقة"),
        ("طلب الرشاشات", f"{sprinkler_lpm:.0f} لتر/دقيقة (نظري {theoretical_lpm:.0f})"),
        ("طلب خراطيم الحريق", f"{hose_lpm:.0f} لتر/دقيقة"),
        ("إجمالي الطلب", f"{total_lpm:.0f} لتر/دقيقة = {total_m3h:.1f} م³/ساعة"),
        ("مضخة الحريق", f"{pump['model']} — {float(pump['kw']):g} كيلوواط ({'ديزل' if driver == 'diesel' else 'كهربائي'})"),
        ("نسبة الطلب/التدفق المُصنّف", f"{ratio:.0%} (المفضل 90–140% والحد الأقصى 150%)"),
        ("الرفع الصافي المطلوب", f"{rated_head:.0f} م = ارتفاع {elevation:g} + احتكاك {friction_m:g} + متبقٍ {residual_bar:g} بار − شفط {suction_bar:g} بار"),
        ("منحنى الأداء", std["curve"]),
        ("ضغط الشوط (Churn)", f"{churn_min:.0f}–{churn_max:.0f} م"),
        ("مضخة الجوكي", f"{jockey_m3h:.1f} م³/ساعة — إيقاف {jockey_stop:.0f} م / تشغيل {jockey_start:.0f} م / تشغيل الرئيسية {main_start:.0f} م"),
        ("خزان الحريق", f"{tank_m3:.0f} م³ (صافي {effective_m3:.0f} م³ × {duration} دقيقة + حجم ميت وحر)"),
        ("الإجمالي قبل الضريبة", money(net) + " ريال"),
        ("ضريبة القيمة المضافة 15%", money(vat) + " ريال"),
    ]
    details = [("عدد الطوابق", f"{floors}"), ("نوع المحرك", driver),
               ("ضغط متبقٍ عند أبعد رشاش", f"{residual_bar:g} بار"),
               ("أساس الجوكي", std["jockey"]),
               ("المراجع", std["refs"]),
               ("تنبيه المعيار", std["note"])]
    assumptions = [
        f"تحديد الطلب وفق {standard}: كثافة الرش × مساحة التصميم + طلب الخراطيم، مع زيادة 10% تقريباً للحساب الهيدروليكي.",
        "مضخة الحريق: 100% تدفق عند الرفع المُصنّف، و150% عند لا يقل عن 65% من الرفع (NFPA 20 §6.2.1).",
        "ضغط الشوط 101–140% من الرفع المُصنّف؛ يجب ألا يتجاوز ضغط الشوط + الشفط الساكن قدرة مكونات النظام (175 بار عادةً).",
        "مضخة الجوكي تعوّض التسرب وتمنع تشغيل المضخة الرئيسية دون داعٍ؛ تُضبط بخطوات 10 psi (0.7 بار).",
        "الخزان يُحسب على الحجم الفعّال ثم يُضاف له الحجم الميت والمساحة الحرة (~18%).",
        "الأسعار تقديرية وتشمل المضخة والمحرك ولوحة التحكم ومضخة الجوكي — دون الخزان والمواسير.",
    ]
    return SizingResult(
        kind="fire", title="عرض سعر فني — منظومة مكافحة حريق", quote_no=quote_no,
        client=client or "—", phone=phone or "—", lines=lines, details=details,
        assumptions=assumptions, warnings=warnings,
        net_total=net, vat_amount=vat, gross_total=gross,
        kpis=[("التدفق", f"{total_m3h:.0f} م³/ساعة"), ("الرفع", f"{rated_head:.0f} م"),
              ("الخزان", f"{tank_m3:.0f} م³"), ("الإجمالي", f"{money(gross)} ر.س")],
        tdh=rated_head, pump=pump, panel_cost=controller_cost,
        standard_key=standard, quote_items=quote_items,
        panel_text=panel_single_line_text("fire", "direct", float(pump["kw"]) * 1.34,
                                         380, "3 Phase"),
    )


# ---------------------------------------------------------------------------
# عرض التقرير الفني (نص / HTML / PDF)
# ---------------------------------------------------------------------------
REPORT_CSS = """
<style>
.miyar-report{--ink:#111820;--paper:#fffdf7;--brass:#c89937;--muted:#6b7280;--line:rgba(17,24,32,.14);
 direction:rtl;text-align:right;font-family:Tahoma,Arial,sans-serif;color:var(--ink);background:var(--paper);
 border:1px solid var(--line);border-top:5px solid var(--brass);padding:24px;max-width:880px;margin:0 auto;
 line-height:1.8;font-size:13px;box-shadow:0 10px 30px rgba(17,24,32,.06)}
.rpt-head{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line);padding-bottom:14px;gap:12px}
.rpt-brand{display:flex;align-items:center;gap:10px}
.rpt-brand .mark{width:38px;height:38px;display:grid;place-items:center;background:var(--ink);color:var(--brass);
 font-size:20px;font-weight:800;border:1px solid var(--brass)}
.rpt-brand b{display:block;font-size:17px;line-height:1.1}
.rpt-brand small{display:block;color:var(--muted);font:600 9px/1.6 ui-monospace,monospace;letter-spacing:.12em}
.rpt-type{color:var(--muted);font:600 10px/1.6 ui-monospace,monospace;letter-spacing:.1em;text-align:left}
.rpt-title h2{margin:18px 0 2px;font-size:21px}
.rpt-title p{margin:0;color:var(--muted);font-size:12px}
.rpt-meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1px;background:var(--line);
 border:1px solid var(--line);margin:16px 0 12px}
.rpt-meta div{background:#fff;padding:9px 12px}
.rpt-meta span{display:block;color:var(--muted);font-size:10px;font-weight:700}
.rpt-meta b{font-size:13px;font-variant-numeric:tabular-nums}
.rpt-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:12px 0 18px}
.rpt-kpis div{background:var(--ink);color:#fff;padding:10px 12px;position:relative;overflow:hidden}
.rpt-kpis div::before{content:"";position:absolute;top:0;right:0;width:24px;height:2px;background:var(--brass)}
.rpt-kpis span{display:block;color:#b9c0c9;font-size:10px}
.rpt-kpis b{font-size:16px;font-variant-numeric:tabular-nums}
.sec-h{display:flex;align-items:center;gap:9px;margin:20px 0 8px;font-size:14px;font-weight:800}
.sec-h i{font-style:normal;background:var(--brass);color:#111;padding:2px 7px;font:700 10px/1.5 ui-monospace,monospace}
.rpt-table{width:100%;border-collapse:collapse;font-size:12.5px}
.rpt-table th{background:#f1ede2;color:#4b5563;font-size:10.5px;text-align:right;padding:7px 10px;border:1px solid var(--line)}
.rpt-table td{padding:7px 10px;border:1px solid var(--line);vertical-align:top}
.rpt-table td:first-child{color:#4b5563;width:38%;font-weight:600}
.rpt-table td:last-child{font-variant-numeric:tabular-nums}
.rpt-table tr:nth-child(even) td{background:#fcfbf6}
.rpt-notes{margin:0;padding-right:18px;color:#374151;font-size:12px}
.rpt-notes li{margin-bottom:4px}
.rpt-warn{border-right:4px solid #d97706;background:#fffbeb;padding:9px 12px;margin:6px 0;font-size:12px}
.rpt-panel{border:1px dashed var(--brass);background:#fff;padding:12px;margin:10px 0;font:11px/1.9 ui-monospace,monospace;color:#374151}
.rpt-total{display:flex;justify-content:space-between;align-items:center;background:var(--ink);color:#fff;
 padding:12px 16px;margin-top:18px;font-weight:800;font-size:15px}
.rpt-total b{color:#f2c66d;font-size:19px;font-variant-numeric:tabular-nums}
.rpt-foot{border-top:1px solid var(--line);margin-top:18px;padding-top:10px;display:flex;justify-content:space-between;
 color:var(--muted);font-size:10.5px;gap:10px}
.rpt-sign{display:inline-block;border-top:1px solid var(--ink);padding-top:4px;min-width:130px;text-align:center}
@media print{body{background:#fff}.miyar-report{border:0;box-shadow:none;padding:0;max-width:none}.rpt-kpis div{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style>
"""


def quote_lines(r: SizingResult) -> list[tuple[str, str]]:
    return list(r.lines)


def _report_date() -> str:
    return datetime.now().strftime("%Y-%m-%d")


def quote_text(r: SizingResult) -> str:
    sep = "═" * 58
    thin = "─" * 58
    parts = [
        sep,
        "مِعْيار  |  MI'YAR ENGINEERING DESK",
        r.title,
        sep,
        f"رقم التقرير: {r.quote_no}" + " " * 6 + f"التاريخ: {_report_date()}",
        f"العميل: {r.client}" + " " * 6 + f"الجوال: {r.phone}",
    ]
    if r.kpis:
        parts += [thin, "【 مؤشرات سريعة 】"]
        parts += [f"  • {k}: {v}" for k, v in r.kpis]
    parts += [thin, "【 ١. المواصفات الفنية والحسابات 】"]
    width = max((len(k) for k, _ in r.lines), default=20)
    parts += [f"  {k:<{width}} : {v}" for k, v in r.lines]
    if r.details:
        parts += [thin, "【 ٢. تفاصيل إضافية 】"]
        parts += [f"  • {k}: {v}" for k, v in r.details]
    if r.warnings:
        parts += [thin, "【 ٣. تنبيهات 】"]
        parts += [f"  ⚠ {w}" for w in r.warnings]
    if r.panel_text:
        parts += [thin, "【 مخطط اللوحة أحادي الخط 】", "  " + r.panel_text]
    parts += [thin, "【 الافتراضات والمراجع 】"]
    parts += [f"  {i}) {a}" for i, a in enumerate([*r.assumptions, *REFERENCE_SOURCES], 1)]
    if r.priced:
        parts += [thin, f"الإجمالي شامل الضريبة: {money(r.gross_total)} ريال"]
    parts += [thin, "الأسعار قابلة للتحديث بعد المعاينة. صالح لمدة 15 يوماً.",
              "مِعْيار — دفتر صناعي للمواصفات والأرقام", sep]
    return "\n".join(parts) + "\n"


def quote_html(r: SizingResult) -> str:
    import html as _html

    def esc(value: Any) -> str:
        return _html.escape(str(value))

    meta = [
        ("رقم التقرير", r.quote_no), ("التاريخ", _report_date()),
        ("العميل", r.client), ("الجوال", r.phone),
    ]
    meta_html = "".join(f"<div><span>{esc(k)}</span><b>{esc(v)}</b></div>" for k, v in meta)
    kpi_html = "".join(f"<div><span>{esc(k)}</span><b>{esc(v)}</b></div>" for k, v in r.kpis)
    rows = "".join(
        f"<tr><td>{esc(k)}</td><td>{esc(v)}</td></tr>" for k, v in r.lines
    )
    detail_html = ""
    if r.details:
        drows = "".join(f"<tr><td>{esc(k)}</td><td>{esc(v)}</td></tr>" for k, v in r.details)
        detail_html = (
            '<div class="sec-h"><i>02</i> تفاصيل إضافية</div>'
            f'<table class="rpt-table"><tr><th>البند</th><th>القيمة</th></tr>{drows}</table>'
        )
    warn_html = ""
    if r.warnings:
        warn_html = '<div class="sec-h"><i>!</i> تنبيهات هندسية</div>' + "".join(
            f'<div class="rpt-warn">⚠ {esc(w)}</div>' for w in r.warnings
        )
    panel_html = ""
    if r.panel_text:
        panel_html = (
            '<div class="sec-h"><i>SLD</i> مخطط اللوحة أحادي الخط</div>'
            f'<div class="rpt-panel">{esc(r.panel_text)}</div>'
        )
    notes = "".join(f"<li>{esc(a)}</li>" for a in [*r.assumptions, *REFERENCE_SOURCES])
    total_html = ""
    if r.priced:
        total_html = (
            '<div class="rpt-total"><span>الإجمالي شامل ضريبة القيمة المضافة 15%</span>'
            f"<b>{money(r.gross_total)} ريال</b></div>"
        )
    return (
        REPORT_CSS
        + '<div class="miyar-report">'
        '<header class="rpt-head"><div class="rpt-brand"><span class="mark">م</span>'
        "<div><b>مِعْيار</b><small>MI'YAR ENGINEERING DESK</small></div></div>"
        '<div class="rpt-type">TECHNICAL REPORT / مواصفات فنية</div></header>'
        f'<div class="rpt-title"><h2>{esc(r.title)}</h2>'
        f'<p>تقرير هندسي موحّد — {esc(r.kind.upper())}</p></div>'
        f'<div class="rpt-meta">{meta_html}</div>'
        f'<div class="rpt-kpis">{kpi_html}</div>'
        '<div class="sec-h"><i>01</i> المواصفات الفنية والحسابات</div>'
        f'<table class="rpt-table"><tr><th>البند</th><th>القيمة / النتيجة</th></tr>{rows}</table>'
        + detail_html + warn_html + panel_html
        + '<div class="sec-h"><i>Ref</i> الافتراضات والمراجع المعتمدة</div>'
        f'<ol class="rpt-notes">{notes}</ol>'
        + total_html
        + '<footer class="rpt-foot"><span>الأسعار قابلة للتحديث بعد المعاينة · صالح لمدة 15 يوماً</span>'
        '<span>إعداد: <span class="rpt-sign">مِعْيار</span></span></footer>'
        "</div>"
    )


def make_pdf(r: SizingResult, panel_text: str = "") -> bytes | None:
    """PDF عربي احترافي عبر reportlab + إعادة تشكيل النص والاتجاه."""
    try:
        from reportlab.lib import colors
        from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import ParagraphStyle
        from reportlab.lib.units import mm
        from reportlab.pdfbase import pdfmetrics
        from reportlab.pdfbase.ttfonts import TTFont
        from reportlab.platypus import (KeepTogether, PageBreak, Paragraph, SimpleDocTemplate,
                                        Spacer, Table, TableStyle)
        from arabic_reshaper import reshape
        from bidi.algorithm import get_display
    except ImportError:
        return None

    font_path = None
    for candidate in [
        __import__("pathlib").Path(__file__).parent / "assets" / "NotoSansArabic-Regular.ttf",
        __import__("pathlib").Path("C:/Windows/Fonts/arial.ttf"),
        __import__("pathlib").Path("C:/Windows/Fonts/tahoma.ttf"),
    ]:
        if candidate.exists():
            font_path = candidate
            break
    if font_path is None:
        return None
    pdfmetrics.registerFont(TTFont("MiyaarArabic", str(font_path)))

    def ar(text: Any) -> str:
        return get_display(reshape(str(text)))

    ink = colors.HexColor("#111820")
    brass = colors.HexColor("#c89937")
    muted = colors.HexColor("#6b7280")
    paper = colors.HexColor("#f6f3ea")
    styles = {
        "title": ParagraphStyle("t", fontName="MiyaarArabic", fontSize=17, leading=25, alignment=TA_RIGHT, textColor=ink, spaceAfter=2),
        "brand": ParagraphStyle("b", fontName="MiyaarArabic", fontSize=13, leading=18, alignment=TA_RIGHT, textColor=colors.white),
        "meta": ParagraphStyle("m", fontName="MiyaarArabic", fontSize=8.5, leading=13, alignment=TA_RIGHT, textColor=muted),
        "h": ParagraphStyle("h", fontName="MiyaarArabic", fontSize=11, leading=17, alignment=TA_RIGHT, textColor=ink, spaceBefore=8, spaceAfter=4),
        "cell": ParagraphStyle("c", fontName="MiyaarArabic", fontSize=8.5, leading=13, alignment=TA_RIGHT, textColor=ink),
        "cellkey": ParagraphStyle("ck", fontName="MiyaarArabic", fontSize=8.5, leading=13, alignment=TA_RIGHT, textColor=colors.HexColor("#4b5563")),
        "small": ParagraphStyle("s", fontName="MiyaarArabic", fontSize=8, leading=12.5, alignment=TA_RIGHT, textColor=muted),
        "kpi": ParagraphStyle("k", fontName="MiyaarArabic", fontSize=9, leading=14, alignment=TA_CENTER, textColor=colors.white),
        "kpil": ParagraphStyle("kl", fontName="MiyaarArabic", fontSize=7.5, leading=11, alignment=TA_CENTER, textColor=colors.HexColor("#c8cdd4")),
        "total": ParagraphStyle("tot", fontName="MiyaarArabic", fontSize=13, leading=19, alignment=TA_RIGHT, textColor=colors.white),
        "totalv": ParagraphStyle("totv", fontName="MiyaarArabic", fontSize=14, leading=19, alignment=TA_LEFT, textColor=brass),
    }

    def section(title: str) -> Paragraph:
        return Paragraph(ar("▍ " + title), styles["h"])

    def spec_table(rows: list[tuple[str, str]]) -> Table:
        data = [[Paragraph(ar(k), styles["cellkey"]), Paragraph(ar(v), styles["cell"])] for k, v in rows]
        table = Table(data, colWidths=[58 * mm, 105 * mm], repeatRows=0)
        style = [
            ("BOX", (0, 0), (-1, -1), 0.5, brass),
            ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#d8d3c6")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("LEFTPADDING", (0, 0), (-1, -1), 5),
            ("RIGHTPADDING", (0, 0), (-1, -1), 5),
            ("TOPPADDING", (0, 0), (-1, -1), 3.5),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
        ]
        for i in range(0, len(data), 2):
            style.append(("BACKGROUND", (0, i), (-1, i), colors.HexColor("#fcfbf6")))
        table.setStyle(TableStyle(style))
        return table

    buffer = __import__("io").BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, rightMargin=14 * mm, leftMargin=14 * mm,
                            topMargin=16 * mm, bottomMargin=16 * mm,
                            title=f"مِعْيار — {r.title}", author="مِعْيار")

    def decorate(canvas, doc_obj):
        canvas.saveState()
        canvas.setStrokeColor(brass)
        canvas.setLineWidth(1.2)
        canvas.line(14 * mm, A4[1] - 11 * mm, A4[0] - 14 * mm, A4[1] - 11 * mm)
        canvas.setFont("MiyaarArabic", 7.5)
        canvas.setFillColor(muted)
        canvas.drawRightString(A4[0] - 14 * mm, 9 * mm, ar(f"مِعْيار · {r.quote_no} · {_report_date()}"))
        canvas.drawString(14 * mm, 9 * mm, f"PAGE {doc_obj.page}")
        canvas.restoreState()

    header = Table([[Paragraph(ar("مِعْيار  |  MI'YAR ENGINEERING DESK"), styles["brand"]),
                     Paragraph(ar("TECHNICAL REPORT / مواصفات فنية"), styles["meta"])]],
                   colWidths=[105 * mm, 58 * mm])
    header.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), ink),
        ("LINEBEFORE", (0, 0), (0, -1), 3, brass),
        ("LEFTPADDING", (0, 0), (-1, -1), 9), ("RIGHTPADDING", (0, 0), (-1, -1), 9),
        ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]))
    story: list[Any] = [header, Spacer(1, 8), Paragraph(ar(r.title), styles["title"])]
    meta = Table([[Paragraph(ar(f"رقم التقرير: {r.quote_no}"), styles["meta"]),
                   Paragraph(ar(f"التاريخ: {_report_date()}"), styles["meta"])],
                  [Paragraph(ar(f"العميل: {r.client}"), styles["meta"]),
                   Paragraph(ar(f"الجوال: {r.phone}"), styles["meta"])]],
                 colWidths=[81.5 * mm, 81.5 * mm])
    meta.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), paper),
        ("BOX", (0, 0), (-1, -1), 0.4, colors.HexColor("#d8d3c6")),
        ("LEFTPADDING", (0, 0), (-1, -1), 6), ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    story += [meta, Spacer(1, 8)]

    if r.kpis:
        pairs = r.kpis[:4]
        row1 = [Paragraph(ar(v), styles["kpi"]) for _, v in pairs]
        row2 = [Paragraph(ar(k), styles["kpil"]) for k, _ in pairs]
        colw = 163 * mm / max(len(pairs), 1)
        kpi = Table([row1, row2], colWidths=[colw] * len(pairs))
        kpi.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), ink),
            ("BOX", (0, 0), (-1, -1), 0.4, brass),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, 0), 6), ("BOTTOMPADDING", (0, 1), (-1, 1), 6),
        ]))
        story += [kpi]

    story += [section("المواصفات الفنية والحسابات"), spec_table(r.lines)]
    if r.details:
        story += [section("تفاصيل إضافية"), spec_table(r.details)]
    if r.warnings:
        wdata = [[Paragraph(ar("⚠ " + w), styles["cell"])] for w in r.warnings]
        wt = Table(wdata, colWidths=[163 * mm])
        wt.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#fffbeb")),
            ("LINEBEFORE", (0, 0), (0, -1), 3, colors.HexColor("#d97706")),
            ("LEFTPADDING", (0, 0), (-1, -1), 8), ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ("TOPPADDING", (0, 0), (-1, -1), 5), ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
        ]))
        story += [section("تنبيهات هندسية"), wt]
    sld = panel_text or r.panel_text
    if sld:
        sdata = [[Paragraph(ar(sld), styles["small"])]]
        st = Table(sdata, colWidths=[163 * mm])
        st.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), colors.white),
            ("BOX", (0, 0), (-1, -1), 0.5, brass),
            ("LEFTPADDING", (0, 0), (-1, -1), 7), ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ]))
        story += [section("مخطط اللوحة أحادي الخط"), st]

    story += [section("الافتراضات والمراجع المعتمدة")]
    story += [Paragraph(ar(f"{i}) {a}"), styles["small"]) for i, a in enumerate(r.assumptions, 1)]
    if r.priced:
        total = Table([[Paragraph(ar("الإجمالي شامل ضريبة القيمة المضافة 15%"), styles["total"]),
                        Paragraph(ar(money(r.gross_total) + " ريال"), styles["totalv"])]],
                      colWidths=[110 * mm, 53 * mm])
        total.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, -1), ink),
            ("LINEBEFORE", (0, 0), (0, -1), 3, brass),
            ("LEFTPADDING", (0, 0), (-1, -1), 9), ("RIGHTPADDING", (0, 0), (-1, -1), 9),
            ("TOPPADDING", (0, 0), (-1, -1), 8), ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
        ]))
        story += [Spacer(1, 8), total]
    story += [Spacer(1, 8), Paragraph(ar("الأسعار قابلة للتحديث بعد المعاينة · صالح لمدة 15 يوماً · إعداد: مِعْيار"), styles["small"])]
    doc.build(story, onFirstPage=decorate, onLaterPages=decorate)
    return buffer.getvalue()

/**
 * هوية واجهة مِعْيار القابلة للتخصيص.
 * تُخزَّن كقيمة JSON واحدة في Setting(key = "ui.theme") لكل شركة،
 * وتُطبَّق عبر متغيرات CSS بحيث تعمل كل أصناف Tailwind الحالية بدون تعديل مكوّناتها.
 *
 * القيم القادمة من المتصفح أو من ملف مستورد تُمرَّر كلها عبر parseTheme قبل الخزن
 * أو الحقن في CSS — أي قيمة غير صالحة تُستبدل بالافتراضية (fail-closed).
 */

import { NAV_HREFS, PROTECTED_NAV_HREFS } from "./navigation";

export type ThemeDensity = "compact" | "comfortable" | "spacious";

export type UiTheme = {
  /** الألوان الأساسية الثلاثة: مميّز، حبر، ورق */
  accent: string;
  ink: string;
  paper: string;
  /** ألوان الحالات والروابط والأسطح والحدود */
  success: string;
  warning: string;
  danger: string;
  link: string;
  surface: string;
  line: string;
  /** الخطوط والكثافة */
  fontSize: number;
  lineHeight: number;
  radius: number;
  density: ThemeDensity;
  /** عناصر القائمة المخفية (تجميل فقط — الصلاحيات الحقيقية على الخادم) */
  navHidden: string[];
  /** الهوية النصية والشعار المحلي */
  appName: string;
  tagline: string;
  logoText: string;
  logoUrl: string;
};

export const DEFAULT_UI_THEME: UiTheme = {
  accent: "#c89937",
  ink: "#0f1b26",
  paper: "#f8f4ea",
  success: "#047857",
  warning: "#b45309",
  danger: "#be123c",
  link: "#1d4ed8",
  surface: "#fdfbf6",
  line: "#e7e2d6",
  fontSize: 16,
  lineHeight: 1.5,
  radius: 2,
  density: "comfortable",
  navHidden: [],
  appName: "مِعْيار",
  tagline: "المعيار السعودي للفوترة",
  logoText: "م",
  logoUrl: "",
};

export type ThemePreset = {
  id: string;
  label: string;
  colors: Pick<UiTheme, "accent" | "ink" | "paper" | "success" | "warning" | "danger" | "link" | "surface" | "line">;
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "ledger",
    label: "الدفتر الصناعي",
    colors: {
      accent: "#c89937", ink: "#0f1b26", paper: "#f8f4ea", surface: "#fdfbf6", line: "#e7e2d6",
      success: "#047857", warning: "#b45309", danger: "#be123c", link: "#1d4ed8",
    },
  },
  {
    id: "night",
    label: "ليلي",
    colors: {
      accent: "#38bdf8", ink: "#0b1220", paper: "#e8eef5", surface: "#f8fafc", line: "#dbe4ee",
      success: "#059669", warning: "#d97706", danger: "#e11d48", link: "#2563eb",
    },
  },
  {
    id: "emerald",
    label: "زمردي",
    colors: {
      accent: "#059669", ink: "#10231c", paper: "#eef6f1", surface: "#fbfffc", line: "#d6e8dd",
      success: "#047857", warning: "#b45309", danger: "#be123c", link: "#0f766e",
    },
  },
  {
    id: "crimson",
    label: "عنابي",
    colors: {
      accent: "#b91c1c", ink: "#241012", paper: "#f8eeee", surface: "#fffafa", line: "#ecd9d9",
      success: "#15803d", warning: "#c2410c", danger: "#be123c", link: "#9f1239",
    },
  },
  {
    id: "navy",
    label: "أزرق رسمي",
    colors: {
      accent: "#2563eb", ink: "#0b1b33", paper: "#f1f5fb", surface: "#fbfdff", line: "#dbe3ef",
      success: "#047857", warning: "#b45309", danger: "#be123c", link: "#1d4ed8",
    },
  },
  {
    id: "sand",
    label: "رملي هادئ",
    colors: {
      accent: "#a16207", ink: "#26221a", paper: "#faf6ec", surface: "#fffdf8", line: "#e8e0cf",
      success: "#3f6212", warning: "#a16207", danger: "#9f1239", link: "#1e40af",
    },
  },
];

export const THEME_KEY = "ui.theme";

/**
 * دمج هوية قادمة من السيرفر مع حالة النموذج الحالية.
 * إذا بدأ المستخدم التعديل قبل اكتمال التحميل، تبقى حقوله كما كتبها ولا تُستبدل
 * ببيانات السيرفر؛ الحقول التي لم يمسّها تأخذ القيمة المحفوظة.
 * الهوية المحمّلة تُنظَّف أولاً لدعم السجلات القديمة التي تفتقد الحقول الجديدة.
 */
export function mergeLoadedTheme(current: UiTheme, loaded: UiTheme | null, dirty: boolean): UiTheme {
  if (!loaded) return current;
  const normalized = parseTheme(JSON.stringify(loaded));
  if (!dirty) return normalized;
  const merged = { ...normalized };
  for (const key of Object.keys(normalized) as Array<keyof UiTheme>) {
    const currentValue = current[key];
    const defaultValue = DEFAULT_UI_THEME[key];
    if (JSON.stringify(currentValue) !== JSON.stringify(defaultValue)) {
      // النوع موحّد بعد التنظيف؛ المقارنة آمنة لأن القيم إما نص/رقم أو مصفوفة نصوص.
      (merged as Record<string, unknown>)[key] = currentValue;
    } else {
      (merged as Record<string, unknown>)[key] = normalized[key];
    }
  }
  return merged;
}

const HEX = /^#[0-9a-fA-F]{6}$/;

function safeText(value: unknown, fallback: string, max: number): string {
  if (typeof value !== "string") return fallback;
  const text = value.trim().slice(0, max);
  return text || fallback;
}

/** لا يُسمح إلا بمسار محلي داخل التطبيق — منع تحميل موارد خارجية أو بروتوكولات خطرة */
function safeLogo(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!text.startsWith("/") || text.startsWith("//")) return "";
  return text.slice(0, 300);
}

function hexColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const text = value.trim();
  return HEX.test(text) ? text : fallback;
}

function boundedNumber(value: unknown, min: number, max: number, fallback: number, integer = false): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const rounded = integer ? Math.round(value) : value;
  return Math.min(max, Math.max(min, rounded));
}

const DENSITIES: ThemeDensity[] = ["compact", "comfortable", "spacious"];

function safeDensity(value: unknown): ThemeDensity {
  return typeof value === "string" && DENSITIES.includes(value as ThemeDensity)
    ? (value as ThemeDensity)
    : DEFAULT_UI_THEME.density;
}

/** أسماء معروفة فقط — لا يمكن لحقل مخفي أن يحقن مساراً أو يخفي صفحة غير موجودة في القائمة. */
function safeNavHidden(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const allowed = new Set(NAV_HREFS);
  const protectedHrefs = new Set(PROTECTED_NAV_HREFS);
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !allowed.has(item) || protectedHrefs.has(item) || result.includes(item)) continue;
    result.push(item);
  }
  return result;
}

export function parseTheme(raw: string | null | undefined): UiTheme {
  if (!raw) return { ...DEFAULT_UI_THEME, navHidden: [] };
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    return {
      accent: hexColor(value.accent, DEFAULT_UI_THEME.accent),
      ink: hexColor(value.ink, DEFAULT_UI_THEME.ink),
      paper: hexColor(value.paper, DEFAULT_UI_THEME.paper),
      success: hexColor(value.success, DEFAULT_UI_THEME.success),
      warning: hexColor(value.warning, DEFAULT_UI_THEME.warning),
      danger: hexColor(value.danger, DEFAULT_UI_THEME.danger),
      link: hexColor(value.link, DEFAULT_UI_THEME.link),
      surface: hexColor(value.surface, DEFAULT_UI_THEME.surface),
      line: hexColor(value.line, DEFAULT_UI_THEME.line),
      fontSize: boundedNumber(value.fontSize, 13, 20, DEFAULT_UI_THEME.fontSize, true),
      lineHeight: boundedNumber(value.lineHeight, 1.2, 2, DEFAULT_UI_THEME.lineHeight),
      radius: boundedNumber(value.radius, 0, 16, DEFAULT_UI_THEME.radius, true),
      density: safeDensity(value.density),
      navHidden: safeNavHidden(value.navHidden),
      appName: safeText(value.appName, DEFAULT_UI_THEME.appName, 60),
      tagline: safeText(value.tagline, DEFAULT_UI_THEME.tagline, 120),
      logoText: safeText(value.logoText, DEFAULT_UI_THEME.logoText, 3),
      logoUrl: safeLogo(value.logoUrl),
    };
  } catch {
    return { ...DEFAULT_UI_THEME, navHidden: [] };
  }
}

type RGB = [number, number, number];

function hexToRgb(hex: string): RGB {
  const clean = hex.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mix(a: RGB, b: RGB, weight: number): RGB {
  return [
    Math.round(a[0] * (1 - weight) + b[0] * weight),
    Math.round(a[1] * (1 - weight) + b[1] * weight),
    Math.round(a[2] * (1 - weight) + b[2] * weight),
  ];
}

const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];
const channels = (color: RGB) => color.join(" ");

/** تسعة درجات من أي لون أساسي — تُستخدم للحالات والروابط والأسطح الجديدة. */
function ramp(base: RGB): Record<number, RGB> {
  return {
    50: mix(base, WHITE, 0.9),
    100: mix(base, WHITE, 0.75),
    200: mix(base, WHITE, 0.52),
    300: mix(base, WHITE, 0.28),
    400: base,
    500: mix(base, BLACK, 0.14),
    600: mix(base, BLACK, 0.32),
    700: mix(base, BLACK, 0.48),
    800: mix(base, BLACK, 0.62),
    900: mix(base, BLACK, 0.75),
  };
}

/** لوحة الحدود: الدرجة 200 هي اللون المختار، والباقي يتدرّج نحو الحبر. */
function lineRamp(base: RGB, ink: RGB): Record<number, RGB> {
  return {
    50: mix(base, WHITE, 0.85),
    100: mix(base, WHITE, 0.6),
    200: base,
    300: mix(base, ink, 0.12),
    400: mix(base, ink, 0.25),
    500: mix(base, ink, 0.4),
    600: mix(base, ink, 0.55),
    700: mix(base, ink, 0.7),
    800: mix(base, ink, 0.82),
    900: mix(base, ink, 0.9),
  };
}

/**
 * يولّد لوحة ألوان كاملة من كل الألوان الأساسية القابلة للضبط،
 * بحيث تبقى التباينات المقبولة في الواجهة قابلة للتعديل من الإعدادات.
 */
export function themeVars(theme: UiTheme): Record<string, string> {
  const accent = hexToRgb(theme.accent);
  const ink = hexToRgb(theme.ink);
  const paper = hexToRgb(theme.paper);

  // اللوحات القديمة محفوظة كما هي حتى لا يتغيّر شكل الواجهة الحالية فجأة.
  const brass: Record<number, RGB> = {
    50: mix(accent, WHITE, 0.88),
    100: mix(accent, WHITE, 0.74),
    200: mix(accent, WHITE, 0.52),
    300: mix(accent, WHITE, 0.28),
    400: accent,
    500: mix(accent, BLACK, 0.14),
    600: mix(accent, BLACK, 0.32),
    700: mix(accent, BLACK, 0.48),
    800: mix(accent, BLACK, 0.62),
    900: mix(accent, BLACK, 0.75),
  };
  const inks: Record<number, RGB> = {
    50: mix(ink, WHITE, 0.95),
    100: mix(ink, WHITE, 0.9),
    200: mix(ink, WHITE, 0.8),
    300: mix(ink, WHITE, 0.68),
    400: mix(ink, WHITE, 0.55),
    500: mix(ink, WHITE, 0.4),
    600: mix(ink, WHITE, 0.28),
    700: mix(ink, WHITE, 0.16),
    800: mix(ink, WHITE, 0.08),
    900: ink,
    950: mix(ink, BLACK, 0.35),
  };
  const papers: Record<number, RGB> = {
    50: mix(paper, WHITE, 0.6),
    100: paper,
    200: mix(paper, ink, 0.08),
    300: mix(paper, ink, 0.16),
    400: mix(paper, ink, 0.28),
  };
  const brand: Record<number, RGB> = {
    50: brass[50],
    100: brass[100],
    200: brass[200],
    300: brass[300],
    400: brass[400],
    500: brass[500],
    600: inks[700],
    700: inks[800],
    800: inks[900],
    900: inks[950],
  };

  const palettes: Array<[string, Record<number, RGB>]> = [
    ["brass", brass],
    ["ink", inks],
    ["paper", papers],
    ["brand", brand],
    ["success", ramp(hexToRgb(theme.success))],
    ["warning", ramp(hexToRgb(theme.warning))],
    ["danger", ramp(hexToRgb(theme.danger))],
    ["link", ramp(hexToRgb(theme.link))],
    ["surface", ramp(hexToRgb(theme.surface))],
    ["line", lineRamp(hexToRgb(theme.line), ink)],
  ];

  const vars: Record<string, string> = {};
  for (const [name, palette] of palettes) {
    for (const [shade, color] of Object.entries(palette)) {
      vars[`--c-${name}-${shade}`] = channels(color);
    }
  }

  // مقاييس الواجهة: تُقرأ في globals.css وتؤثر على كل الصفحات فوراً.
  vars["--ui-font-size"] = `${theme.fontSize}px`;
  vars["--ui-line-height"] = String(theme.lineHeight);
  vars["--ui-radius"] = `${theme.radius}px`;
  return vars;
}

export function themeCss(theme: UiTheme): string {
  const vars = themeVars(theme);
  return `:root{${Object.entries(vars).map(([key, value]) => `${key}:${value}`).join(";")}}`;
}

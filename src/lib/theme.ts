/**
 * هوية واجهة مِعْيار القابلة للتخصيص.
 * تُخزَّن كقيمة JSON واحدة في Setting(key = "ui.theme") لكل شركة،
 * وتُطبَّق عبر متغيرات CSS بحيث تعمل كل أصناف Tailwind الحالية بدون تعديل مكوّناتها.
 */

export type UiTheme = {
  accent: string;
  ink: string;
  paper: string;
  appName: string;
  tagline: string;
  logoText: string;
  logoUrl: string;
};

export const DEFAULT_UI_THEME: UiTheme = {
  accent: "#c89937",
  ink: "#0f1b26",
  paper: "#f8f4ea",
  appName: "مِعْيار",
  tagline: "المعيار السعودي للفوترة",
  logoText: "م",
  logoUrl: "",
};

export const THEME_KEY = "ui.theme";

/**
 * دمج هوية قادمة من السيرفر مع حالة النموذج الحالية.
 * إذا بدأ المستخدم التعديل قبل اكتمال التحميل، تبقى حقوله كما كتبها ولا تُستبدل
 * ببيانات السيرفر؛ الحقول التي لم يمسّها تأخذ القيمة المحفوظة.
 */
export function mergeLoadedTheme(current: UiTheme, loaded: UiTheme | null, dirty: boolean): UiTheme {
  if (!loaded) return current;
  if (!dirty) return { ...DEFAULT_UI_THEME, ...loaded };
  const merged = { ...DEFAULT_UI_THEME };
  for (const key of Object.keys(DEFAULT_UI_THEME) as Array<keyof UiTheme>) {
    merged[key] = current[key] === DEFAULT_UI_THEME[key] ? loaded[key] : current[key];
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

export function parseTheme(raw: string | null | undefined): UiTheme {
  if (!raw) return { ...DEFAULT_UI_THEME };
  try {
    const value = JSON.parse(raw) as Partial<UiTheme>;
    return {
      accent: HEX.test(String(value.accent ?? "")) ? String(value.accent) : DEFAULT_UI_THEME.accent,
      ink: HEX.test(String(value.ink ?? "")) ? String(value.ink) : DEFAULT_UI_THEME.ink,
      paper: HEX.test(String(value.paper ?? "")) ? String(value.paper) : DEFAULT_UI_THEME.paper,
      appName: safeText(value.appName, DEFAULT_UI_THEME.appName, 60),
      tagline: safeText(value.tagline, DEFAULT_UI_THEME.tagline, 120),
      logoText: safeText(value.logoText, DEFAULT_UI_THEME.logoText, 3),
      logoUrl: safeLogo(value.logoUrl),
    };
  } catch {
    return { ...DEFAULT_UI_THEME };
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

/**
 * يولّد لوحة أسلاف كاملة من ثلاثة ألوان أساسية (نحاسي / حبر / ورق)
 * بحيث تبقى التباينات المقبولة في الواجهة قابلة للضبط من الإعدادات.
 */
export function themeVars(theme: UiTheme): Record<string, string> {
  const accent = hexToRgb(theme.accent);
  const ink = hexToRgb(theme.ink);
  const paper = hexToRgb(theme.paper);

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

  const vars: Record<string, string> = {};
  for (const [name, palette] of [
    ["brass", brass],
    ["ink", inks],
    ["paper", papers],
    ["brand", brand],
  ] as const) {
    for (const [shade, color] of Object.entries(palette)) {
      vars[`--c-${name}-${shade}`] = channels(color);
    }
  }
  return vars;
}

export function themeCss(theme: UiTheme): string {
  const vars = themeVars(theme);
  return `:root{${Object.entries(vars).map(([key, value]) => `${key}:${value}`).join(";")}}`;
}

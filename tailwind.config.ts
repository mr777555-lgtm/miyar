import type { Config } from "tailwindcss";

/** لون قابل للتخصيص من الإعدادات، مع قيمة افتراضية تُستعمل قبل تحميل ثيم الشركة */
const cv = (variable: string, fallback: string) =>
  `rgb(var(${variable}, ${fallback}) / <alpha-value>)`;

/**
 * مِعْيار — هوية «الدفتر الصناعي»
 * حبر داكن + ورق دافئ + نحاسي. الـ brand تم إعادة تعريفه ليخدم كل
 * المكوّنات القائمة، مع توفير palette صريحة (ink / paper / brass) للمكوّنات الجديدة.
 */
const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["IBM Plex Sans Arabic", "Cairo", "sans-serif"],
        display: ["Noto Kufi Arabic", "IBM Plex Sans Arabic", "sans-serif"],
        mono: ["IBM Plex Mono", "ui-monospace", "monospace"],
      },
      colors: {
        /*
         * الألوان تقرأ من متغيرات CSS حتى يستطيع مدير الشركة تعديل هوية الواجهة
         * من الإعدادات دون إعادة بناء التطبيق. القيم هنا هي الافتراضية القديمة،
         * وتدعم صيغة /opacity التي تستخدمها المكوّنات (مثل border-ink-900/10).
         */
        brand: {
          50: cv("--c-brand-50", "250 247 240"),
          100: cv("--c-brand-100", "242 234 217"),
          200: cv("--c-brand-200", "227 209 169"),
          300: cv("--c-brand-300", "209 178 116"),
          400: cv("--c-brand-400", "191 151 65"),
          500: cv("--c-brand-500", "168 123 35"),
          600: cv("--c-brand-600", "37 54 71"),
          700: cv("--c-brand-700", "20 34 49"),
          800: cv("--c-brand-800", "13 26 38"),
          900: cv("--c-brand-900", "9 18 28"),
        },
        ink: {
          50: cv("--c-ink-50", "244 246 248"),
          100: cv("--c-ink-100", "230 235 240"),
          200: cv("--c-ink-200", "203 213 223"),
          300: cv("--c-ink-300", "158 175 191"),
          400: cv("--c-ink-400", "108 129 150"),
          500: cv("--c-ink-500", "74 96 118"),
          600: cv("--c-ink-600", "52 72 92"),
          700: cv("--c-ink-700", "37 54 71"),
          800: cv("--c-ink-800", "23 38 51"),
          900: cv("--c-ink-900", "15 27 38"),
          950: cv("--c-ink-950", "9 18 27"),
        },
        paper: {
          50: cv("--c-paper-50", "253 251 246"),
          100: cv("--c-paper-100", "248 244 234"),
          200: cv("--c-paper-200", "241 233 215"),
          300: cv("--c-paper-300", "230 216 186"),
          400: cv("--c-paper-400", "214 193 151"),
        },
        brass: {
          50: cv("--c-brass-50", "251 246 232"),
          100: cv("--c-brass-100", "244 232 200"),
          200: cv("--c-brass-200", "232 208 148"),
          300: cv("--c-brass-300", "217 180 93"),
          400: cv("--c-brass-400", "200 153 55"),
          500: cv("--c-brass-500", "176 125 32"),
          600: cv("--c-brass-600", "139 96 26"),
          700: cv("--c-brass-700", "105 72 24"),
          800: cv("--c-brass-800", "83 58 23"),
          900: cv("--c-brass-900", "66 47 22"),
        },
      },
      boxShadow: {
        sheet: "0 24px 70px -24px rgba(9,18,27,0.45)",
        hairline: "0 1px 0 rgba(15,27,38,0.06)",
      },
      backgroundImage: {
        "paper-grid":
          "linear-gradient(to right, rgba(15,27,38,0.035) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,27,38,0.035) 1px, transparent 1px)",
      },
      backgroundSize: {
        grid: "24px 24px",
      },
    },
  },
  plugins: [],
};

export default config;

import type { Config } from "tailwindcss";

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
        /* التوافق مع كل استخدامات brand-* الموجودة */
        brand: {
          50: "#faf7f0",
          100: "#f2ead9",
          200: "#e3d1a9",
          300: "#d1b274",
          400: "#bf9741",
          500: "#a87b23",
          600: "#1d2c3d",
          700: "#142231",
          800: "#0d1a26",
          900: "#08121c",
        },
        ink: {
          50: "#f4f6f8",
          100: "#e6ebf0",
          200: "#cbd5df",
          300: "#9eafbf",
          400: "#6c8196",
          500: "#4a6076",
          600: "#34485c",
          700: "#253647",
          800: "#172633",
          900: "#0f1b26",
          950: "#09121b",
        },
        paper: {
          50: "#fdfbf6",
          100: "#f8f4ea",
          200: "#f1e9d7",
          300: "#e6d8ba",
          400: "#d6c197",
        },
        brass: {
          50: "#fbf6e8",
          100: "#f4e8c8",
          200: "#e8d094",
          300: "#d9b45d",
          400: "#c89937",
          500: "#b07d20",
          600: "#8b601a",
          700: "#694818",
          800: "#533a17",
          900: "#422f16",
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

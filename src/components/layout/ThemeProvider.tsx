"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { parseTheme, themeCss, type UiTheme } from "@/lib/theme";

type ThemeContextValue = {
  theme: UiTheme;
  /** تطبيق فوري على كل التطبيق — قد تكون نسخة معاينة غير محفوظة بعد. */
  setTheme: (theme: UiTheme) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useUiTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useUiTheme must be used inside ThemeProvider");
  return value;
}

/**
 * يحقن هوية الشركة كمتغيرات CSS في مستند واحد، ويجعل أي تعديل في محرر الهوية
 * يظهر فوراً على الشريط الجانبي والبطاقات والجداول والأزرار دون تحديث الصفحة.
 * الكثافة تُطبَّق عبر data-density على غلاف بلا صندوق (display: contents) كي لا
 * يؤثر في تخطيط flex القائم بين القائمة والمحتوى.
 */
export function ThemeProvider({ initial, children }: { initial: UiTheme; children: ReactNode }) {
  const [theme, setTheme] = useState<UiTheme>(() => parseTheme(JSON.stringify(initial)));
  const initialKey = JSON.stringify(initial);

  useEffect(() => {
    setTheme(parseTheme(initialKey));
  }, [initialKey]);

  const value = useMemo(() => ({ theme, setTheme }), [theme]);

  return (
    <ThemeContext.Provider value={value}>
      <style id="miyar-live-theme" dangerouslySetInnerHTML={{ __html: themeCss(theme) }} />
      <div data-density={theme.density} className="contents">
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

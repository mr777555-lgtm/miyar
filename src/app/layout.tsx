import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/components/layout/AuthProvider";
import { PwaProvider } from "@/components/layout/PwaProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "مِعْيار | محاسبة ونقاط بيع — جاهزية للاختبار",
  description: "مِعْيار — نظام محاسبي محلي مفتوح المصدر ونقاط بيع موجّهة لـ ZATCA (جاهزية للاختبار — غير معتمد رسمياً)، مع تفعيل اشتراك الشركات عبر بوابة دفع محلية أو قابلة للتوصيل.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icons/icon-192.png", apple: "/icons/icon-192.png" },
  appleWebApp: { capable: true, title: "مِعْيار", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#0f1b26", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body>
        <AuthProvider>
          <PwaProvider />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}

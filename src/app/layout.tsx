import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/components/layout/AuthProvider";
import { PwaProvider } from "@/components/layout/PwaProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "مِعْيار | محاسبة ونقاط بيع — جاهزية للاختبار",
  description: "مِعْيار — نظام محاسبي محلي مفتوح المصدر ونقاط بيع موجّهة لـ ZATCA (جاهزية للاختبار — غير معتمد رسمياً)، مع تفعيل اشتراك الشركات عبر بوابة دفع محلية أو قابلة للتوصيل.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/favicon.ico", sizes: "any" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/icons/favicon.ico",
    apple: "/icons/icon-192.png",
  },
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

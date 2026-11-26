import type { Metadata } from "next";
import { AuthProvider } from "@/components/layout/AuthProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "مِعْيار | محاسبة ونقاط بيع — جاهزية للاختبار",
  description: "مِعْيار — نظام محاسبي محلي مفتوح المصدر ونقاط بيع موجّهة لـ ZATCA (جاهزية للاختبار — غير معتمد رسمياً)، مع تفعيل اشتراك الشركات عبر بوابة دفع محلية أو قابلة للتوصيل.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body><AuthProvider>{children}</AuthProvider></body>
    </html>
  );
}

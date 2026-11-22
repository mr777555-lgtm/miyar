"use client";

import { SessionProvider } from "next-auth/react";

/** يوفّر جلسة NextAuth للواجهات التي تحتاج معرفة الدور أو تبديل الشركة النشطة */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  return <SessionProvider>{children}</SessionProvider>;
}

"use client";

import { useSession } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** الصفحات المسموحة قبل تفعيل الاشتراك — باقي البرنامج مغلق */
const SETUP_PATHS = ["/companies", "/subscription"];

export function SubscriptionGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { status } = useSession();
  const [ready, setReady] = useState(false);
  const isSetup = SETUP_PATHS.some((path) => pathname === path || pathname.startsWith(path + "/"));

  useEffect(() => {
    if (status === "loading") return;
    if (status === "unauthenticated") {
      router.replace("/login");
      return;
    }
    if (isSetup) {
      setReady(true);
      return;
    }
    let active = true;
    fetch("/api/subscriptions")
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        if (!data.subscription?.usable) {
          router.replace("/subscription");
          return;
        }
        setReady(true);
      })
      .catch(() => {
        if (active) setReady(true); // فشل الشبكة لا يُقفل الواجهة؛ الخادم هو الحاسم
      });
    return () => {
      active = false;
    };
  }, [status, isSetup, pathname, router]);

  if (!ready) {
    return (
      <div className="grid min-h-64 place-items-center text-sm text-slate-500">
        جارٍ التحقق من حالة الاشتراك…
      </div>
    );
  }
  return <>{children}</>;
}

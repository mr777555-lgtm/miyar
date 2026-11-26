"use client";

import { useSession } from "next-auth/react";
import { useEffect } from "react";
import {
  SYNC_QUEUE_EVENT,
  SYNC_TAG,
  syncOfflineQueue,
} from "@/lib/pos/offline-queue";

/**
 * تسجيل العامل الخدمي وإدارة إعادة تشغيل طابور POS.
 *
 * قواعد أمنية مقصودة:
 * - لا يُسجَّل العامل إلا في سياق آمن (HTTPS أو localhost) وبجلسة مصادَقة؛
 *   على LAN عبر HTTP يُتخطى التسجيل بصمت ويبقى الطابور يعمل عند إعادة فتح POS.
 * - العامل الخدمي لا يقرأ ولا يخزّن بيانات الجلسة أو ردود API؛ إعادة الإرسال
 *   تتم من نافذة التطبيق بصلاحيات الجلسة ومع idempotencyKey نفسه.
 * - لا يُعاد إرسال الحالات المرفوضة (failed) إلا بقرار المستخدم من صفحة POS.
 */
export function PwaProvider() {
  const { status } = useSession();

  useEffect(() => {
    // منع محاولة إرسال فواتير بجلسة منتهية: تلك تُوسَم failed خطأً.
    if (status !== "authenticated") return;
    if (typeof window === "undefined" || !window.isSecureContext || !("serviceWorker" in navigator)) {
      return;
    }

    let disposed = false;

    const onSyncRequest = () => { void syncOfflineQueue(); };
    const onOnline = () => {
      void syncOfflineQueue();
      if (navigator.serviceWorker.ready) {
        void navigator.serviceWorker.ready.then((registration) => {
          const sync = (registration as ServiceWorkerRegistration & {
            sync?: { register(tag: string): Promise<void> };
          }).sync;
          if (sync?.register) void sync.register(SYNC_TAG).catch(() => {});
        }).catch(() => {});
      }
    };
    const onWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === SYNC_QUEUE_EVENT) {
        window.dispatchEvent(new Event(SYNC_QUEUE_EVENT));
      }
    };

    navigator.serviceWorker.addEventListener("message", onWorkerMessage);
    window.addEventListener(SYNC_QUEUE_EVENT, onSyncRequest);
    window.addEventListener("online", onOnline);

    navigator.serviceWorker.register("/sw.js", { scope: "/" })
      .then((registration) => {
        if (disposed) return;
        const sync = (registration as ServiceWorkerRegistration & {
          sync?: { register(tag: string): Promise<void> };
        }).sync;
        if (sync?.register) void sync.register(SYNC_TAG).catch(() => {});
      })
      .catch(() => {}); // الفشل لا يكسر التطبيق؛ الطابور يعمل داخل الصفحة

    // إعادة تشغيل الطابور عند فتح أي صفحة بعد تسجيل الدخول، حتى لو غادر POS.
    void syncOfflineQueue();

    return () => {
      disposed = true;
      navigator.serviceWorker.removeEventListener("message", onWorkerMessage);
      window.removeEventListener(SYNC_QUEUE_EVENT, onSyncRequest);
      window.removeEventListener("online", onOnline);
    };
  }, [status]);

  return null;
}

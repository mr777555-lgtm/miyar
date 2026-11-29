import type { AuditRow } from "./security/audit-log";

/**
 * دمج قائمتين مرتّبتين تنازلياً بخطوات O(n) بدل فرز 10 آلاف كائن في الذاكرة.
 * الترتيب عند تساوي الوقت يعتمد على المعرّف لثبات النتيجة بين الطلبات.
 */
export function mergeLatest(
  a: ReadonlyArray<AuditRow>,
  b: ReadonlyArray<AuditRow>,
  limit: number,
): AuditRow[] {
  const merged: AuditRow[] = [];
  let i = 0;
  let j = 0;
  while (merged.length < limit && (i < a.length || j < b.length)) {
    const left = a[i];
    const right = b[j];
    const leftFirst = Boolean(left) && (!right ||
      left!.createdAt.getTime() > right!.createdAt.getTime() ||
      (left!.createdAt.getTime() === right!.createdAt.getTime() && left!.id > right!.id));
    if (leftFirst) {
      merged.push(left!);
      i++;
    } else {
      merged.push(right!);
      j++;
    }
  }
  return merged;
}

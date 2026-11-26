-- توحيد نوع رقم جلسة الكاشير مع المخطط (String => TEXT في PostgreSQL).
-- توسيع فقط؛ لا يفقد أي بيانات existing.
ALTER TABLE "PosSession" ALTER COLUMN "number" SET DATA TYPE TEXT;

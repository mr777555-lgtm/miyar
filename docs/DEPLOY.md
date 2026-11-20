# إعداد قاعدة البيانات والنشر السحابي

## الخيار 1: Supabase (مجاني)

1. أنشئ مشروعًا جديدًا على [supabase.com](https://supabase.com).
2. من **Project Settings → Database**:
   - انسخ **Connection string (URI)** واستخدمه في `DIRECT_URL` (بدون pgbouncer).
   - انسخ **Connection pooling → Transaction** واستخدمه في `DATABASE_URL` وأضف `?pgbouncer=true&connection_limit=1`.
3. من **SQL Editor** نفّذ مخطط Prisma عبر migrate (انظر أدناه).
4. استخدم **Supabase Vault** لتخزين `privateKey` الخاص بشهادة ZATCA.

## الخيار 2: Neon (مجاني)

1. أنشئ مشروعًا على [neon.tech](https://neon.tech).
2. انسخ رابط الاتصال من لوحة Project واستخدمه في `DIRECT_URL`.
3. فعّل **Connection Pooling** واستخدم رابط الـ pool في `DATABASE_URL`.
4. أضف `?pgbouncer=true&connection_limit=1` إلى رابط الـ pool.

## الخيار 3: PostgreSQL محلي (Docker)

```bash
docker compose up -d
```

ثم في `.env`:

```env
DATABASE_URL="postgresql://zatca:zatca@localhost:5432/zatca_pos?schema=public"
DIRECT_URL="postgresql://zatca:zatca@localhost:5432/zatca_pos?schema=public"
```

## تهيئة المشروع

```bash
cp .env.example .env      # ثم عدّل قيم DATABASE_URL / DIRECT_URL / NEXTAUTH_SECRET
npm install
npx prisma migrate dev --name init
npm run db:seed
npm run dev
```

> إذا كنت تستخدم Supabase/Neon ولا تملك صلاحية إنشاء قاعدة بيانات عبر Prisma،
> استخدم `npx prisma db push` بدل `migrate dev` للمرة الأولى.

## النشر على Vercel

1. اربط المستودع بـ Vercel.
2. أضف متغيرات البيئة: `DATABASE_URL`, `DIRECT_URL`, `NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `ZATCA_API_BASE`.
3. أمر البناء: `npm run build` — أمر البدء: `npm run start`.
4. شغّل `npx prisma db seed` مرة واحدة من بيئة تحتوي على DATABASE_URL صالح.

## النشر المحلي على Windows لأجهزة متعددة

الأنسب: **خادم واحد** عليه PostgreSQL والتطبيق، وبقية الأجهزة تفتح المتصفح فقط.

1. على السيرفر: ثبّت PostgreSQL، وشغّل migrations والـ seed، ثم `npm run build && npm run start`.
2. في `.env` على السيرفر:
   ```env
   DATABASE_URL="postgresql://zatca:PASSWORD@127.0.0.1:5432/zatca_pos?schema=public"
   NEXTAUTH_URL="http://192.168.1.10:3000"   # عنوان السيرفر على الشبكة
   NEXTAUTH_SECRET="...(نفس السر بطول 32 بايت عشوائي)"
   FIREWALL_INGEST_SECRET="...(غيّره عن الافتراضي)"
   ```
3. افتح المنفذ `3000` في **Windows Defender Firewall → inbound rules** (أو استخدم `netsh advfirewall firewall add rule ...`).
4. على أجهزة الكاشير/المحاسب: `http://192.168.1.10:3000` — لا يوجد تثبيت، والبيانات مركزية.
5. الصلاحيات dev/personal حسب المستخدم (ADMIN / ACCOUNTANT / CASHIER)؛ راقب الأجهزة من `/security`.
6. استخدم VPN إن كان العمل خارج الشبكة المحلية. لا تعرّض المنفذ للإنترنت العام مباشرة.

> كل فرع ZATCA يحتاج تسجيل جهاز خاص به (CSID)؛ لا تشارك الشهادة بين الفروع.
> تفاصيل جدار الحماية في [SECURITY.md](./SECURITY.md).

## حسابات المستخدمين بعد الـ seed

لا توجد كلمة مرور افتراضية. يجب ضبط `SEED_ADMIN_PASSWORD` في بيئة التنفيذ قبل تشغيل الـ seed، ثم إنشاء حسابات الكاشير والمحاسب من قاعدة البيانات أو واجهة إدارة المستخدمين. لا تُشارك كلمة المرور في الوثائق أو شاشة الدخول.

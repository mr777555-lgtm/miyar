# إعداد قاعدة البيانات والنشر

> المشروع يعمل حاليًا **محليًا فقط**. لا توجد عملية نشر عامة ولا remote pushing.
> راجع [SECURITY.md](./SECURITY.md) قبل أي توسيع.

## المتغيرات المطلوبة قبل التشغيل

انسخ `.env.example` إلى `.env`، ثم اضبط على الأقل:

```env
DATABASE_URL="..."
DIRECT_URL="..."
NEXTAUTH_URL="http://localhost:3000"
NEXTAUTH_SECRET="...32 بايت عشوائي base64..."
FIREWALL_INGEST_SECRET="...عشوائي..."
ZATCA_SECRET_ENCRYPTION_KEY="...32 بايت عشوائي base64..."
ZATCA_REQUIRE_ENCRYPTED_SECRETS="true"
SEED_ADMIN_PASSWORD="...كلمة مرور قوية..."
TRUST_PROXY_HOPS="0"
NEXT_PUBLIC_PUMP_SIZING_URL="/pump/"
```

توليد سر:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

`FIREWALL_INGEST_SECRET` إلزامي وبدون قيمة افتراضية. `TRUST_PROXY_HOPS=0` يعني اتصالًا مباشرًا؛
لا ترفعه إلا خلف reverse proxy موثوق يضيف `X-Forwarded-For`.

## الخيار 1: Supabase (مجاني)

1. أنشئ مشروعًا جديدًا على [supabase.com](https://supabase.com).
2. من **Project Settings → Database**:
   - انسخ **Connection string (URI)** واستخدمه في `DIRECT_URL` (بدون pgbouncer).
   - انسخ **Connection pooling → Transaction** واستخدمه في `DATABASE_URL` وأضف `?pgbouncer=true&connection_limit=1`.
3. من **SQL Editor** نفّذ مخطط Prisma عبر migrate (انظر أدناه).
4. استخدم **Supabase Vault** أو متغير بيئة مشفّرًا لـ `ZATCA_SECRET_ENCRYPTION_KEY`؛ لا تخزّنه في قاعدة البيانات.

## الخيار 2: Neon (مجاني)

1. أنشئ مشروعًا على [neon.tech](https://neon.tech).
2. انسخ رابط الاتصال من لوحة Project واستخدمه في `DIRECT_URL`.
3. فعّل **Connection Pooling** واستخدم رابط الـ pool في `DATABASE_URL`.
4. أضف `?pgbouncer=true&connection_limit=1` إلى رابط الـ pool.

## الخيار 3: PostgreSQL محلي (Docker)

`docker-compose.yml` يرفض التشغيل بدون كلمة مرور، ويستخدم SCRAM، ويربط المنفذ بـ `127.0.0.1` فقط:

```bash
POSTGRES_PASSWORD="كلمة-مرور-قوية" docker compose up -d
```

ثم في `.env`:

```env
DATABASE_URL="postgresql://zatca:كلمة-المرور@127.0.0.1:5432/zatca_pos?schema=public"
DIRECT_URL="postgresql://zatca:كلمة-المرور@127.0.0.1:5432/zatca_pos?schema=public"
```

> إذا كان لدي volume قديم أُنشئ بكلمة مرور سابقة، أعد إنشاء الـ volume بعد أخذ نسخة احتياطية.

## تهيئة المشروع

```bash
cp .env.example .env      # ثم عدّل القيم المطلوبة أعلاه
npm install
npx prisma migrate dev --name init
npm run db:seed           # يستخدم SEED_ADMIN_PASSWORD من .env
npm run dev
```

> إذا كنت تستخدم Supabase/Neon ولا تملك صلاحية إنشاء قاعدة بيانات عبر Prisma،
> استخدم `npx prisma db push` بدل `migrate dev` للمرة الأولى.

## النشر المحلي على Windows لأجهزة متعددة

الأنسب: **خادم واحد** عليه PostgreSQL والتطبيق وخدمة التصميم، وبقية الأجهزة تفتح المتصفح فقط.

1. ثبّت PostgreSQL (أو استخدم `runtime/pg` المرفق) وشغّل migrations والـ seed.
2. شغّل `scripts\start-miyaar.cmd` — يقرأ مسار المشروع تلقائيًا ويفتح `NEXTAUTH_URL` من `.env`.
3. في `.env` على السيرفر:
   ```env
   DATABASE_URL="postgresql://zatca:PASSWORD@127.0.0.1:5432/zatca_pos?schema=public"
   NEXTAUTH_URL="http://192.168.1.10:3000"   # عنوان السيرفر على الشبكة
   NEXTAUTH_SECRET="...(عشوائي 32 بايت)"
   FIREWALL_INGEST_SECRET="...(عشوائي)"
   ZATCA_SECRET_ENCRYPTION_KEY="...(عشوائي 32 بايت)"
   ZATCA_REQUIRE_ENCRYPTED_SECRETS="true"
   TRUST_PROXY_HOPS="0"
   ```
4. افتح المنفذ `3000` في **Windows Defender Firewall → inbound rules** فقط. لا تفتح `5432` ولا `8501`.
5. على أجهزة الكاشير/المحاسب: افتح `http://192.168.1.10:3000` — لا يوجد تثبيت، والبيانات مركزية.
6. أداة التصميم مُدمجة داخل التطبيق على `http://192.168.1.10:3000/pump/` عبر بروكسي Next؛
   لا يحتاج المستخدمون فتح المنفذ 8501.
7. راقب الأجهزة من `/security` (المدير فقط). استخدم VPN إن كان العمل خارج الشبكة المحلية.

> كل فرع ZATCA يحتاج تسجيل جهاز خاص به (CSID)؛ لا تشارك الشهادة بين الفروع.
> لا تعرّض المنفذ 3000 للإنترنت العام مباشرة.

## Vercel / سحابة عامة

هذا الخيار **غير مُفعّل حاليًا** ولا ينبغي استخدامه قبل مراجعة [SECURITY.md](./SECURITY.md)
وحل فجوة XAdES-BES/C14N والتحقق مع ZATCA sandbox. عند النشر لاحقًا:

1. اربط المستودع بـ Vercel.
2. أضف متغيرات البيئة المطلوبة أعلاه بالإضافة إلى `ZATCA_API_BASE`.
3. أمر البناء: `npm run build` — أمر البدء: `npm run start`.
4. شغّل `npx prisma db seed` مرة واحدة من بيئة تحتوي على `DATABASE_URL` صالح.

## حسابات المستخدمين

لا توجد كلمة مرور افتراضية في الـ seed. يجب ضبط `SEED_ADMIN_PASSWORD` قبل التشغيل.
حسابات العرض القديمة `@zatca-pos.local` عُطِّلت محليًا عدا حساب مدير واحد تم تدوير كلمة مروره في `.env`.
لا تُشارك كلمة المرور في الوثائق أو شاشة الدخول.

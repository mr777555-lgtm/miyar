# إعداد قاعدة البيانات والتشغيل المحلي

> المشروع يعمل **محليًا فقط بتكلفة تشغيل صفرية افتراضياً**. لا توجد عملية نشر عامة ولا remote pushing
> ولا أي خدمة مدفوعة مطلوبة؛ تفعيل الشركات يتم عبر بوابة دفع محلية (`mock`) قابلة للتوسيع. راجع [SECURITY.md](./SECURITY.md) قبل أي توسيع.
>
> **الافتراضي المطلوب:** PostgreSQL محلي (مضمّن في `runtime/pg` أو Docker) + التطبيق + Streamlit
> على جهاز واحد. الخيارات السحابية أدناه بدائل مجانية اختيارية وليست شرطًا للتشغيل.

الخطوط المستخدمة (IBM Plex Sans Arabic / IBM Plex Mono / Noto Kufi Arabic) مفتوحة المصدر
بترخيص SIL OFL المجاني، ولا تتطلب أي اشتراك. يمكن تشغيل التطبيق دون اتصال بالإنترنت بعد تثبيت الحزم.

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
POS_SESSION_HMAC_SECRET="...32 بايت عشوائي — بصمة إقرارات ختام الكاشير..."
SEED_ADMIN_PASSWORD="...كلمة مرور قوية..."
SEED_ACCOUNTANT_PASSWORD="...كلمة مرور مستقلة..."
SEED_CASHIER_PASSWORD="...كلمة مرور مستقلة..."
TRUST_PROXY_HOPS="1"
NEXT_PUBLIC_PUMP_SIZING_URL="/pump/"
```

توليد سر:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

`FIREWALL_INGEST_SECRET` إلزامي وبدون قيمة افتراضية.

في هذا النشر (سيرفر واحد، الأجهزة الأخرى متصفحات تتصل مباشرةً بالمنفذ 3000)
نضبط `TRUST_PROXY_HOPS="1"` لأن Next.js يضع عنوان المقبس الحقيقي في ترويسة
`X-Forwarded-For` عند غيابها. هذا يجعل قواعد IP وتحديد المعدل تعمل لكل جهاز
على حدة. إذا ضُبطت القيمة `0` فكل الطلبات تظهر كـ `unknown` وتتشارك دالة
معدل واحدة — لا تستخدمها مع أكثر من جهاز. خلف reverse proxy حقيقي اضبط
القيمة على عدد البروكسيات الموثوقة، ولا تقبل `X-Forwarded-For` متعددة القفزات
مع قيمة `1` (يُعاملها الكود كتلاعب ويُفشل مغلقًا).

كلمات مرور الـ seed منفصلة لكل حساب؛ إذا تُرِكت كلمة غير ADMIN فارغة فلا يُنشأ
حسابها، ولا توجد كلمة مرور افتراضية مشتركة بين الأدوار.

## الخيار 1 (الافتراضي، مجاني): PostgreSQL محلي

يعمل بدون أي حساب خارجي أو اتصال إنترنت؛ هذا هو المسار الموصى به بالكامل.
استخدم `runtime/pg` المرفق أو Docker أدناه. لا تحتاج Supabase ولا Neon ولا Vercel.

## الخيار 2 (بديل اختياري مجاني، غير مطلوب): Supabase

الطبقة المجانية كافية للتجربة، لكنها ليست شرطًا. إن استخدمتها:

1. أنشئ مشروعًا جديدًا على [supabase.com](https://supabase.com).
2. من **Project Settings → Database**:
   - انسخ **Connection string (URI)** واستخدمه في `DIRECT_URL` (بدون pgbouncer).
   - انسخ **Connection pooling → Transaction** واستخدمه في `DATABASE_URL` وأضف `?pgbouncer=true&connection_limit=1`.
3. من **SQL Editor** نفّذ مخطط Prisma عبر migrate (انظر أدناه).
4. احتفظ بـ `ZATCA_SECRET_ENCRYPTION_KEY` في `.env` فقط؛ التشفير مطبّق محليًا في `src/lib/zatca/secrets.ts`.

## الخيار 3 (بديل اختياري مجاني، غير مطلوب): Neon

1. أنشئ مشروعًا على [neon.tech](https://neon.tech).
2. انسخ رابط الاتصال من لوحة Project واستخدمه في `DIRECT_URL`.
3. فعّل **Connection Pooling** واستخدم رابط الـ pool في `DATABASE_URL`.
4. أضف `?pgbouncer=true&connection_limit=1` إلى رابط الـ pool.

## الخيار 4: PostgreSQL محلي عبر Docker (اختياري)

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
npx prisma migrate deploy  # الهجرات الـ15 موجودة بالفعل في prisma/migrations
npm run db:seed           # يستخدم SEED_ADMIN_PASSWORD من .env
npm run dev
```

> **بعد كل `npm run build` أعد تشغيل خادم `next start`** (أغلق نافذة `MIYAR / APP SERVER`
> ثم شغّل `scripts\start-miyaar.cmd` أو `npm run start`). خادم الإنتاج يقرأ manifest
> البناء عند بدئه فقط؛ إذا بقي قديماً بعد بناء جديد فإنه يُرسل HTML يشير إلى ملفات
> chunk حُذفت من `.next`، فتظهر أخطاء `ChunkLoadError` عند فتح صفحات مثل
> `/settings` و`/permissions` رغم أن الاستجابة `200`. تحديث المتصفح وحده لا يكفي.

> إذا كنت تستخدم Supabase/Neon ولا تملك صلاحية تنفيذ DDL عبر Prisma، فاتبع إرشادات
> المزوّد لتطبيق ملفات `prisma/migrations/*/migration.sql` يدوياً بالترتيب؛ لا تستخدم
> `db push` بعد بدء العمل لأنه يتجاوز سجل الهجرات.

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
   POS_SESSION_HMAC_SECRET="...(عشوائي 32 بايت — بصمة إقرارات الختام)"
   TRUST_PROXY_HOPS="1"
   ```
4. افتح المنفذ `3000` في **Windows Defender Firewall → inbound rules** فقط. لا تفتح `5432` ولا `8501`.
5. على أجهزة الكاشير/المحاسب: افتح `http://192.168.1.10:3000` — لا يوجد تثبيت، والبيانات مركزية.
6. أداة التصميم مُدمجة داخل التطبيق على `http://192.168.1.10:3000/pump/` عبر بروكسي Next؛
   لا يحتاج المستخدمون فتح المنفذ 8501.
7. راقب الأجهزة من `/security` (المدير فقط). استخدم VPN إن كان العمل خارج الشبكة المحلية.
8. PWA/تثبيت التطبيق اختياري: تسجيل العامل الخدمي يتم فقط في **سياق آمن** (HTTPS أو `localhost`)
   وبعد تسجيل الدخول؛ لا تُجرَّد محاولة إرسال فواتير بجلسة منتهية.
   على أجهزة LAN التي تفتح `http://192.168.1.10:3000` يُتخطّى التسجيل تلقائياً، ويبقى طابور POS
   محفوظاً في IndexedDb ويُعاد إرساله عند إعادة فتح `/pos` أو عودة الاتصال. لتفعيل التثبيت
   و`Background Sync` على LAN، ضع reverse proxy بـ HTTPS أمام المنفذ 3000 وافتح 443 بدلاً منه.
   العامل الخدمي لا يخزّن ردود API ولا صفحات الجلسة؛ إعادة الإرسال تتم من نافذة التطبيق
   بنفس `idempotencyKey`، والحالات المرفوضة لا تُعاد إلا بقرار المستخدم.
9. ختام جلسة الكاشير يتم من `/pos/close`: يُطلب إقرار بكلمة المرور، وتُحسب بصمة HMAC
   وتُطابق مع كشف الصندوق للفرع/المستخدم. أي فرق يحتاج سبباً؛ الإقرار قابل للطباعة.

> كل فرع ZATCA يحتاج تسجيل جهاز خاص به (CSID)؛ لا تشارك الشهادة بين الفروع.
> لا تعرّض المنفذ 3000 للإنترنت العام مباشرة.

## لا يوجد نشر سحابي مطلوب

المنصة تعمل محليًا بالكامل، مجانًا 100%، عبر `scripts\start-miyaar.cmd`.
لا يوجد remote ولا دفع ولا استضافة مدفوعة. أي نشر عام مؤجل حتى إتمام مراجعة
[SECURITY.md](./SECURITY.md) وحل فجوة XAdES-BES/C14N والتحقق مع ZATCA sandbox.

## حسابات المستخدمين

لا توجد كلمة مرور افتراضية في الـ seed. يجب ضبط `SEED_ADMIN_PASSWORD` قبل التشغيل.
حسابات العرض القديمة `@zatca-pos.local` عُطِّلت محليًا عدا حساب مدير واحد تم تدوير كلمة مروره في `.env`.
الأدوار المعتمدة 25 دوراً (مندوب، بائع، مدير مبيعات، مشرف مبيعات، مدير تنفيذي، وغيرها) مُعرَّفة في `src/lib/roles.ts`؛ أنشئ المستخدمين من `/users` واضبط صلاحيات كل دور من `/permissions`. لا تُشارك كلمة المرور في الوثائق أو شاشة الدخول.

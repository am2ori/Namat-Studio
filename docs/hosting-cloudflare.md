# الاستضافة الدائمة على Cloudflare Pages

الهدف: رابط ثابت (HTTPS) للنسخة الويب/PWA من ستوديو نمط، يتحدّث وحده مع كل رفع على الفرع، ويعمل بدون إنترنت بعد أول فتح.
لا يحتاج المشروع إلى أي وظيفة خادم: كل شيء ملفات ثابتة، وملفات المستخدم لا تغادر جهازه.

## ما الذي جُهّز في المستودع

| الملف | الغرض |
| --- | --- |
| `public/_headers` | ترويسات الأمان (`CSP` صارمة، `X-Frame-Options`، `nosniff`…) وسياسة الكاش. تقرؤها Cloudflare تلقائياً. |
| `.nvmrc` (`22`) | إصدار Node للبناء. |
| `npm run build` | يبني إلى `dist/` ويولّد `sw.js` و`version.json`. |
| `tests/unit/hostingHeaders.test.ts` | يفشل إن انكسر شكل `_headers` أو اختلفت سياسة `CSP` عن التي يكتبها البناء في `index.html`. |

سياسة الكاش في `_headers`: `sw.js` و`version.json` بلا كاش أبداً (هما اللذان يكشفان وجود تحديث)، وملفات `assets/*` ذات الأسماء المختومة تُحفظ سنة،
وأي ملف آخر (ومنه `index.html`) تعيد Cloudflare التحقق منه عند كل زيارة.

## الإعداد (مرة واحدة، من لوحة Cloudflare)

1. **Workers & Pages** ← **Create** ← **Pages** ← **Connect to Git** ← اختر المستودع `am2ori/Namat-Studio`.
2. **Production branch:** `claude/busy-bell-kwfqwb` (بعد دمجه في `main` غيّرها إلى `main`).
3. **Build settings:**
   - Framework preset: `None`
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Root directory: (اتركه فارغاً)
4. **Environment variables (Production و Preview):** `NODE_VERSION = 22`
5. **Save and Deploy.** أول بناء يستغرق دقيقة إلى دقيقتين، والرابط يكون `https://<اسم-المشروع>.pages.dev`.

بعد ذلك كل `git push` على الفرع الإنتاجي ينشر تلقائياً. الفروع الأخرى تأخذ رابط معاينة منفصلاً (`<الفرع>.<اسم-المشروع>.pages.dev`).

### نطاق فرعي خاص بك

**Custom domains** ← **Set up a custom domain** ← اكتب مثلاً `pdf.example.com`. إن كان النطاق على Cloudflare تُنشأ سجلات DNS وحدها،
وإن كان عند مزوّد آخر فأضف عنده سجل `CNAME` من `pdf` إلى `<اسم-المشروع>.pages.dev`. شهادة HTTPS تصدر تلقائياً.

## ملاحظات مهمة

- **Web Analytics:** إن فعّلتها Cloudflare للمشروع فستحقن سكربتاً خارجياً تمنعه سياسة `CSP` عمداً (تظهر رسالة في الـ console فقط). الأفضل تركها معطّلة: التطبيق لا يرسل أي بيانات.
- **Rocket Loader / Auto Minify:** اتركها معطّلة؛ تعيد كتابة السكربتات وقد تكسر الـ Service Worker.
- **المسارات:** التطبيق صفحة واحدة، ولا حاجة لملف `_redirects`. أي مسار غير موجود يعيد `index.html`.
- **التحديث لدى المستخدمين:** النسخة الجديدة تُنزَّل في الخلفية وتظهر للمستخدم رسالة «حدّث الآن» (انظر `docs/architecture.md`)، فلا حاجة لتفريغ كاش.
- **الرجوع لنسخة سابقة:** من **Deployments** اختر النشر القديم ← **Rollback to this deployment**.

## نشر يدوي بدون ربط Git (اختياري)

```bash
npm ci && npm run build
npx wrangler pages deploy dist --project-name <اسم-المشروع> --branch claude/busy-bell-kwfqwb
```

يحتاج تسجيل دخول `wrangler login` من جهازك (أو متغيرَي `CLOUDFLARE_API_TOKEN` و`CLOUDFLARE_ACCOUNT_ID`). لا تضع أي رمز في المستودع.

## كيف تتحقق بعد النشر

1. افتح الرابط وارفع ملف PDF، ثم أوقف الإنترنت وأعد تحميل الصفحة: يجب أن يعمل التطبيق.
2. `curl -sI https://<الرابط>/` يجب أن يُظهر `content-security-policy` و`x-frame-options: DENY`.
3. `curl -sI https://<الرابط>/sw.js` يجب أن يُظهر `cache-control: no-cache, no-store, must-revalidate`.

## ما تحقّق منه المطوّر محلياً

شُغّل `wrangler pages dev dist` (محاكي Pages الرسمي): قرأ 5 قواعد صحيحة من `_headers`، وظهرت الترويسات الصحيحة على `/` و`/sw.js` و`/version.json` و`/manifest.json` و`/assets/*`،
وأي مسار مجهول أعاد `index.html`. أما النشر الفعلي على حسابك فيحتاج منك الخطوات أعلاه (الربط بالمستودع من جهتك).

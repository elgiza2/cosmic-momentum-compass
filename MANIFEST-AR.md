# إصلاح عيوب الوكلاء الخارجيين — إعادة بناء على main الحالي (v2)

27 ديسمبر 2026. هذه الحزمة **باتش** (`external-qa-fix.patch`) يُطبَّق على
main الحالي (آخر HEAD معروف: `cb94aa7` — More/Create menus)، وليست
ملفات كاملة تُستخرج فوق main.

## لماذا باتش وليس ملفات كاملة
الحزمة الأولى (`ceyo-external-qa-fix-dec27.zip`) ملفات كاملة مبنية على
شجرة 24 ديسمبر؛ استخراجها فوق main الحالي قد يمسح الكابتشا ورسائل OTP
الموجودة على main. **لا تستخرج v1 فوق main.**
الباتش هنا يحمل فقط هانكس الإصلاح التسعة ملفات، ولا يحذف أي سطر فيه
captcha/turnstile/OTP (تم التحقق آليًا: صفر سطور محذوفة من هذا النوع)،
فيبقى ما على main من كابتشا ورسائل OTP كما هو.

## ما يصلحه (نفس v1)
1. Start: تنقيل النافذة الكاملة لروابط ceyo.si مع utm_*/ref/gclid/fbclid،
   وروابط #pricing تتمرر داخل الصفحة و/#pricing يصل لقسم الأسعار.
2. Onboarding Group privacy: وصف/تعليمات/look غير فارغة، حفظ تفضيل
   المجموعات best-effort، التحقق من onboarding_completed فقط.
3. هيدر الموبايل: Pricing وStart ظاهران على الهاتف، hero-crew يلتف.
4. بانر الكوكيز يحجز مساحة تمرير فلا يغطي زر Continue.
5. إيميل example/disposable: رفض واضح وترجمة أخطاء 500 العامة.
6. عنوان التسجيل Create account، وWelcome back لخطوة كلمة السر فقط.

## الملفات المعدّلة (9 فقط)
- src/components/landing/CeyoLanding.tsx
- src/components/landing/ceyo-landing.html
- src/components/landing/buildLanding.test.ts
- src/pages/onboarding/OnboardingPage.tsx
- src/pages/auth/AuthPage.tsx
- src/components/auth/DesktopAuth.tsx
- src/lib/authI18n.ts
- src/lib/authI18n.test.ts
- src/components/common/CookieConsentBanner.tsx

## تطبيق وتحقق (على main الحالي)
1. قبل التطبيق: عدّ أسطر الكابتشا/OTP في الملفات التسعة
   (`grep -ci -E 'captcha|turnstile|otp'` لكل ملف) وسجّلها.
2. طبّق: `git apply external-qa-fix.patch`
   (إن رفض بسبب انحراف سياق: `git apply --3way external-qa-fix.patch`
   وحلّ أي تعارض يدويًا مع إبقاء كود الكابتشا/OTP من main).
3. بعد التطبيق: أعد عدّ الكابتشا/OTP — يجب أن يساوي ما قبل التطبيق تمامًا.
4. `git diff --stat` = 9 ملفات فقط أعلاه، ولا مساس بأسعار/تكاملات.
5. اختبارات: buildLanding + authI18n + CookieConsentBanner
   (كانت 57/57 على شجرة الأساس في v1) و`tsc --noEmit`.
6. PR ثم Deploy main من اللين الرئيسي، ثم تحقق حي وإعادة وكلاء QA.
   لا ادعاء إصلاح حي قبل ذلك.

## تحقق محلي تم هنا
- الباتش يُطبَّق نظيفًا على نسخة ملفات الأساس ويعيد إنتاج ملفات v1 حرفيًا
  (`diff -r` فارغ).
- صفر سطور محذوفة تحتوي captcha/turnstile/OTP.
- لم أستطع قراءة نص ملفات src على main الحالي محليًا: النسخة المستنسخة
  فشلت في فحص مخاطر تنفيذ، فممنوع تشغيل git/اختبارات داخلها؛ لذلك
  التطبيق والعدّ قبل/بعد يجب أن يتمّا على main عند النشر.

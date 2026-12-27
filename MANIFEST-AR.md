# إصلاح عيوب الوكلاء الخارجيين — 27 ديسمبر 2026

القاعدة: شجرة 24 ديسمبر (merge-publish-tree) مطابقة لحالة الرجوع،
قبل كوميتات التكاملات (لا تمس أي ملف منها). النشر من اللين الرئيسي فقط،
ولا ادعاء إصلاح حي قبل تحقق حي + إعادة تشغيل وكلاء QA.

## ما أُصلح
1. زر Start: كان ينقّل إطار اللاندنج نفسه إلى web.ceyo.si/welcome
   (إطار محظور، UTM ضائع). الآن كل روابط نطاقات ceyo.si تنقّل النافذة
   الكاملة وتحمل utm_*/ref/gclid/fbclid. روابط #pricing تتمرر داخل
   الصفحة، و/#pricing عند التحميل يصل لقسم الأسعار.
2. Onboarding (Group privacy): وصف/تعليمات/look غير فارغة لروبوت
   complete_onboarding (الفارغ قد يكسر قيود صف البوت)، حفظ تفضيل
   المجموعات best-effort لا يحبس الدخول، التحقق من onboarding_completed
   فقط (لا مطابقة اسم صارمة)، ومحاولة سابقة مكتملة خادميًا تدخل مباشرة.
3. هيدر الموبايل: Pricing وزر Start ظاهران على الهاتف (كانا مخفيين
   تحت 900/520px). hero-crew يلتف ولا يُقص من اليمين.
4. بانر الكوكيز يحجز مساحة تمرير أسفل الصفحة بقدر ارتفاعه، فلا يغطي
   زر Continue في التسجيل على الهاتف.
5. إيميل example/disposable: رفض واضح قبل الفحص، وترجمة أخطاء
   Supabase العامة (500/Something went wrong) لرسالة مفهومة بالإنجليزية
   والعربية بدل الخطأ العام.
6. عنوان التسجيل: Create account عند دخول signup، وWelcome back فقط
   لخطوة كلمة سر حساب موجود (ديسكتوب وموبايل).

## الملفات (9)
- src/components/landing/CeyoLanding.tsx
- src/components/landing/ceyo-landing.html
- src/components/landing/buildLanding.test.ts
- src/pages/onboarding/OnboardingPage.tsx
- src/pages/auth/AuthPage.tsx
- src/components/auth/DesktopAuth.tsx
- src/lib/authI18n.ts
- src/lib/authI18n.test.ts
- src/components/common/CookieConsentBanner.tsx

## تحقق محلي
- vitest: buildLanding + authI18n + CookieConsentBanner = 57/57.
- tsc --noEmit: بلا أخطاء مخرجة.
- لم يُتحقق حيًا بعد: تسجيل جديد كامل حتى التطبيق، Start من ceyo.si
  مع UTM، هيدر 390px، إعادة تشغيل Autonomy/Klarent.

## نشر
استخراج الحزمة على main الحالي (بعد الرجوع + التكاملات)، مراجعة diff
= 9 ملفات فقط، PR، Deploy main، ثم تحقق حي وإعادة وكلاء QA.
لا دفع ولا حذف ولا تغيير أسعار/تكاملات.

# Ceyo — حزمة إصلاح أسطح الثقة — 24 ديسمبر 2026

**الحالة: جاهزة ومختبرة محليًا، مش منشورة، ومفيش دفع/صرف.** النشر خطوة منفصلة
بموافقة حمزة. الأسعار في أي نص هنا هي المعتمدة بس: سلم $1/$2/$6 ثم
$20/$60/$120، ومصر 350/1050/2100، وfrontdesk ‏$499 + ‏$249/شهر. مفيش أرقام
توكنز ولا ادعاءات غير مثبتة اتضافت.

فحص حي 24 ديسمبر (curl، قراءة بس): `booking.ceyo.si` ‏Empty reply (واقع)،
`frontdesk.ceyo.si/` ‏200 و`/privacy` ‏404، `shodi.ceyo.si/` ‏200،
`ceyo.si/about` و`/docs` ‏200، `ceyo.si/refund` ‏500.

## اللي في الحزمة

### 1) `ceyo/` — overlay على ريبو Ceyo (نفس نمط rootfix بتاع legal)
- `src/pages/company/CompanyRoute.tsx` — شال `ClientOnly`+`SpaMount`؛ الصفحة
  الثابتة هي الصفحة (نص ثابت + canonical/OG زي ما هما في `companyHead`).
  الصفحات: about/research/advisors/news/contact، كل اللينكات plain anchors.
- `src/pages/docs/DocsRoute.tsx` — نفس الإصلاح؛ `docsHead` زي ما هو
  (canonical لكل صفحة، unknown slug ‏noindex + canonical لـ`/docs`).
- `src/pages/docs/StaticDocsDoc.tsx` — تعليق بس اتصحح (كان بيقول الـapp
  بياخد مكانها؛ دلوقتي موثق إن الثابتة هي الصفحة).
- `src/pages/legal/LegalRoute.tsx` — نسخة مطابقة لـrootfix (اتصلح هناك خلاص)؛
  محطوطة عشان الـoverlay لو اتطبق لوحده ما يرجّعش /refund لورا.
- اختبارات regression جديدة: `CompanyRoute.test.tsx` (10) و
  `DocsRoute.test.tsx` (19) — mock بيوقع أي import لـ`spaMount`، وبيتحققوا من
  h1 واحد، لينكات عادية، canonical/og:url على ceyo.si، ومفيش شاشة خطأ.
  ليه: نفس نمط SpaMount هو اللي وقّع /refund لما الـapp فشل يبوت.

اتطبق واتختبر على `~/workspace/ceyo-livekit-worktree`:
`vitest` مركز ‏**39/39** (CompanyRoute 10 + CompanyPages 7 + DocsRoute 19 +
catalogue 3)، وeslint نضيف على الملفات الجديدة/المعدلة (prettier قديم في
DocsRoute/StaticDocsDoc بره تعديلي ما اتلمسش). tsc الكامل يتشغل وقت النشر.

### 2) `frontdesk/` — موقع static كامل جاهز للنشر على مشروع frontdesk الحالي
من `ceyo-all-fixes-dec24/frontdesk` + تكملة: دمجت OG/Twitter/JSON-LD من
`head-snippet.html` جوه `index.html` (كان snippet منفصل؛ اتشال من الحزمة عشان
ما يتطبقش مرتين)، وضفت OG لـprivacy/terms، وضفت /privacy و/terms للـsitemap.
المحتوى: index (canonical+favicon+روابط Privacy/Terms في الفوتر)،
`privacy/` و`terms/` (معلّمين demo، $499+$249، hello@ceyo.si)،
favicon.ico/png، robots.txt، sitemap.xml (3 URLs).
تحقق محلي: سيرفر static رجّع 200 لـ`/ /privacy/ /terms/ /favicon.ico
/favicon.png /robots.txt /sitemap.xml`؛ كل صفحة h1 واحد + canonical + OG.
ملحوظة: README القديم جوه frontdesk بيوصف الحالة قبل دمج الـOG — الملف ده هو المرجع.

### 3) `shodi/` — إصلاح H1 الثابت
`index.html` = الحي + fallback ثابت `<h1>Hi. I'm Shodi.</h1>` جوه #app
(الـJS بيستبدله عند البوت؛ التدفق المسجل ما بيتغيرش). تحقق: h1 واحد بره
`<script>` + canonical + OG موجودين. **تحذير من README شودى:** ما تنشرش
الملف ده فوق لاندنج الـ15 قسم المجدولة؛ طبّق نفس بلوك الـfallback على مصدرها
لو هي اللي هتطلع على shodi.ceyo.si، وs.ceyo.si يفضل للـapp.

### 4) `booking/RECOMMENDATION.md` — قرار، مش كود
التوصية: حذف سجل DNS بتاع booking (أبسط، صفر لينكات حية، قابل للتراجع).
خطوات الداشبورد والتحقق مكتوبة هناك. ما اتنفذش حاجه.

## ترتيب النشر المقترح (بعد موافقة حمزة، من غير دفع)
1. **Ceyo:** طبّق `ceyo/` overlay فوق أحدث main (قارن diff الأول، ما ترجّعش
   كود أحدث — خصوصًا لو rootfix/all-fixes اتنشروا قبله)، انشر مرة واحدة على
   Vercel المخصص (hello-95395439، مش Lovable)، شغّل tsc الكامل وقتها.
2. **frontdesk:** انشر فولدر `frontdesk/` على مشروع Vercel اللي بيخدم
   frontdesk.ceyo.si (اسم المشروع محتاج تأكيد داشبورد).
3. **shodi:** انشر `shodi/index.html` على مشروع shodi.ceyo.si — أو طبّق
   الـfallback على لاندنج الـ15 قسم لو هي اللي طالعة (قرار/توقيت مفتوح).
4. **booking:** قرار حمزة ثم خطوة Cloudflare DNS في `booking/RECOMMENDATION.md`.

## تحقق حي بعد النشر
- `ceyo.si/about /research /advisors /news /contact /docs` + صفحة docs فرعية:
  200، النص ظاهر في HTML الخام، canonical صح، ومفيش شاشة خطأ حتى لو الـapp واقع.
- `ceyo.si/refund` 200 بنص السياسة (لو rootfix لسه ما اتنشرش، الـoverlay ده بيغطيه).
- `frontdesk.ceyo.si/privacy /terms /favicon.ico /robots.txt /sitemap.xml` كلها 200.
- `shodi.ceyo.si` HTML الخام فيه h1 واحد.
- بعد قرار booking: `dig +short booking.ceyo.si` حسب القرار.

## قرارات مفتوحة لحمزة
1. booking: حذف DNS (المُوصى بيه) ولا ربط مشروع؟
2. shodi: الملف ده ولا لاندنج الـ15 قسم على shodi.ceyo.si؟
3. توقيت/موافقة النشر نفسه (الحزمة دي ما نشرت حاجه).

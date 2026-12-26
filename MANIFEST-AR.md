# حزمة المعاينة 100% — 26 ديسمبر
ملف المعاينة نفسه غير معدّل (md5 ab195a83ec11785886c963c90d8c6bc2)، وAuthPage غير ملموسة.
## اتعمل حقيقي
- Safe-area: الواجهة كانت مرفوعة تحت شريط الحالة في تطبيق الهاتف؛ الأب بيقيس inset الحقيقي (native حد أدنى 28px) والجسر بينزّل كل الهيدرز وزر الصوت.
- كل الصفحات القديمة لهيكل المعاينة: /computer و/onboarding و/settings/* (بشاشة القسم الصح) وapps/library/whatsapp؛ الفولباك الحقيقي بس التسجيل/الدفع (plans/gift ?real=1) وحذف الحساب للأمان.
- Passkeys: WebAuthn حقيقي في الإطار الأب، السجل في user_settings، والمسح بيطلبها لو موجودة.
- Texting: الرقم بيتحفظ profiles.phone_e164 (مكالمات البوتات)؛ SMS/RCS وبريد البوت: رسالة صريحة غير متاح، بدون محاكاة.
- Auto-review والقواعد وauto-topup: بتتحفظ في user_settings؛ الأفعال الحساسة لسه بتطلب موافقة، ومفيش خصم لحد ما الكريديت يطلق.
- Usage: نسبة حقيقية من getUsageStatus بدل 77% الوهمية؛ Balance $0 حقيقي، Buy credits لصفحة الدفع.
- Computer reset: تصفير جلسات المتصفح؛ Erase: حذف agent_browser_contexts + agent_documents + إلغاء الكمبيوترات المقترنة، بعدد حقيقي.
- Devices: قائمة جلسات حقيقية my_device_sessions، sign out others حقيقي، الحالي بيسجل خروج.
- Voice: End بيقفل المكالمة الحقيقية وMute بيكتم الميك الحقيقي (CallScreen listeners).
- Connect/disconnect تطبيقات من المعاينة عبر integrationConnect/Disconnect، vault add، memory import، feedback، referral link.
## تحقق
tsc نظيف، vitest 16/16 (preview+routes)، bun run build نجح. مش منشور حي لسه — النشر والتحقق الحي على app.ceyo.si بعد الحزمة.
## باقي بصراحة
SMS/RCS وبريد البوت محتاجين مزوّد؛ شحن الكريديت/الخصم التلقائي محتاج منتج كريديت؛ sign-out لجهاز واحد غير الحالي غير متاح من Supabase (بيخرج الكل غير الحالي)؛ قواعد auto-review محفوظة والأفعال الحساسة بتطلب موافقة دايمًا.

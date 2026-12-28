import type { Slug } from './settings-menu';

/**
 * Words people look for that the name and the line of a page do not hold, in both languages. They are searched and
 * never shown.
 */
export const alsoCalled: Partial<Record<Slug, string>> = {
  you: 'language dark light theme password two-step authenticator 2fa sign out sessions لغة مظهر داكن فاتح كلمة المرور خطوتين مصادقة خروج',
  device: 'push notification install app phone quiet hours إشعار إشعارات تثبيت تطبيق هاتف جوال ساعات الهدوء',
  overview: 'status checklist missing start حالة قائمة ناقص بداية',
  workspace: 'company name sender currency time zone timezone شركة اسم المرسل عملة توقيت',
  alerts: 'trouble problem broken outage عطل مشكلة توقف',
  look: 'brand logo color colour theme هوية علامة شعار لون',
  address: 'domain dns subdomain url website نطاق دومين رابط موقع',
  catalogue:
    'products services items price stock sku csv import inventory منتجات خدمات أسعار مخزون كمية استيراد',
  attributes: 'size colour matching fit variant مقاس لون مطابقة ملاءمة',
  stages: 'pipeline funnel steps deal خط البيع قمع مراحل صفقة',
  cases: 'complaint ticket support problem شكوى تذكرة مشكلة دعم',
  fields: 'custom profile import customers csv بيانات مخصصة استيراد عملاء',
  labels: 'tags colour وسوم وسم علامات لون',
  rates: 'currency dollar conversion usd عملة دولار تحويل',
  team: 'invite staff users password role permission remove admin manager agent دعوة موظف مستخدم دور صلاحية مدير حذف',
  teams: 'groups department مجموعات قسم',
  sharing:
    'routing rotation assign limit capacity away closed hours reply busy توزيع إسناد حد دور مشغول خارج الدوام',
  targets: 'goals commission bonus quota أهداف عمولة مكافأة حصة',
  quality: 'review rules score check مراجعة قواعد تقييم جودة',
  hours: 'holiday weekend escalation response time sla opening عطلة إجازة دوام تصعيد وقت الرد مواعيد',
  shifts: 'attendance break clock حضور انصراف استراحة دوام',
  channels:
    'whatsapp messenger instagram email facebook connect واتساب ماسنجر انستقرام إنستغرام بريد فيسبوك توصيل',
  replies: 'templates shortcuts canned قوالب اختصارات رد جاهز',
  answers: 'knowledge faq facts معرفة أسئلة شائعة معلومات',
  links: 'url pages رابط روابط صفحات',
  library: 'images media photos files صور وسائط ملفات',
  comments: 'facebook instagram public posts فيسبوك إنستغرام منشورات',
  followups: 'automation sequence silent أتمتة تسلسل متابعة',
  reminders: 'renewal birthday expiry date تجديد ميلاد انتهاء موعد',
  broadcasts: 'campaign bulk mass newsletter حملة جماعي نشرة',
  history: 'outreach log sent سجل مرسل',
  costs: 'price spend message meta سعر إنفاق رسالة ميتا',
  invoices: 'bill meta reconcile فاتورة ميتا مطابقة',
  agent: 'bot chatbot automatic assistant بوت روبوت آلي مساعد',
  'agent-tests': 'try simulate bot تجربة محاكاة بوت',
  connections: 'website shop api payment stripe webhook integration موقع متجر دفع ربط تكامل',
  'ad-accounts': 'meta facebook google ads spend campaigns إعلانات ميتا فيسبوك جوجل حملات',
  conversions: 'pixel capi purchase event بكسل تحويلات شراء حدث',
  ai: 'openai model key assistant نموذج مفتاح مساعد ذكاء',
  accuracy: 'edits drafts score تعديلات مسودات دقة',
  developers: 'api key webhook token برمجة مفتاح ويب هوك مطور',
  plan: 'billing subscription payment upgrade trial vat invoice اشتراك فوترة دفع ترقية تجربة ضريبة',
  support: 'help access consent مساعدة إذن دخول',
  activity: 'audit log changes تدقيق سجل تغييرات',
  views: 'audit privacy opened خصوصية اطلاع',
  data: 'export backup download delete close privacy تصدير نسخة تنزيل حذف إغلاق خصوصية',
};

// ضع هنا بيانات مشروعك من Supabase: Project Settings ← API
// المفتاح المسموح هنا هو anon (العام) فقط. لا تضع service_role أبداً في الواجهة.
window.APP_CONFIG = {
  SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co',
  SUPABASE_ANON_KEY: 'YOUR-ANON-PUBLIC-KEY',
  // مفتاح VAPID العام لإشعارات الخلفية (الخاص يوضع في أسرار الـ Edge Function فقط). اتركه كما هو لتعطيل التنبيهات.
  VAPID_PUBLIC_KEY: 'YOUR-VAPID-PUBLIC-KEY'
};

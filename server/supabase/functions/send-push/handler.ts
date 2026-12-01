// منطق الإرسال: معزول عن Deno ليُختبر في Node
export interface PushDeps {
  webpush: {
    setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
    sendNotification(sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string, opts?: Record<string, unknown>): Promise<unknown>;
  };
  // deno-lint-ignore no-explicit-any
  supabase: any;
  env: (key: string) => string | undefined;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function handle(req: Request, d: PushDeps): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const secret = d.env('WEBHOOK_SECRET') || '';
  if (!secret || !safeEqual(req.headers.get('x-webhook-secret') || '', secret)) return json({ error: 'forbidden' }, 403);

  let p: { user_ids?: unknown; title?: unknown; body?: unknown; url?: unknown; tag?: unknown };
  try { p = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const ids = Array.isArray(p.user_ids) ? p.user_ids.filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
  if (!ids.length || typeof p.title !== 'string' || !p.title) return json({ error: 'bad_payload' }, 400);

  const pub = d.env('VAPID_PUBLIC_KEY'), priv = d.env('VAPID_PRIVATE_KEY');
  if (!pub || !priv) return json({ error: 'vapid_not_configured' }, 500);
  d.webpush.setVapidDetails(d.env('VAPID_SUBJECT') || 'mailto:admin@example.com', pub, priv);

  const { data: subs, error } = await d.supabase.from('push_subscriptions').select('id,endpoint,p256dh,auth').in('user_id', ids);
  if (error) return json({ error: 'db_error' }, 500);

  const payload = JSON.stringify({ title: p.title, body: typeof p.body === 'string' ? p.body : '', url: typeof p.url === 'string' ? p.url : './', tag: typeof p.tag === 'string' ? p.tag : undefined });
  let sent = 0, failed = 0; const gone: string[] = [];
  await Promise.all((subs || []).map(async (s: { id: string; endpoint: string; p256dh: string; auth: string }) => {
    try {
      await d.webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: 'high' });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) gone.push(s.id); else failed++;
    }
  }));
  if (gone.length) await d.supabase.from('push_subscriptions').delete().in('id', gone);
  return json({ sent, failed, removed: gone.length });
}

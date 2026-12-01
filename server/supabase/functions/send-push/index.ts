// Supabase Edge Function: send-push. تُستدعى من مشغّل قاعدة البيانات فقط (سر مشترك في الترويسة).
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { handle } from './handler.ts';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
Deno.serve((req: Request) => handle(req, { webpush, supabase, env: (k: string) => Deno.env.get(k) }));

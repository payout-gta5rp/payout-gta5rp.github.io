import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Облачный режим включается, если при сборке заданы адрес проекта Supabase и публичный ключ.
 * Без них приложение работает локально — данные в браузере (режим разработки и запасной вариант).
 * Публичный (anon/publishable) ключ безопасно держать в коде сайта: доступ к данным закрыт правилами RLS.
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const cloudEnabled = !!(url && key);

export const supabase: SupabaseClient | null = cloudEnabled
  ? createClient(url!, key!, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
    })
  : null;

export function sb(): SupabaseClient {
  if (!supabase) throw new Error("Облачный режим не настроен");
  return supabase;
}

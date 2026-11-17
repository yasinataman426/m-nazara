
import { createClient } from '@supabase/supabase-js';
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    'Supabase URL or Anon Key is missing! Please configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    // Custom lock override to bypass Web Locks API (navigator.locks) deadlock in Chromium browsers
    lock: async (_name, _acquireTimeout, fn) => {
      return await fn();
    },
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  }
});


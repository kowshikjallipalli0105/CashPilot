import { createBrowserClient } from "@supabase/ssr";
import { getSupabaseConfig } from "./env";
import {
  createLocalPreviewClient,
  isLocalPreviewEnabled,
} from "./local-preview";

let browserClient: ReturnType<typeof createBrowserClient> | null = null;
let previewClient: ReturnType<typeof createLocalPreviewClient> | null = null;

export function createSupabaseBrowserClient(): ReturnType<typeof createBrowserClient> {
  const { url, anonKey, isConfigured } = getSupabaseConfig();
  if (!isConfigured) {
    if (isLocalPreviewEnabled()) {
      if (!previewClient) {
        previewClient = createLocalPreviewClient();
      }
      return previewClient as unknown as ReturnType<typeof createBrowserClient>;
    }
    throw new Error(
      "Supabase environment variables are not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local."
    );
  }
  if (!browserClient) {
    browserClient = createBrowserClient(url, anonKey);
  }
  return browserClient;
}

import { createClient } from "@supabase/supabase-js";

export function createSupabaseClient() {
    const supabaseUrl = process.env.SUPABASE_URL ?? "https://wmsaoekjuupgnpmdfsme.supabase.co";
    const serviceRoleKey = process.env.SUPABASE_API_SECRET;

    if (!serviceRoleKey) {
        throw new Error("SUPABASE_API_SECRET is missing");
    }

    return createClient(supabaseUrl, serviceRoleKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false,
        },
    });
}


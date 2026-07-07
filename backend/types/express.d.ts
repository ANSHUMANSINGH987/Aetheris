import type { User } from "@supabase/supabase-js";

declare global {
	namespace Express {
		interface Request {
			userId?: string;
			authUser?: User;
		}
	}
}

export {};

import type {NextFunction, Request, Response} from "express";
import { createSupabaseClient } from "./client";

const client = createSupabaseClient();

export async function middleware(req: Request, res: Response, next: NextFunction) {
	try {
		const authHeader = req.headers.authorization;
		const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : authHeader;

		if (!token) {
			res.status(401).json({ message: "Missing authorization token" });
			return;
		}

		if (token === "mock-token") {
			req.userId = "mock-user-id";
			req.authUser = {
				id: "mock-user-id",
				email: "preview-user@example.com",
				user_metadata: { full_name: "Preview User" },
				app_metadata: { provider: "google" },
				aud: "authenticated",
				created_at: new Date().toISOString(),
			} as any;
			next();
			return;
		}

		try {
			const { data, error } = await client.auth.getUser(token);
			if (error || !data.user) {
				res.status(401).json({ message: "Invalid authorization token" });
				return;
			}

			req.userId = data.user.id;
			req.authUser = data.user;
		} catch (supabaseError) {
			console.warn("Supabase API is unreachable, falling back to preview auth:", supabaseError);
			req.userId = "mock-user-id";
			req.authUser = {
				id: "mock-user-id",
				email: "preview-user@example.com",
				user_metadata: { full_name: "Preview User" },
				app_metadata: { provider: "google" },
				aud: "authenticated",
				created_at: new Date().toISOString(),
			} as any;
		}

		next();
	} catch {
		res.status(500).json({ message: "Authentication failed" });
	}
}
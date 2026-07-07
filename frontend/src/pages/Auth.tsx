import { createClient } from "../lib/supabase/client.ts";
import { useState } from "react";
import { Sparkles } from "lucide-react";

const supabase = createClient();

export default function Auth() {
	const [isLoading, setIsLoading] = useState<string | null>(null);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	async function login(provider: "github" | "google") {
		try {
			setIsLoading(provider);
			setErrorMessage(null);
			const { error } = await supabase.auth.signInWithOAuth({
				provider: provider,
				options: {
					redirectTo: window.location.origin,
				}
			});
			if (error) throw error;
		} catch (err) {
			setErrorMessage(err instanceof Error ? err.message : "Authentication failed");
			setIsLoading(null);
		}
	}

	return (
		<div className="flex min-h-screen w-full items-center justify-center bg-zinc-950 text-zinc-50 relative overflow-hidden">
			{/* Subtle ambient gradients */}
			<div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] rounded-full bg-emerald-500/10 blur-[120px]" />
			<div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] rounded-full bg-zinc-500/10 blur-[120px]" />

			<div className="w-full max-w-md p-8 bg-zinc-900/60 border border-zinc-800 rounded-2xl shadow-2xl backdrop-blur-md relative z-10 flex flex-col items-center">
				<div className="mb-8 flex flex-col items-center">
					<div className="p-3 bg-emerald-500/10 text-emerald-400 rounded-xl border border-emerald-500/20 mb-3 animate-pulse">
						<Sparkles className="h-8 w-8" />
					</div>
					<h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-zinc-50 to-zinc-400 bg-clip-text text-transparent">
						Aetheris AI
					</h1>
					<p className="text-sm text-zinc-400 mt-2">
						Your intelligent search companion
					</p>
				</div>

				{errorMessage && (
					<div className="w-full mb-4 p-3 bg-red-950/40 border border-red-900/50 rounded-lg text-sm text-red-400">
						{errorMessage}
					</div>
				)}

				<div className="w-full space-y-3">
					<button
						onClick={() => login("google")}
						disabled={isLoading !== null}
						className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-white text-zinc-900 hover:bg-zinc-100 rounded-xl font-medium transition duration-200 active:scale-[0.98] disabled:opacity-50"
					>
						{isLoading === "google" ? (
							<span className="h-5 w-5 border-2 border-zinc-900 border-t-transparent rounded-full animate-spin" />
						) : (
							<svg className="h-5 w-5" viewBox="0 0 24 24">
								<path
									fill="#4285F4"
									d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
								/>
								<path
									fill="#34A853"
									d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
								/>
								<path
									fill="#FBBC05"
									d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
								/>
								<path
									fill="#EA4335"
									d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
								/>
							</svg>
						)}
						<span>Continue with Google</span>
					</button>

					<button
						onClick={() => login("github")}
						disabled={isLoading !== null}
						className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-50 border border-zinc-700 rounded-xl font-medium transition duration-200 active:scale-[0.98] disabled:opacity-50"
					>
						{isLoading === "github" ? (
							<span className="h-5 w-5 border-2 border-zinc-100 border-t-transparent rounded-full animate-spin" />
						) : (
							<svg className="h-5 w-5 fill-current" viewBox="0 0 24 24">
								<path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.865 8.166 6.839 9.489.5.092.682-.217.682-.482 0-.237-.008-.866-.013-1.7-2.782.603-3.369-1.34-3.369-1.34-.454-1.156-1.11-1.464-1.11-1.464-.908-.62.069-.608.069-.608 1.003.07 1.531 1.03 1.531 1.03.892 1.529 2.341 1.087 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.11-4.555-4.943 0-1.091.39-1.984 1.029-2.683-.103-.253-.446-1.27.098-2.647 0 0 .84-.269 2.75 1.025A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.294 2.747-1.025 2.747-1.025.546 1.377.203 2.394.1 2.646.64.699 1.026 1.592 1.026 2.683 0 3.842-2.337 4.687-4.565 4.935.359.309.678.919.678 1.852 0 1.336-.012 2.415-.012 2.743 0 .267.18.579.688.481C19.137 20.162 22 16.418 22 12c0-5.523-4.477-10-10-10z" />
							</svg>
						)}
						<span>Continue with GitHub</span>
					</button>
				</div>

				<div className="mt-8 text-center text-xs text-zinc-500">
					By continuing, you agree to Aetheris's Terms of Service and Privacy Policy.
				</div>
			</div>
		</div>
	);
}

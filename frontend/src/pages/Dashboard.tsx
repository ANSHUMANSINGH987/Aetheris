import { createClient } from "@/lib/supabase/client";
import type { User } from "@supabase/supabase-js";
import { useEffect, useMemo, useState, useRef } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router";
import { BACKEND_URL } from "@/lib/config";
import {
	Search,
	Sparkles,
	Plus,
	MessageSquare,
	LogOut,
	ArrowRight,
	Compass,
	BookOpen,
	Globe,
	AlertCircle,
	Loader2,
	ChevronRight,
	Terminal
} from "lucide-react";

const supabase = createClient();

type ConversationListItem = {
	id: string;
	title: string | null;
	slug: string;
	lastMessage: string | null;
	updatedAt: string | null;
};

type ChatMessage = {
	id: number;
	content: string;
	role: "User" | "Assistant";
	createdAt: string;
};

type Source = {
	title?: string;
	url: string;
};

// XML Response Parser
function parseAiResponse(content: string) {
	let answer = "";
	let followUps: string[] = [];

	// Extract answer block
	const answerMatch = content.match(/<ANSWER>([\s\S]*?)(?:<\/ANSWER>|$)/i);
	if (answerMatch) {
		answer = answerMatch[1]?.trim() ?? "";
	} else {
		// Fallback if tags aren't present yet or model is typing them out
		answer = content.replace(/<\/?ANSWER>/gi, "").trim();
	}

	// Extract follow ups block
	const followUpsMatch = content.match(/<FOLLOW_UPS>([\s\S]*?)(?:<\/FOLLOW_UPS>|$)/i);
	if (followUpsMatch) {
		const questionsBlock = followUpsMatch[1] ?? "";
		const qMatches = Array.from(questionsBlock.matchAll(/<question>([\s\S]*?)<\/question>/gi));
		followUps = qMatches.map(m => m[1]?.trim() ?? "").filter(Boolean);
	}

	return { answer, followUps };
}

function getDomainName(urlStr: string): string {
	try {
		const url = new URL(urlStr);
		return url.hostname.replace("www.", "");
	} catch {
		return urlStr;
	}
}

export default function Dashboard() {
	const [user, setUser] = useState<User | null>(null);
	const [conversations, setConversations] = useState<ConversationListItem[]>([]);
	const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
	const [messages, setMessages] = useState<ChatMessage[]>([]);
	const [query, setQuery] = useState("");
	const [isAsking, setIsAsking] = useState(false);
	const [sources, setSources] = useState<Source[]>([]);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	
	const messagesEndRef = useRef<HTMLDivElement>(null);
	const navigate = useNavigate();

	const canAsk = useMemo(() => query.trim().length > 0 && !isAsking, [query, isAsking]);

	// Auto scroll to bottom of chat
	useEffect(() => {
		messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
	}, [messages]);

	async function getAuthHeader() {
		try {
			const { data: { session } } = await supabase.auth.getSession();
			if (!session?.access_token) {
				return "Bearer mock-token";
			}
			return `Bearer ${session.access_token}`;
		} catch {
			return "Bearer mock-token";
		}
	}

	async function loadConversations() {
		const authorization = await getAuthHeader();
		const response = await fetch(`${BACKEND_URL}/conversations`, {
			headers: { Authorization: authorization },
		});

		if (!response.ok) {
			throw new Error("Failed to load conversations");
		}

		const data = await response.json();
		setConversations(data.conversations ?? []);
	}

	async function loadConversation(conversationId: string) {
		const authorization = await getAuthHeader();
		const response = await fetch(`${BACKEND_URL}/conversation/${conversationId}`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Authorization: authorization,
			},
		});

		if (!response.ok) {
			throw new Error("Failed to load conversation messages");
		}

		const data = await response.json();
		setMessages(data.conversation?.messages ?? []);
		setActiveConversationId(conversationId);
		setSources([]);
	}

	useEffect(() => {
		async function getInfo() {
			try {
				const { data } = await supabase.auth.getUser();
				if (data?.user) {
					setUser(data.user);
					return;
				}
			} catch (error) {
				console.warn("Auth check failed, using mock profile:", error);
			}
			// Preview bypass user
			setUser({
				id: "mock-user-id",
				email: "preview-user@example.com",
				user_metadata: { full_name: "Preview User" },
				aud: "authenticated",
				created_at: new Date().toISOString(),
			} as any);
		}
		getInfo();
	}, []);

	useEffect(() => {
		if (!user) return;

		loadConversations().catch((error: unknown) => {
			setErrorMessage(error instanceof Error ? error.message : "Failed to load conversations");
		});
	}, [user]);

	async function submitQuery(queryText: string) {
		if (!queryText.trim() || isAsking) return;

		setIsAsking(true);
		setErrorMessage(null);
		setSources([]);

		const userPrompt = queryText.trim();
		setQuery("");
		
		// Optimistically add user message and blank assistant message
		setMessages((prev) => [
			...prev,
			{
				id: Date.now(),
				content: userPrompt,
				role: "User",
				createdAt: new Date().toISOString(),
			},
			{
				id: Date.now() + 1,
				content: "",
				role: "Assistant",
				createdAt: new Date().toISOString(),
			},
		]);

		try {
			const authorization = await getAuthHeader();
			const response = await fetch(`${BACKEND_URL}/Aetheris_ask`, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: authorization,
				},
				body: JSON.stringify({
					query: userPrompt,
					conversationId: activeConversationId ?? undefined,
				}),
			});

			if (!response.ok || !response.body) {
				throw new Error("Failed to stream answer");
			}

			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			let buffer = "";

			while (true) {
				const { value, done } = await reader.read();
				if (done) break;

				buffer += decoder.decode(value, { stream: true });
				let eventBoundary = buffer.indexOf("\n\n");

				while (eventBoundary !== -1) {
					const rawEvent = buffer.slice(0, eventBoundary);
					buffer = buffer.slice(eventBoundary + 2);

					const lines = rawEvent.split("\n");
					const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
					const dataLine = lines.find((line) => line.startsWith("data:"))?.slice(5).trim();

					if (event && dataLine) {
						const payload = JSON.parse(dataLine) as Record<string, unknown>;

						if (event === "chunk" && typeof payload.text === "string") {
							setMessages((prev) => {
								if (prev.length === 0) return prev;
								const next = [...prev];
								const last = next[next.length - 1];
								if (last && last.role === "Assistant") {
									next[next.length - 1] = {
										...last,
										content: last.content + payload.text,
									};
								}
								return next;
							});
						}

						if (event === "sources" && Array.isArray(payload)) {
							setSources(payload as Source[]);
						}

						if (event === "done" && typeof payload.conversationId === "string") {
							setActiveConversationId(payload.conversationId);
						}
					}
					eventBoundary = buffer.indexOf("\n\n");
				}
			}

			await loadConversations();
		} catch (error) {
			setErrorMessage(error instanceof Error ? error.message : "Failed to stream request");
		} finally {
			setIsAsking(false);
		}
	}

	async function askQuestion(e: FormEvent<HTMLFormElement>) {
		e.preventDefault();
		if (!canAsk) return;
		await submitQuery(query);
	}

	function startNewThread() {
		setActiveConversationId(null);
		setMessages([]);
		setSources([]);
		setQuery("");
		setErrorMessage(null);
	}

	const suggestions = [
		{ title: "Explain quantum computing", desc: "Keep it simple for a beginner", icon: Compass },
		{ title: "What is Tavily API?", desc: "Learn about the web search API", icon: Terminal },
		{ title: "How to use React 19?", desc: "Check out the newest React features", icon: BookOpen }
	];

	if (!user) {
		return (
			<div className="flex h-screen w-full items-center justify-center bg-zinc-950 text-zinc-50">
				<Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
			</div>
		);
	}

	return (
		<div className="flex h-screen w-full bg-zinc-950 text-zinc-100 overflow-hidden font-sans">
			{/* Left Sidebar */}
			<aside className="w-[280px] bg-zinc-900/60 border-r border-zinc-800 flex flex-col justify-between p-4 shrink-0">
				<div className="flex flex-col gap-4 overflow-hidden">
					{/* Logo */}
					<div className="flex items-center gap-2 px-2 py-1 select-none">
						<div className="p-1.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 rounded-lg">
							<Sparkles className="h-5 w-5" />
						</div>
						<span className="font-bold text-lg tracking-tight bg-gradient-to-r from-zinc-50 to-zinc-400 bg-clip-text text-transparent">
							Aetheris
						</span>
					</div>

					{/* New Chat Button */}
					<button
						onClick={startNewThread}
						className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-zinc-800 hover:bg-zinc-700/80 text-zinc-100 border border-zinc-700/60 rounded-xl font-medium transition duration-200 active:scale-[0.98] select-none text-sm cursor-pointer"
					>
						<Plus className="h-4 w-4" />
						<span>New Thread</span>
					</button>

					{/* Conversations List */}
					<div className="flex flex-col gap-2 overflow-y-auto pr-1 mt-2">
						<span className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider px-2 select-none">
							Search History
						</span>
						
						{conversations.length === 0 ? (
							<div className="text-xs text-zinc-500 text-center py-6 select-none italic">
								No history yet
							</div>
						) : (
							conversations.map((conv) => {
								const isActive = activeConversationId === conv.id;
								return (
									<button
										key={conv.id}
										onClick={() => {
											loadConversation(conv.id).catch((err: unknown) => {
												setErrorMessage(err instanceof Error ? err.message : "Failed to load thread");
											});
										}}
										className={`flex items-center gap-3 w-full rounded-xl p-2.5 text-left text-sm transition duration-150 select-none cursor-pointer border ${
											isActive 
												? "bg-zinc-800/80 border-zinc-700/80 text-emerald-400" 
												: "bg-transparent border-transparent hover:bg-zinc-800/40 text-zinc-400 hover:text-zinc-200"
										}`}
									>
										<MessageSquare className="h-4 w-4 shrink-0" />
										<div className="overflow-hidden truncate w-full">
											<div className="font-medium truncate text-xs">{conv.title || "Untitled Search"}</div>
											{conv.lastMessage && (
												<div className="text-[10px] opacity-75 truncate mt-0.5">{conv.lastMessage}</div>
											)}
										</div>
									</button>
								);
							})
						)}
					</div>
				</div>

				{/* User Profile Footer */}
				<div className="border-t border-zinc-800/80 pt-4 flex items-center justify-between select-none">
					<div className="overflow-hidden mr-2">
						<div className="text-xs font-semibold text-zinc-300 truncate">
							{user.user_metadata?.full_name || "Preview Mode"}
						</div>
						<div className="text-[10px] text-zinc-500 truncate">
							{user.email}
						</div>
					</div>
					<button
						onClick={async () => {
							await supabase.auth.signOut();
							setUser(null);
							setConversations([]);
							setMessages([]);
							navigate("/auth");
						}}
						className="p-1.5 bg-zinc-800/40 hover:bg-red-950/20 text-zinc-400 hover:text-red-400 border border-zinc-800 hover:border-red-900/30 rounded-lg transition duration-200 cursor-pointer"
						title="Sign out"
					>
						<LogOut className="h-4 w-4" />
					</button>
				</div>
			</aside>

			{/* Main Workspace */}
			<main className="flex-1 flex flex-col bg-zinc-950 overflow-hidden relative">
				{errorMessage && (
					<div className="absolute top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 p-3 bg-red-950/80 border border-red-900/50 rounded-xl text-sm text-red-300 shadow-lg backdrop-blur-md">
						<AlertCircle className="h-4 w-4" />
						<span>{errorMessage}</span>
						<button 
							onClick={() => setErrorMessage(null)} 
							className="ml-2 hover:text-white font-bold"
						>
							&times;
						</button>
					</div>
				)}

				{/* Chat list / Landing Area */}
				<div className="flex-1 overflow-y-auto p-6 md:p-12 flex flex-col">
					{messages.length === 0 ? (
						// Landing / New Search UX
						<div className="flex-1 flex flex-col items-center justify-center max-w-2xl mx-auto w-full mb-16 select-none">
							<div className="mb-6 flex flex-col items-center">
								<div className="p-4 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-2xl mb-4">
									<Sparkles className="h-10 w-10" />
								</div>
								<h2 className="text-4xl font-extrabold tracking-tight bg-gradient-to-r from-zinc-50 via-zinc-200 to-zinc-500 bg-clip-text text-transparent">
									Where knowledge begins
								</h2>
								<p className="text-sm text-zinc-500 mt-2">
									Ask any question to search the web in real-time
								</p>
							</div>

							{/* Landing Search Input */}
							<form onSubmit={askQuestion} className="w-full relative flex items-center mb-8">
								<Search className="absolute left-4 text-zinc-500 h-5 w-5 pointer-events-none" />
								<input
									value={query}
									onChange={(e) => setQuery(e.target.value)}
									placeholder="Ask anything..."
									disabled={isAsking}
									className="w-full pl-12 pr-16 py-4 bg-zinc-900/70 hover:bg-zinc-900 border border-zinc-800 focus:border-zinc-700/80 rounded-2xl outline-none shadow-2xl transition duration-150 text-zinc-100 placeholder-zinc-500 text-base"
								/>
								<button
									type="submit"
									disabled={!canAsk}
									className="absolute right-3 p-2 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 disabled:bg-zinc-800 disabled:text-zinc-600 rounded-xl transition duration-150 active:scale-[0.96] disabled:pointer-events-none flex items-center justify-center cursor-pointer"
								>
									{isAsking ? (
										<Loader2 className="h-5 w-5 animate-spin" />
									) : (
										<ArrowRight className="h-5 w-5" />
									)}
								</button>
							</form>

							{/* Landing Suggestions */}
							<div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full">
								{suggestions.map((sug, idx) => {
									const Icon = sug.icon;
									return (
										<button
											key={idx}
											onClick={() => submitQuery(sug.title)}
											className="p-4 bg-zinc-900/40 hover:bg-zinc-900/80 border border-zinc-800/80 rounded-xl text-left transition duration-200 cursor-pointer group hover:border-zinc-700/40"
										>
											<Icon className="h-5 w-5 text-emerald-400 mb-2 group-hover:scale-[1.05] transition duration-200" />
											<div className="font-semibold text-sm text-zinc-200">{sug.title}</div>
											<div className="text-xs text-zinc-500 mt-1">{sug.desc}</div>
										</button>
									);
								})}
							</div>
						</div>
					) : (
						// Conversations Thread List
						<div className="max-w-3xl mx-auto w-full flex-1 flex flex-col gap-6 pb-24 mt-4">
							{messages.map((message, idx) => {
								const isUser = message.role === "User";
								const isLast = idx === messages.length - 1;
								
								// If it is Assistant, parse XML output dynamically
								const { answer, followUps } = isUser 
									? { answer: message.content, followUps: [] } 
									: parseAiResponse(message.content);

								return (
									<div 
										key={message.id} 
										className={`flex flex-col gap-3 rounded-2xl p-4 border transition duration-150 ${
											isUser 
												? "bg-zinc-900/30 border-zinc-800/40 self-end max-w-[85%]" 
												: "bg-zinc-900/10 border-transparent self-start w-full"
										}`}
									>
										{/* Role Label */}
										<div className="flex items-center gap-2 select-none">
											{isUser ? (
												<div className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">
													User Question
												</div>
											) : (
												<div className="flex items-center gap-1.5">
													<div className="p-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-md">
														<Sparkles className="h-3 w-3" />
													</div>
													<span className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">
														Aetheris Search
													</span>
												</div>
											)}
										</div>

										{/* Display Sources (Only above active assistant messages, during search) */}
										{!isUser && isLast && sources.length > 0 && (
											<div className="flex flex-col gap-2 mt-1">
												<div className="flex items-center gap-1 text-[10px] font-bold text-zinc-500 uppercase tracking-wider select-none">
													<Globe className="h-3 w-3" />
													<span>Sources found</span>
												</div>
												<div className="flex flex-wrap gap-2">
													{sources.map((s, sIdx) => {
														const domain = getDomainName(s.url);
														return (
															<a
																key={sIdx}
																href={s.url}
																target="_blank"
																rel="noreferrer"
																className="flex items-center gap-2 py-1 px-2.5 bg-zinc-900 hover:bg-zinc-850 border border-zinc-800/80 rounded-lg text-xs text-zinc-300 font-medium transition duration-150 select-none cursor-pointer"
															>
																<img 
																	src={`https://www.google.com/s2/favicons?domain=${domain}&sz=64`}
																	alt=""
																	className="h-3.5 w-3.5 rounded shrink-0 bg-zinc-800"
																	onError={(e) => {
																		(e.target as HTMLElement).style.display = "none";
																	}}
																/>
																<span className="max-w-[120px] truncate">{s.title || domain}</span>
															</a>
														);
													})}
												</div>
											</div>
										)}

										{/* Content Body */}
										<div className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-200">
											{answer || (isAsking && isLast ? (
												<span className="flex items-center gap-2 text-zinc-500 select-none text-xs">
													<Loader2 className="h-3 w-3 animate-spin text-emerald-400" />
													<span>Searching web & reading context...</span>
												</span>
											) : (
												""
											))}
										</div>

										{/* Display Follow up questions dynamically if streaming is finished and follow-ups are extracted */}
										{!isUser && followUps.length > 0 && (
											<div className="flex flex-col gap-2 mt-4 pt-4 border-t border-zinc-900/50">
												<div className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider select-none">
													Suggested follow-ups
												</div>
												<div className="flex flex-col gap-2">
													{followUps.map((qText, qIdx) => (
														<button
															key={qIdx}
															onClick={() => submitQuery(qText)}
															disabled={isAsking}
															className="flex items-center justify-between text-left py-2 px-3 bg-zinc-900/50 hover:bg-zinc-900 border border-zinc-800/80 hover:border-zinc-700/60 rounded-xl text-xs text-zinc-300 transition duration-150 cursor-pointer disabled:pointer-events-none select-none group"
														>
															<span className="truncate pr-4 font-medium">{qText}</span>
															<ChevronRight className="h-3.5 w-3.5 text-zinc-500 group-hover:text-emerald-400 group-hover:translate-x-0.5 transition duration-150 shrink-0" />
														</button>
													))}
												</div>
											</div>
										)}
									</div>
								);
							})}
							<div ref={messagesEndRef} />
						</div>
					)}
				</div>

				{/* Floating Bottom Input (Only visible when conversation is active) */}
				{messages.length > 0 && (
					<div className="absolute bottom-0 left-0 right-0 p-4 md:p-6 bg-gradient-to-t from-zinc-950 via-zinc-950/95 to-transparent">
						<div className="max-w-3xl mx-auto w-full">
							<form onSubmit={askQuestion} className="relative flex items-center">
								<input
									value={query}
									onChange={(e) => setQuery(e.target.value)}
									placeholder="Ask a follow-up query..."
									disabled={isAsking}
									className="w-full pl-5 pr-14 py-3 bg-zinc-900 border border-zinc-800 focus:border-zinc-700/80 rounded-xl outline-none shadow-xl transition duration-150 text-zinc-100 placeholder-zinc-500 text-sm"
								/>
								<button
									type="submit"
									disabled={!canAsk}
									className="absolute right-2.5 p-1.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 disabled:bg-zinc-800 disabled:text-zinc-600 rounded-lg transition duration-150 active:scale-[0.96] disabled:pointer-events-none flex items-center justify-center cursor-pointer"
								>
									{isAsking ? (
										<Loader2 className="h-4 w-4 animate-spin" />
									) : (
										<ArrowRight className="h-4 w-4" />
									)}
								</button>
							</form>
						</div>
					</div>
				)}
			</main>
		</div>
	);
}
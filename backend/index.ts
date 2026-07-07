import express from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { generateText, streamText } from 'ai';
import {tavily}  from '@tavily/core';
import { PROMPT_TEMPLATE, SYSTEM_PROMPT } from './prompt';
import { prisma } from './db';
import { middleware } from './middleware';
import cors from 'cors';
import { AuthProvider, MessageRole } from './generated/prisma/enums';

import { createOpenAI } from '@ai-sdk/openai';

const client = tavily({ apiKey: process.env.TAVILY_API_KEY});
const app = express();

const openrouter = createOpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey: process.env.OPENROUTER_API_KEY || '',
    headers: {
        'HTTP-Referer': 'https://github.com/Aetheris',
        'X-Title': 'Aetheris AI',
    },
});

const openrouterModel = process.env.OPENROUTER_MODEL || 'meta-llama/llama-3-8b-instruct:free';

const askInputSchema = z.object({
    query: z.string().trim().min(1).max(4000),
    conversationId: z.string().uuid().optional(),
});

const conversationParamSchema = z.object({
    conversationId: z.string().uuid(),
});

function buildSlug(input: string): string {
    const base = input
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-')
        .slice(0, 60);

    return `${base || 'conversation'}-${Date.now()}`;
}

function extractProvider(rawProvider: string | undefined): typeof AuthProvider[keyof typeof AuthProvider] {
    if (rawProvider?.toLowerCase() === 'github') {
        return AuthProvider.Github;
    }

    return AuthProvider.Google;
}

async function findOrCreateAppUser(req: Request) {
    const authUser = req.authUser;
    if (!authUser) {
        throw new Error('No authenticated user on request');
    }

    const existingUser = await prisma.user.findFirst({
        where: { supabaseId: authUser.id },
    });

    const nextName =
        authUser.user_metadata?.full_name ||
        authUser.user_metadata?.name ||
        authUser.email ||
        'User';

    if (existingUser) {
        return prisma.user.update({
            where: { id: existingUser.id },
            data: {
                email: authUser.email ?? existingUser.email,
                name: nextName,
                provider: extractProvider(authUser.app_metadata?.provider),
            },
        });
    }

    return prisma.user.create({
        data: {
            supabaseId: authUser.id,
            email: authUser.email,
            name: nextName,
            provider: extractProvider(authUser.app_metadata?.provider),
        },
    });
}

function writeSse(res: Response, event: string, data: unknown) {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
}

async function* mockTextStream(query: string, webSearchResults: any[]) {
    const text = `<ANSWER>
This is a simulated preview response because no AI provider or API key is configured. 

You searched for: "${query}".

Based on the Tavily web search, we found the following results:
${webSearchResults.slice(0, 3).map((r, i) => `${i+1}. **${r.title || 'Source'}**: ${r.content || ''} (${r.url})`).join('\n')}

To enable a real language model, you need to install an AI provider package (e.g., \`@ai-sdk/google\` or \`@ai-sdk/openai\`) and configure its client in the backend.
</ANSWER>

<FOLLOW_UPS>
    <question>How can I configure a real LLM provider?</question>
    <question>Can you explain how Tavily web search is integrated?</question>
    <question>What other pages are available?</question>
</FOLLOW_UPS>`;

    const chunks = text.match(/.{1,8}/gs) || [text];
    for (const chunk of chunks) {
        await new Promise((resolve) => setTimeout(resolve, 30));
        yield chunk;
    }
}

let isDbOffline = false;

async function checkDatabaseConnection() {
    try {
        await prisma.$queryRaw`SELECT 1`;
        console.log("Database connection successful.");
    } catch (e) {
        console.warn("Database connection failed. Falling back to IN-MEMORY MOCK STORE for conversations and messages.");
        isDbOffline = true;
    }
}
checkDatabaseConnection();

type MockMessage = {
    id: number;
    content: string;
    role: "User" | "Assistant";
    conversationId: string;
    createdAt: Date;
};

type MockConversation = {
    id: string;
    title: string | null;
    slug: string;
    userId: string;
    messages: MockMessage[];
};

const mockConversations: MockConversation[] = [];

function createMockConversation(userId: string, title: string, slug: string) {
    const newConv: MockConversation = {
        id: crypto.randomUUID(),
        title,
        slug,
        userId,
        messages: [],
    };
    mockConversations.push(newConv);
    return newConv;
}

function createMockMessage(conversationId: string, content: string, role: "User" | "Assistant") {
    const conv = mockConversations.find(c => c.id === conversationId);
    if (!conv) return null;
    const msg: MockMessage = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        content,
        role,
        conversationId,
        createdAt: new Date(),
    };
    conv.messages.push(msg);
    return msg;
}

// parse JSON bodies
app.use(express.json());
app.use(cors());


//past conversation get
app.get("/conversations",middleware, async (req: Request, res: Response) => {
    try {
        if (isDbOffline) {
            const conversations = mockConversations.filter(c => c.userId === "mock-user-id");
            res.json({
                conversations: conversations.map(c => ({
                    id: c.id,
                    title: c.title,
                    slug: c.slug,
                    lastMessage: c.messages[c.messages.length - 1]?.content ?? null,
                    updatedAt: c.messages[c.messages.length - 1]?.createdAt ?? null,
                })),
            });
            return;
        }

        const appUser = await findOrCreateAppUser(req);
        const conversations = await prisma.conversation.findMany({
            where: { userId: appUser.id },
            orderBy: { id: 'desc' },
            include: {
                messages: {
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                },
            },
        });

        res.json({
            conversations: conversations.map((conversation: {
                id: string;
                title: string | null;
                slug: string;
                messages: Array<{ content: string; createdAt: Date }>;
            }) => ({
                id: conversation.id,
                title: conversation.title,
                slug: conversation.slug,
                lastMessage: conversation.messages[0]?.content ?? null,
                updatedAt: conversation.messages[0]?.createdAt ?? null,
            })),
        });
    } catch (error) {
        res.status(500).json({ message: 'Failed to load conversations' });
    }
});

//past conversation get
app.post("/conversation/:conversationId",middleware, async (req: Request, res: Response) => {
    try {
        const parsed = conversationParamSchema.safeParse(req.params);
        if (!parsed.success) {
            res.status(400).json({ message: 'Invalid conversation id' });
            return;
        }

        if (isDbOffline) {
            const conversation = mockConversations.find(c => c.id === parsed.data.conversationId && c.userId === "mock-user-id");
            if (!conversation) {
                res.status(404).json({ message: 'Conversation not found' });
                return;
            }
            res.json({
                conversation: {
                    id: conversation.id,
                    title: conversation.title,
                    slug: conversation.slug,
                    messages: conversation.messages,
                },
            });
            return;
        }

        const appUser = await findOrCreateAppUser(req);
        const conversation = await prisma.conversation.findFirst({
            where: {
                id: parsed.data.conversationId,
                userId: appUser.id,
            },
            include: {
                messages: {
                    orderBy: { createdAt: 'asc' },
                },
            },
        });

        if (!conversation) {
            res.status(404).json({ message: 'Conversation not found' });
            return;
        }

        res.json({
            conversation: {
                id: conversation.id,
                title: conversation.title,
                slug: conversation.slug,
                messages: conversation.messages,
            },
        });
    } catch {
        res.status(500).json({ message: 'Failed to load conversation' });
    }

});








app.post("/Aetheris_ask",middleware, async (req: Request, res: Response) => {
    try {
        const parsed = askInputSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: 'Invalid input', errors: parsed.error.flatten() });
            return;
        }

        const { query, conversationId } = parsed.data;

        if (isDbOffline) {
            let conversation = conversationId
                ? mockConversations.find(c => c.id === conversationId && c.userId === "mock-user-id")
                : null;

            if (!conversation) {
                if (conversationId) {
                    res.status(404).json({ message: 'Conversation not found' });
                    return;
                }
                conversation = createMockConversation("mock-user-id", query.slice(0, 80), buildSlug(query));
            }

            createMockMessage(conversation.id, query, "User");

            let webSearchResults: any[] = [];
            try {
                const webSearchResponse = await client.search(query, {
                    searchDepth: 'advanced',
                });
                webSearchResults = webSearchResponse.results;
            } catch (searchError) {
                console.warn("Tavily search failed or API key missing, using mock search results:", searchError);
                webSearchResults = [
                    { title: "Antigravity IDE", url: "https://antigravity.sh", content: "Antigravity IDE is a state-of-the-art AI pair programming assistant." },
                    { title: "Vercel AI SDK", url: "https://sdk.vercel.ai", content: "The Vercel AI SDK is a library for building AI-powered applications in JavaScript and TypeScript." }
                ];
            }

            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Content-Type', 'text/event-stream');
            res.setHeader('Connection', 'keep-alive');

            let assistantAnswer = '';
            const stream = mockTextStream(query, webSearchResults);
            for await (const textPart of stream) {
                assistantAnswer += textPart;
                writeSse(res, 'chunk', { text: textPart });
            }

            createMockMessage(conversation.id, assistantAnswer, "Assistant");

            writeSse(
                res,
                'sources',
                webSearchResults.map((searchResult) => ({
                    title: searchResult.title,
                    url: searchResult.url,
                })),
            );
            writeSse(res, 'done', { conversationId: conversation.id });
            res.end();
            return;
        }

        const appUser = await findOrCreateAppUser(req);

        const conversation = conversationId
            ? await prisma.conversation.findFirst({
                    where: { id: conversationId, userId: appUser.id },
              })
            : await prisma.conversation.create({
                    data: {
                        userId: appUser.id,
                        title: query.slice(0, 80),
                        slug: buildSlug(query),
                    },
              });

        if (!conversation) {
            res.status(404).json({ message: 'Conversation not found' });
            return;
        }

        await prisma.message.create({
            data: {
                conversationId: conversation.id,
                content: query,
                role: MessageRole.User,
            },
        });

        let webSearchResults: any[] = [];
        try {
            const webSearchResponse = await client.search(query, {
                searchDepth: 'advanced',
            });
            webSearchResults = webSearchResponse.results;
        } catch (searchError) {
            console.warn("Tavily search failed or API key missing, using mock search results:", searchError);
            webSearchResults = [
                { title: "Antigravity IDE", url: "https://antigravity.sh", content: "Antigravity IDE is a state-of-the-art AI pair programming assistant." },
                { title: "Vercel AI SDK", url: "https://sdk.vercel.ai", content: "The Vercel AI SDK is a library for building AI-powered applications in JavaScript and TypeScript." }
            ];
        }

        const prompt = PROMPT_TEMPLATE
            .replace('{{WEB_SEARCH_RESULTS}}', JSON.stringify(webSearchResults))
            .replace('{{USER_QUERY}}', query);

        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Connection', 'keep-alive');

        let assistantAnswer = '';
        try {
            if (!process.env.OPENROUTER_API_KEY) {
                throw new Error("OPENROUTER_API_KEY is not configured");
            }
            const result = streamText({
                model: openrouter(openrouterModel) as any,
                prompt,
                system: SYSTEM_PROMPT,
            });
            for await (const textPart of result.textStream) {
                assistantAnswer += textPart;
                writeSse(res, 'chunk', { text: textPart });
            }
        } catch (error) {
            console.warn("Falling back to mock stream text due to:", error);
            const stream = mockTextStream(query, webSearchResults);
            for await (const textPart of stream) {
                assistantAnswer += textPart;
                writeSse(res, 'chunk', { text: textPart });
            }
        }

        await prisma.message.create({
            data: {
                conversationId: conversation.id,
                content: assistantAnswer,
                role: MessageRole.Assistant,
            },
        });

        writeSse(
            res,
            'sources',
            webSearchResults.map((searchResult) => ({
                title: searchResult.title,
                url: searchResult.url,
            })),
        );
        writeSse(res, 'done', { conversationId: conversation.id });
        res.end();
    } catch (error) {
        res.status(500).json({ message: 'Failed to process request' });
    }

});

app.post("/Aetheris_followups",middleware, async (req: Request, res: Response) => {
    try {
        const parsed = conversationParamSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ message: 'Invalid conversation id' });
            return;
        }

        if (isDbOffline) {
            const conversation = mockConversations.find(c => c.id === parsed.data.conversationId && c.userId === "mock-user-id");
            if (!conversation) {
                res.status(404).json({ message: 'Conversation not found' });
                return;
            }
            res.json({
                followUps: [
                    "How can I configure a real LLM provider?",
                    "Can you explain how Tavily web search is integrated?",
                    "What other pages are available?"
                ]
            });
            return;
        }

        const appUser = await findOrCreateAppUser(req);
        const conversation = await prisma.conversation.findFirst({
            where: {
                id: parsed.data.conversationId,
                userId: appUser.id,
            },
            include: {
                messages: {
                    orderBy: { createdAt: 'asc' },
                    take: 10,
                },
            },
        });

        if (!conversation) {
            res.status(404).json({ message: 'Conversation not found' });
            return;
        }

        const history = conversation.messages
            .map((message: { role: string; content: string }) => `${message.role}: ${message.content}`)
            .join('\n');

        const followUpPrompt = `Given this conversation history, return exactly 3 short follow-up questions using XML tags.\n\n${history}`;

        let text = '';
        try {
            if (!process.env.OPENROUTER_API_KEY) {
                throw new Error("OPENROUTER_API_KEY is not configured");
            }
            const result = await generateText({
                model: openrouter(openrouterModel) as any,
                prompt: followUpPrompt,
            });
            text = result.text;
        } catch (error) {
            console.warn("Falling back to mock followups due to:", error);
            text = `<question>How can I configure a real LLM provider?</question>
<question>Can you explain how Tavily web search is integrated?</question>
<question>What other pages are available?</question>`;
        }

        const followUps = Array.from(text.matchAll(/<question>(.*?)<\/question>/gis)).map((match) => match[1]?.trim()).filter(Boolean);

        res.json({ followUps: followUps.slice(0, 3) });
    } catch {
        res.status(500).json({ message: 'Failed to generate followups' });
    }
});




app.listen(3001);
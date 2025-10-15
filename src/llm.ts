import OpenAI from "openai";
import { recentConversation, searchFaqs, insertMessage, setSessionStatus } from "./db";

const apiKey = process.env.OPENAI_API_KEY;
const openai = apiKey ? new OpenAI({ apiKey }) : null;
const LLM_DISABLED = !apiKey;

export type GenerateReplyOptions = {
  sessionId: string;
  userMessageId: string;
  userText: string;
};

export type GenerateReplyResult = {
  reply: string;
  escalated: boolean;
  usedFaqs: Array<{ question: string; answer: string; rank: number }>; 
};

const SYSTEM_PROMPT = `You are a helpful, concise customer support assistant.
Answer user questions using the provided FAQ context when relevant.
If the context does not contain the answer or you are unsure, state that you'll escalate to a human agent and ask any clarifying questions.`;

export async function generateReply({ sessionId, userMessageId, userText }: GenerateReplyOptions): Promise<GenerateReplyResult> {
  const history = recentConversation(sessionId, 20);

  const faqResults = searchFaqs(userText, 5);
  const topFaq = faqResults[0];
  const hasUsefulFaq = !!topFaq && topFaq.rank < 5.0;

  const contextBlocks: string[] = [];
  if (hasUsefulFaq) {
    const faqContext = faqResults
      .map((r, i) => `FAQ ${i + 1}: Q: ${r.question}\nA: ${r.answer}`)
      .join("\n\n");
    contextBlocks.push(`Relevant FAQs:\n${faqContext}`);
  }
  let reply = "";
  let escalated = false;

  if (LLM_DISABLED) {
    if (hasUsefulFaq) {
      reply = topFaq!.answer;
      escalated = false;
    } else {
      reply = "I couldn't find the answer in our FAQs. I'll escalate this to a human agent. Could you share any additional details (account email, order ID, screenshots)?";
      escalated = true;
      setSessionStatus(sessionId, "escalated");
    }
  } else {
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: "system", content: SYSTEM_PROMPT },
    ];
    if (contextBlocks.length > 0) {
      messages.push({ role: "system", content: contextBlocks.join("\n\n") });
    }
    for (const m of history) {
      messages.push({ role: m.role as any, content: m.content });
    }
    messages.push({ role: "user", content: userText });

    const completion = await openai!.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      temperature: 0.2,
      messages,
    });
    reply = completion.choices[0]?.message?.content?.trim() || "Sorry, I didn't understand that.";
    escalated = !hasUsefulFaq;
    if (escalated) {
      setSessionStatus(sessionId, "escalated");
    }
  }

  insertMessage({
    id: `assistant-${userMessageId}`,
    session_id: sessionId,
    role: "assistant",
    content: reply,
  });

  return {
    reply,
    escalated,
    usedFaqs: faqResults.map(r => ({ question: r.question, answer: r.answer, rank: r.rank })),
  };
}

export async function summarizeConversation(sessionId: string): Promise<string> {
  const history = recentConversation(sessionId, 50);
  if (LLM_DISABLED) {
    const lastUser = history.filter(m => m.role === "user").slice(-2).map(m => `- ${m.content}`).join("\n");
    const lastAssistant = history.filter(m => m.role === "assistant").slice(-2).map(m => `- ${m.content}`).join("\n");
    return [
      "Summary:",
      lastUser ? "Recent user messages:\n" + lastUser : "",
      lastAssistant ? "Recent assistant replies:\n" + lastAssistant : "",
      "Next actions: If unresolved, a human agent should review the conversation and follow up.",
    ].filter(Boolean).join("\n\n");
  }
  const msgs = history.map(m => `${m.role.toUpperCase()}: ${m.content}`).join("\n");
  const completion = await openai!.chat.completions.create({
    model: process.env.OPENAI_MODEL || "gpt-4o-mini",
    temperature: 0.2,
    messages: [
      { role: "system", content: "Summarize the following support chat in 3-5 bullet points, and suggest next actions." },
      { role: "user", content: msgs },
    ],
  });
  return completion.choices[0]?.message?.content?.trim() || "";
}



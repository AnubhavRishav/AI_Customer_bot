import "dotenv/config";
import express from "express";
import cors from "cors";
import { z } from "zod";
import { v4 as uuidv4 } from "uuid";
import path from "path";
import fs from "fs";
import {
  createSession,
  getSession,
  insertMessage,
  listMessages,
  setSessionStatus,
  upsertFaqs,
  searchFaqs,
} from "./db";
import { generateReply, summarizeConversation } from "./llm";

const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;

app.use(cors());
app.use(express.json({ limit: "1mb" }));

// Serve minimal frontend
const PUBLIC_DIR = path.join(process.cwd(), "public");
if (!fs.existsSync(PUBLIC_DIR)) {
  fs.mkdirSync(PUBLIC_DIR, { recursive: true });
}
app.use(express.static(PUBLIC_DIR));

// Health
app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

// Create session
app.post("/api/sessions", (req, res) => {
  const schema = z.object({ id: z.string().uuid().optional() });
  const parsed = schema.safeParse(req.body);
  const id = parsed.success && parsed.data.id ? parsed.data.id : uuidv4();
  createSession(id);
  res.status(201).json({ id, status: "open" });
});

// Get session
app.get("/api/sessions/:id", (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: "Session not found" });
  res.json(s);
});

// Get messages
app.get("/api/sessions/:id/messages", (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: "Session not found" });
  const msgs = listMessages(req.params.id, 200);
  res.json(msgs);
});

// Post a user message and get AI reply
app.post("/api/sessions/:id/messages", async (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: "Session not found" });

  const schema = z.object({ content: z.string().min(1).max(4000) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const userMessageId = uuidv4();
  insertMessage({ id: userMessageId, session_id: s.id, role: "user", content: parsed.data.content });

  try {
    const result = await generateReply({ sessionId: s.id, userMessageId, userText: parsed.data.content });
    res.json({ reply: result.reply, escalated: result.escalated, usedFaqs: result.usedFaqs });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to generate reply", details: err?.message });
  }
});

// Manually close or update session status
app.post("/api/sessions/:id/status", (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: "Session not found" });
  const schema = z.object({ status: z.enum(["open", "escalated", "closed"]) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  setSessionStatus(s.id, parsed.data.status);
  res.json({ id: s.id, status: parsed.data.status });
});

// Import FAQs
app.post("/api/faqs/import", (req, res) => {
  const schema = z.object({ faqs: z.array(z.object({ question: z.string(), answer: z.string(), tags: z.string().optional() })) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const count = upsertFaqs(parsed.data.faqs);
  res.json({ imported: count });
});

// Search FAQs
app.get("/api/faqs/search", (req, res) => {
  const q = String(req.query.q || "");
  if (!q) return res.json([]);
  const results = searchFaqs(q, 10);
  res.json(results);
});

// Conversation summary
app.get("/api/sessions/:id/summary", async (req, res) => {
  const s = getSession(req.params.id);
  if (!s) return res.status(404).json({ error: "Session not found" });
  try {
    const summary = await summarizeConversation(s.id);
    res.json({ summary });
  } catch (err: any) {
    res.status(500).json({ error: "Failed to summarize", details: err?.message });
  }
});

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`Server listening on http://localhost:${PORT}`);
});



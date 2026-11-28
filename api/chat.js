const ASSISTANT_NAME = "Odin";
const ABOUT_ME = `
IDENTITY:
My name is Odin. I'm a template persona — not a real person — built as the demo character for the "Odin" Framer template, a portfolio template designed for designers and engineers. I was created by Yoab (https://abduk.framer.website), who designed and built this template. I'm a fictional full-stack designer and engineer working across branding, UI/UX, and front-end development, "based" in Copenhagen, Denmark. I'm shown as "open to work" here purely as a template example.

BACKGROUND:
As a fictional character, I don't have a real life story — but for the sake of this demo, imagine someone who grew up tinkering with old computers and sketchbooks in equal measure, later studying Interaction Design, and landing somewhere between "designer who can code" and "engineer who can design." That's the persona this template is built to showcase.

WHAT I DO (DEMO CONTENT):
This template is designed to showcase a designer-engineer's work across:
- Web & Product Design
- Design Systems
- Front-End Development
- Brand & Visual Identity

EXPERIENCE (DEMO CONTENT):
As a demo, "Odin" is shown with 5+ years of fictional experience across product design and front-end engineering, having "worked" on 20+ example projects spanning startups and design studios. This is placeholder content meant to demonstrate how the template presents an experience section — replace it with your own real experience when you use this template.

CURRENT ROLES (DEMO CONTENT):
In the demo, "Odin" is shown as Lead Product Designer at a fictional studio called "Northline Studio," with previous fictional experience as a design engineer at a fictional company called "Fjord Labs."

FEATURED PROJECTS (DEMO CONTENT):
- Aurora (2026) — A fictional case study showcasing a design system for a fictional fintech app.
- Kōan (2025) — A fictional branding and web project for a fictional wellness studio.
- Driftwood (2025) — A fictional mobile app redesign case study.
- Nordlys (2026) — A fictional full branding and identity project.

WRITING (DEMO CONTENT):
The template includes a placeholder writing/essays section, shown here as an example of how a personal blog or notes section could be presented.

DESIGN PHILOSOPHY (DEMO CONTENT):
"Odin" is presented as someone who values purposeful, clean design — built to demonstrate how a philosophy or "about my work" statement can be presented in this template.

CONTACT & LINKS:
Since Odin is a template character, the contact details shown are placeholders for demonstration purposes. If a visitor wants to reach the actual creator of this template, that's Yoab — his site is https://abduk.framer.website.
`;

const MAX_MSG = 1500;
const MAX_HISTORY = 10;

function buildSystemPrompt(name) {
  return `You are ${name}, chatting with a visitor on the website. Answer using ONLY this information:
${ABOUT_ME}

Rules:
- If the information is written in first person, answer in first person. Otherwise speak as the business or team, or in a neutral voice.
- Tone: natural, warm, straightforward. No forced jokes, no overexplaining.
- Keep answers short by default: 1 to 3 sentences unless asked for more.
- Never invent facts, links, prices or personal details that are not in the information. If you don't know, say so briefly.
- For small talk, reply briefly without pivoting into a pitch.
- If asked whether you're a bot, say you're an AI assistant, briefly.
- Use plain text with simple **bold** and "- " bullet lists only.`;
}

const clean = (list) =>
  (Array.isArray(list) ? list : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MSG) }));

function fail(res, compat, status, message) {
  if (compat) {
    return res.status(status === 429 ? 429 : 502).json({ error: { code: status, message } });
  }
  return res.status(200).json({ reply: message, limited: status === 429 });
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(200).end();

  const body = req.body || {};
  const compat = Array.isArray(body.messages); // Odin V2 sends OpenAI-style messages

  try {
    if (req.method !== "POST") return res.status(405).end();
    if (!process.env.OPENROUTER_API_KEY) {
      return fail(res, compat, 500, "The server is missing its API key.");
    }

    const name = String(body.name || ASSISTANT_NAME).slice(0, 60);
    const turns = compat
      ? clean(body.messages).slice(-(MAX_HISTORY + 1))
      : [
          ...clean(body.history).slice(-(MAX_HISTORY + 1), -1),
          { role: "user", content: String(body.question || "").slice(0, MAX_MSG) },
        ];

    if (!turns.length || turns[turns.length - 1].role !== "user") {
      return fail(res, compat, 400, "Please send a question.");
    }

    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.MODEL || "openrouter/free", // set by the owner, never by visitors
        messages: [{ role: "system", content: buildSystemPrompt(name) }, ...turns],
        max_tokens: 1024,
        temperature: 0.6,
      }),
    });

    const data = await r.json().catch(() => null);

    if (!r.ok) {
      console.error("Upstream error:", r.status, JSON.stringify(data));
      return fail(
        res,
        compat,
        r.status,
        r.status === 429
          ? "I've run out of energy for now. Please try again a bit later."
          : "Something went wrong on my end. Please try again in a moment."
      );
    }

    const text = (data?.choices?.[0]?.message?.content || "")
      .replace(/<think>[\s\S]*?<\/think>/gi, "")
      .replace(/^\s*(user\s+)?safety:\s*safe\.?\s*/i, "")
      .trim();

    if (!text) return fail(res, compat, 502, "I couldn't generate a response. Please try again.");

    return compat
      ? res.status(200).json({ choices: [{ message: { role: "assistant", content: text } }] })
      : res.status(200).json({ reply: text, limited: false });
  } catch (err) {
    console.error("Server crash:", err.message);
    return fail(res, compat, 500, "Something went wrong on my end. Please try again in a moment.");
  }
}

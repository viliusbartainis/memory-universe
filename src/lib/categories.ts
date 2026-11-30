import type { MemoryKind } from "./types";

export const DEFAULT_CATEGORIES: { name: string; color: string; description: string }[] = [
  { name: "Personal identity", color: "#f0abfc", description: "Who I am, background, life situation" },
  { name: "Personal preferences", color: "#f472b6", description: "Likes, dislikes, communication style" },
  { name: "AI instructions", color: "#c084fc", description: "How AI assistants should work with me" },
  { name: "Business", color: "#818cf8", description: "Business model, suppliers, sales" },
  { name: "Projects", color: "#60a5fa", description: "Projects I am building" },
  { name: "Vinted Hub", color: "#22d3ee", description: "My Vinted dashboard / hub project" },
  { name: "Financial goals", color: "#fcd34d", description: "Income targets, money rules" },
  { name: "Ideas", color: "#e879f9", description: "Ideas worth keeping" },
  { name: "Skills", color: "#a78bfa", description: "What I can do" },
  { name: "Learning", color: "#38bdf8", description: "What I am learning" },
  { name: "Chess", color: "#e2e8f0", description: "Chess" },
  { name: "Sports", color: "#34d399", description: "Sports and fitness" },
  { name: "Habits", color: "#2dd4bf", description: "Routines and habits" },
  { name: "Decisions", color: "#fb7185", description: "Decisions and their reasons" },
  { name: "Tasks", color: "#93c5fd", description: "Things to do" },
  { name: "Achievements", color: "#fde68a", description: "Wins and milestones" },
  { name: "Future plans", color: "#a5b4fc", description: "Plans and directions" },
  { name: "Archived knowledge", color: "#64748b", description: "Old or no longer relevant" },
];

export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "category";
}

const KIND_TO_CATEGORY: Partial<Record<MemoryKind, string>> = {
  task: "tasks",
  decision: "decisions",
  instruction: "ai-instructions",
  preference: "personal-preferences",
  idea: "ideas",
  project: "projects",
  achievement: "achievements",
  skill: "skills",
  habit: "habits",
  goal: "future-plans",
};

const KEYWORD_RULES: [RegExp, string][] = [
  [/vinted\s*hub|dashboard.*(vinted|profit|sandel)|hub/i, "vinted-hub"],
  [/vinted|resell|dropship|litbuy|boonbuy|stocky|suply|tiekej|supplier|pirkej|buyer|prekes|listing/i, "business"],
  [/\b(eur|€|profit|income|pajam|uzdirb|savings|budget|pinig)/i, "financial-goals"],
  [/chess|šachmat|sachmat|lichess|elo\b/i, "chess"],
  [/sport|gym|futbol|football|basket|run(ning)?\b|bėgim|treniruot|workout/i, "sports"],
  [/claude|chatgpt|\bai\b|assistant|prompt/i, "ai-instructions"],
  [/learn|course|study|mokaus|mokyt|kursai/i, "learning"],
  [/habit|routine|įprot|iprot|every day|kasdien/i, "habits"],
  [/i am|i'm|esu|my name|gyvenu|i live/i, "personal-identity"],
];

/** Deterministic, transparent auto-categorisation used when AI is off or no category given. */
export function guessCategorySlug(input: { title: string; content: string; kind?: MemoryKind; tags?: string[] }): string | null {
  const text = `${input.title}\n${input.content}\n${(input.tags || []).join(" ")}`;
  for (const [re, slug] of KEYWORD_RULES) if (re.test(text)) {
    // kind-specific categories take precedence for tasks / decisions
    if (input.kind && ["task", "decision", "project", "achievement"].includes(input.kind)) break;
    return slug;
  }
  if (input.kind && KIND_TO_CATEGORY[input.kind]) return KIND_TO_CATEGORY[input.kind]!;
  return null;
}

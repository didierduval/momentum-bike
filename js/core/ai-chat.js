// The coach's memory on this device (4.0, docs/health/coach.md): the chat and the weekly reviews as they are kept in kv
// 'aiCoach' — never synced, never in a backup — and how much of the chat goes along with a new question. Pure.

import { cleanReview } from './ai-schemas.js';
import { dayKey, keyParts } from './day.js';

export const CHAT_LIMITS = Object.freeze({ question: 500, answer: 6000, kept: 60, sent: 10, sentChars: 6000, reviews: 12 });
/** At most this many questions and answers from before go along with a new one ("What I send" says so). */
export const EARLIER_ASKED = Math.floor((CHAT_LIMITS.sent - 1) / 2);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isTime = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** A text for the log: line breaks kept, control and direction characters gone. @param {unknown} v @param {number} max */
export const chatText = (v, max) => (typeof v === 'string' ? v : '').replace(/\r\n?/g, '\n')
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

/** @param {unknown} m @returns {{ who: 'me'|'coach', text: string, at: number, cut?: true }|null} */
function cleanMessage(m) {
  if (!isObj(m) || !['me', 'coach'].includes(m.who) || !isTime(m.at)) return null;
  const text = chatText(m.text, m.who === 'me' ? CHAT_LIMITS.question : CHAT_LIMITS.answer);
  return text ? { who: m.who, text, at: Math.round(m.at), ...(m.cut === true ? { cut: true } : {}) } : null;
}

/** A saved review: { day, at, good, try } — `day` the first day after the week it looks at. @param {unknown} r */
function cleanSaved(r) {
  const x = isObj(r) && isTime(r.at) && keyParts(r.day) ? cleanReview(r) : null;
  return x ? { day: r.day, at: Math.round(r.at), ...x } : null;
}

/** The record as read: { v, chat, reviews, use }. @param {unknown} raw */
export function cleanCoach(raw) {
  const r = isObj(raw) ? raw : {};
  return { v: 1, chat: (Array.isArray(r.chat) ? r.chat : []).map(cleanMessage).filter(Boolean).slice(-CHAT_LIMITS.kept),
    reviews: (Array.isArray(r.reviews) ? r.reviews : []).map(cleanSaved).filter(Boolean)
      .sort((a, b) => b.at - a.at).slice(0, CHAT_LIMITS.reviews),
    use: isObj(r.use) ? r.use : null };
}

/**
 * The messages that go along with a new question: the last ones as question and answer by turns, the question last;
 * a question that never got its answer stays at home. @param {{ who: string, text: string }[]} chat @param {string} question
 * @returns {{ role: 'user'|'assistant', text: string }[]}
 */
export function turnsFor(chat, question) {
  const pairs = [];
  for (let i = 0; i < chat.length - 1; i += 1) {
    if (chat[i].who === 'me' && chat[i + 1].who === 'coach') pairs.push([chat[i], chat[i + 1]]);
  }
  const out = [{ role: 'user', text: question }];
  let chars = question.length;
  for (const [q, a] of pairs.reverse()) {
    chars += q.text.length + a.text.length;
    if (out.length + 2 > CHAT_LIMITS.sent || chars > CHAT_LIMITS.sentChars) break;
    out.unshift({ role: 'user', text: q.text }, { role: 'assistant', text: a.text });
  }
  return out;
}

/** The review of the week that ends yesterday, if it was made. @param {{ day: string }[]} reviews @param {number} now */
export const reviewOfToday = (reviews, now) => reviews.find((r) => r.day === dayKey(now)) ?? null;

/** Monday is the day the weekly review is offered. @param {number} now */
export const isReviewDay = (now) => new Date(now).getDay() === 1;

/**
 * An answer as paragraphs and lists: [{ list: boolean, lines: [{ text, strong }[]] }]. The coach writes plain text with
 * "- " lists and **bold**; anything else is shown as it stands, never as HTML. @param {string} text
 */
export function answerBlocks(text) {
  const out = [];
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    if (!line) { out.push(null); continue; }
    const item = /^([-*•]|\d{1,2}[.)])\s+(.*)$/.exec(line);
    const list = item !== null;
    const words = (item ? item[2] : line).replace(/^#{1,6}\s+/, '').split(/\*\*(.+?)\*\*/)
      .map((s, i) => ({ text: s, strong: i % 2 === 1 })).filter((s) => s.text);
    const open = out.at(-1);
    if (open && open.list && list) open.lines.push(words);
    else out.push({ list, lines: [words] });
  }
  return out.filter(Boolean);
}

// Outils communs aux formulaires du site (contact, alertes ateliers) : les
// deux envoient leur contenu par e-mail a la meme adresse, CONTACT_TO.
const nodemailer = require("nodemailer");

// Strip CR/LF to prevent email header injection through user provided fields.
const clean = (v) => String(v ?? "").replace(/[\r\n]+/g, " ").trim();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Naive in-memory rate limit (per instance, resets on cold start): above
// RATE_MAX submissions per IP per window the endpoint answers 429. Enough
// for this traffic level; the clients already map 429 to a dedicated message.
// The two forms share the same counter.
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 5;
const hits = new Map(); // ip -> timestamps of recent submissions

function isRateLimited(ip) {
    const now = Date.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 1000) {
        for (const [k, v] of hits) {
            if (v.every((t) => now - t >= RATE_WINDOW_MS)) hits.delete(k);
        }
    }
    return recent.length > RATE_MAX;
}

const clientIp = (request) => request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

// SMTP settings, or null when one of them is missing.
function smtpConfig() {
    const { SMTP_USER, SMTP_PASS, CONTACT_TO } = process.env;
    return SMTP_USER && SMTP_PASS && CONTACT_TO ? { user: SMTP_USER, pass: SMTP_PASS, to: CONTACT_TO } : null;
}

function smtpTransport({ user, pass }) {
    // SMTP_DEBUG=true logs the full SMTP dialogue to the console (flows to
    // Application Insights traces). NEVER enable in production: the dialogue
    // includes the AUTH exchange in base64, trivially decodable back to the
    // password. Dev and short lived QA debugging only.
    const smtpDebug = process.env.SMTP_DEBUG === "true";
    return nodemailer.createTransport({
        host: "mail.infomaniak.com",
        port: 587,
        secure: false, // STARTTLS is negotiated on port 587
        auth: { user, pass },
        logger: smtpDebug,
        debug: smtpDebug,
    });
}

// The display name sits inside quotes in the Reply-To header: drop the
// characters that could break out of the quoted string.
const quotedName = (name) => name.replace(/["<>]/g, "");

module.exports = { clean, EMAIL_RE, isRateLimited, clientIp, smtpConfig, smtpTransport, quotedName };

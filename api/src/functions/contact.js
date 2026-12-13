const { app } = require("@azure/functions");
const { clean, EMAIL_RE, isRateLimited, clientIp, smtpConfig, smtpTransport, quotedName } = require("../lib/formulaire");

// Server side length caps: keep generated emails sane and reject absurd
// payloads with a clean 400 instead of accepting them silently.
const LIMITS = {
    lastName: 100,
    firstName: 100,
    organization: 200,
    role: 200,
    email: 254,
    phonePrefix: 8,
    phone: 30,
    locale: 8,
    message: 5000,
};

app.http("contact", {
    methods: ["POST"],
    authLevel: "anonymous",
    handler: async (request, context) => {
        const ip = clientIp(request);
        if (isRateLimited(ip)) {
            context.log(`contact: rate limited (${ip})`);
            return { status: 429, jsonBody: { ok: false, error: "rate_limited" } };
        }

        let body;
        try {
            body = await request.json();
        } catch {
            return { status: 400, jsonBody: { ok: false, error: "invalid_json" } };
        }

        // Honeypot: pretend success for bots, send nothing.
        if (body.hp_check) {
            context.log("contact: honeypot triggered, dropping silently");
            return { status: 200, jsonBody: { ok: true } };
        }

        const lastName = clean(body.lastName);
        const firstName = clean(body.firstName);
        const organization = clean(body.organization);
        const role = clean(body.role);
        const email = clean(body.email);
        const phonePrefix = clean(body.phonePrefix);
        const phone = clean(body.phone);
        const locale = clean(body.locale);
        const message = String(body.message ?? "").trim();
        const consent = body.consent === "on" || body.consent === true;

        const fields = { lastName, firstName, organization, role, email, phonePrefix, phone, locale, message };
        const withinLimits = Object.entries(LIMITS).every(([f, max]) => fields[f].length <= max);

        if (!withinLimits || !lastName || !firstName || !organization || !message || !consent || !EMAIL_RE.test(email)) {
            return { status: 400, jsonBody: { ok: false, error: "invalid_fields" } };
        }

        const smtp = smtpConfig();
        if (!smtp) {
            context.error("contact: missing SMTP_USER / SMTP_PASS / CONTACT_TO configuration");
            return { status: 500, jsonBody: { ok: false, error: "not_configured" } };
        }

        const lines = [
            `Nom : ${lastName}`,
            `Prénom : ${firstName}`,
            `Organisation : ${organization}`,
            `Rôle : ${role || "(non renseigné)"}`,
            `Email : ${email}`,
            `Téléphone : ${phone ? `${phonePrefix} ${phone}` : "(non renseigné)"}`,
            `Langue du site : ${locale || "fr"}`,
            "",
            "Message :",
            message,
        ];

        let info;
        try {
            info = await smtpTransport(smtp).sendMail({
                from: `"Wild Odyssey (formulaire)" <${smtp.user}>`,
                to: smtp.to,
                replyTo: `"${quotedName(`${firstName} ${lastName}`)}" <${email}>`,
                subject: `Nouveau contact : ${firstName} ${lastName} (${organization})`,
                text: lines.join("\n"),
            });
        } catch (err) {
            context.error("contact: SMTP send failed", err);
            return { status: 500, jsonBody: { ok: false, error: "send_failed" } };
        }

        // info.response holds the server acceptance line (queue id), the proof
        // to hand to Infomaniak support if a message goes missing downstream.
        context.log(`contact: lead sent for ${email}, to=${smtp.to}, server=${info.response}, id=${info.messageId}`);
        return { status: 200, jsonBody: { ok: true } };
    },
});

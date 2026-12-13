// Inscription aux alertes ateliers (page agenda). Comme le formulaire de
// contact, elle arrive par e-mail a CONTACT_TO ; Lionel gere la liste des
// inscrits a la main. Rien n'est envoye au visiteur.
const { app } = require("@azure/functions");
const { clean, EMAIL_RE, isRateLimited, clientIp, smtpConfig, smtpTransport, quotedName } = require("../lib/formulaire");

// Valeurs acceptees pour chaque choix, et leur libelle dans l'e-mail.
const LANGUES = { fr: "Français", es: "Español", en: "English" };
const FORMATS = { presentiel: "En présentiel à Barcelone", "en-ligne": "En ligne", "les-deux": "Les deux" };

const LIMITS = { firstName: 100, lastName: 100, email: 254, locale: 8 };

// Cases cochees : une liste ou rien ; une valeur inconnue rend la demande invalide.
function lireChoix(valeur, permis) {
    if (valeur === undefined || valeur === null) return [];
    if (!Array.isArray(valeur)) return null;
    const choix = [...new Set(valeur.map((v) => clean(v)))];
    return choix.every((v) => Object.hasOwn(permis, v)) ? choix : null;
}

app.http("alertes", {
    methods: ["POST"],
    authLevel: "anonymous",
    handler: async (request, context) => {
        const ip = clientIp(request);
        if (isRateLimited(ip)) {
            context.log(`alertes: rate limited (${ip})`);
            return { status: 429, jsonBody: { ok: false, error: "rate_limited" } };
        }

        let body;
        try {
            body = await request.json();
        } catch {
            return { status: 400, jsonBody: { ok: false, error: "invalid_json" } };
        }
        if (!body || typeof body !== "object") {
            return { status: 400, jsonBody: { ok: false, error: "invalid_json" } };
        }

        // Honeypot: pretend success for bots, send nothing.
        if (body.hp_check) {
            context.log("alertes: honeypot triggered, dropping silently");
            return { status: 200, jsonBody: { ok: true } };
        }

        const firstName = clean(body.firstName);
        const lastName = clean(body.lastName);
        const email = clean(body.email);
        const locale = clean(body.locale);
        const format = clean(body.format);
        const languages = lireChoix(body.languages, LANGUES);

        const fields = { firstName, lastName, email, locale };
        const withinLimits = Object.entries(LIMITS).every(([f, max]) => fields[f].length <= max);
        const formatValide = !format || Object.hasOwn(FORMATS, format);

        if (!withinLimits || !firstName || !EMAIL_RE.test(email) || !languages || !formatValide) {
            return { status: 400, jsonBody: { ok: false, error: "invalid_fields" } };
        }

        const smtp = smtpConfig();
        if (!smtp) {
            context.error("alertes: missing SMTP_USER / SMTP_PASS / CONTACT_TO configuration");
            return { status: 500, jsonBody: { ok: false, error: "not_configured" } };
        }

        const liste = (choix, libelles) => (choix.length ? choix.map((v) => libelles[v]).join(", ") : "(aucune)");
        const lines = [
            "Nouvelle inscription aux alertes ateliers.",
            "",
            `Prénom : ${firstName}`,
            `Nom : ${lastName || "(non renseigné)"}`,
            `Email : ${email}`,
            `Langues des ateliers : ${liste(languages, LANGUES)}`,
            `Format : ${format ? FORMATS[format] : "(non précisé)"}`,
            `Langue du site : ${locale || "fr"}`,
        ];
        const nom = `${firstName} ${lastName}`.trim();

        let info;
        try {
            info = await smtpTransport(smtp).sendMail({
                from: `"Wild Odyssey (alertes ateliers)" <${smtp.user}>`,
                to: smtp.to,
                replyTo: `"${quotedName(nom)}" <${email}>`,
                subject: `Alerte ateliers : ${nom}`,
                text: lines.join("\n"),
            });
        } catch (err) {
            context.error("alertes: SMTP send failed", err);
            return { status: 500, jsonBody: { ok: false, error: "send_failed" } };
        }

        context.log(`alertes: signup sent for ${email}, to=${smtp.to}, server=${info.response}, id=${info.messageId}`);
        return { status: 200, jsonBody: { ok: true } };
    },
});

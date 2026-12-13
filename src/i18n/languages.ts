// Les trois langues du site et leur drapeau. Le selecteur de langue et les
// fiches de l agenda (langue de l evenement) lisent cette meme liste, pour
// qu une langue ait partout le meme drapeau.
export const LANGUES = {
  fr: { code: "fr", flag: "https://flagcdn.com/w40/fr.png", label: "FR", name: "Français" },
  en: { code: "en", flag: "https://flagcdn.com/w40/us.png", label: "EN", name: "English (US)" },
  es: { code: "es", flag: "https://flagcdn.com/w40/es.png", label: "ES", name: "Español" },
} as const;

export type CodeLangue = keyof typeof LANGUES;

export const estCodeLangue = (code: string | null | undefined): code is CodeLangue =>
  typeof code === "string" && code in LANGUES;

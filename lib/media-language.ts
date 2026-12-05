const THREE_LETTER: Record<string, string> = {
  eng: "en", spa: "es", fre: "fr", fra: "fr", ger: "de", deu: "de", ita: "it", por: "pt", rus: "ru",
  jpn: "ja", chi: "zh", zho: "zh", kor: "ko", hin: "hi", ara: "ar", dut: "nl", nld: "nl", swe: "sv",
  pol: "pl", tur: "tr", gre: "el", ell: "el", cze: "cs", ces: "cs", hun: "hu", dan: "da", fin: "fi",
  nor: "no", rum: "ro", ron: "ro", heb: "he", tha: "th", ind: "id", vie: "vi", ukr: "uk", tam: "ta",
  tel: "te", ben: "bn", urd: "ur", per: "fa", fas: "fa", cat: "ca", hrv: "hr", srp: "sr", bul: "bg",
};

const NAMES: Record<string, string> = {
  english: "en", spanish: "es", espanol: "es", castellano: "es", french: "fr", francais: "fr",
  german: "de", deutsch: "de", italian: "it", italiano: "it", portuguese: "pt", portugues: "pt",
  brazilian: "pt-BR", russian: "ru", japanese: "ja", chinese: "zh", mandarin: "zh", korean: "ko",
  hindi: "hi", arabic: "ar", dutch: "nl", swedish: "sv", polish: "pl", turkish: "tr", greek: "el",
  czech: "cs", hungarian: "hu", danish: "da", finnish: "fi", norwegian: "no", romanian: "ro",
  hebrew: "he", thai: "th", indonesian: "id", vietnamese: "vi", ukrainian: "uk", tamil: "ta",
  telugu: "te", bengali: "bn", urdu: "ur", persian: "fa", catalan: "ca", croatian: "hr",
};

let displayNames: Intl.DisplayNames | null = null;

function isLanguageCode(code: string) {
  try {
    displayNames ??= new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
    return displayNames.of(code) !== undefined;
  } catch { return false }
}

export function languageLabel(code: string) {
  if (!code) return "Original";
  try {
    const english = new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
    const native = new Intl.DisplayNames([code], { type: "language" }).of(code) ?? english;
    const nativeCap = native.charAt(0).toLocaleUpperCase(code) + native.slice(1);
    return nativeCap === english ? english : `${nativeCap} · ${english}`;
  } catch { return code.toUpperCase() }
}

const strip = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function normalizeLanguage(value: unknown): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string") return "";
  const v = strip(raw.trim());
  if (!v) return "";
  if (NAMES[v]) return NAMES[v];
  if (THREE_LETTER[v]) return THREE_LETTER[v];
  const m = v.match(/^([a-z]{2})(?:[-_]([a-z]{2}|[0-9]{3}))?$/);
  if (m && isLanguageCode(m[1])) return m[2] ? `${m[1]}-${/^\d+$/.test(m[2]) ? m[2] : m[2].toUpperCase()}` : m[1];
  return "";
}

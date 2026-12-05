export type AudioOption = { readonly id: number; readonly name: string; readonly lang: string };
export type SubtitleOption = { readonly id: number; readonly name: string; readonly lang: string };
export type QualityOption = { readonly id: number; readonly label: string; readonly height: number };
export type EpisodeLink = { readonly href: string; readonly label: string };
export type MenuKey = "audio" | "subs" | "server" | "settings";

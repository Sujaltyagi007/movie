export type AudioOption = { readonly id: number; readonly name: string; readonly lang: string };
export type SubtitleOption = { readonly id: number; readonly name: string; readonly lang: string };
export type QualityOption = { readonly id: number; readonly label: string; readonly height: number };
export type EpisodeLink = { readonly href: string; readonly label: string };
export type MenuKey = "audio" | "subs" | "server" | "settings";
export type GestureFeedback = | { readonly kind: "volume"; readonly value: number } | { readonly kind: "brightness"; readonly value: number } | { readonly kind: "seek"; readonly delta: number; readonly target: number } | { readonly kind: "speed"; readonly value: number };

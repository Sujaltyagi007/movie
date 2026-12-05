"use client";
import { mediaKey, type Media } from "@/lib/catalog";

const STORAGE_KEY = "reelio:my-space:watchlist";

function read(): Media[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Media[]) : [];
  } catch {
    return [];
  }
}

function write(items: Media[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(items)) } catch { }
  window.dispatchEvent(new Event("reelio:watchlist-change"));
}

export function getWatchlist(): Media[] {
  return read();
}

export function isInWatchlist(item: Pick<Media, "id" | "mediaType">): boolean {
  const key = mediaKey(item);
  return read().some((m) => mediaKey(m) === key);
}

export function toggleWatchlist(item: Media): boolean {
  const key = mediaKey(item);
  const items = read();
  const existing = items.findIndex((m) => mediaKey(m) === key);
  if (existing >= 0) {
    items.splice(existing, 1);
    write(items);
    return false;
  }
  write([item, ...items]);
  return true;
}

export function subscribeWatchlist(onChange: () => void): () => void {
  window.addEventListener("reelio:watchlist-change", onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener("reelio:watchlist-change", onChange);
    window.removeEventListener("storage", onChange);
  };
}

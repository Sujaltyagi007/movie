"use client";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { BACK_SOURCE_KEY } from "@/components/cast-link";

export function BackButton({ fallbackHref, label }: { fallbackHref: string; label: string }) {
  const [href, setHref] = useState(fallbackHref);

  useEffect(() => {
    const source = sessionStorage.getItem(BACK_SOURCE_KEY);
    if (source) setHref(source);
  }, []);

  return (
    <Link href={href} className="group inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-sm text-muted transition hover:bg-paper/70 hover:text-ink active:scale-95">
      <ArrowLeft className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5" /> {label}
    </Link>
  );
}

"use client";
import Link from "next/link";
import type { ReactNode } from "react";

export const BACK_SOURCE_KEY = "reelio:person-back";

export function CastLink({ id, className, children }: { id: number; className: string; children: ReactNode }) {
  return (
    <Link href={`/person/${id}`} className={className} onClick={() => { sessionStorage.setItem(BACK_SOURCE_KEY, window.location.pathname + window.location.search) }}>
      {children}
    </Link>
  );
}

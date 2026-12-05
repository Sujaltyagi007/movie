"use client";
import dynamic from "next/dynamic";
import { PlayerPlaceholder } from "@/components/player-placeholder";

export const StreamPlayer = dynamic(() => import("@/components/player/components/stream-player").then((m) => m.StreamPlayer), {
  ssr: false,
  loading: () => <PlayerPlaceholder label="Loading player" />,
});

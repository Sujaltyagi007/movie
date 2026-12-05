import { join } from "node:path";
import { readFileSync } from "node:fs";
import { ImageResponse } from "next/og";

const FLICKRA_ASPECT = 1616 / 2048;
const FLICKRA_DATA_URI = `data:image/svg+xml;base64,${readFileSync(join(process.cwd(), "public", "Flickra.svg")).toString("base64")}`;

type AppIconOptions = {
  size: number;
  glyphScale: number;
  cornerRadius: number;
};

export function renderAppIcon({ size, glyphScale, cornerRadius }: AppIconOptions): ImageResponse {
  const glyphHeight = Math.round(size * glyphScale);
  const glyphWidth = Math.round(glyphHeight * FLICKRA_ASPECT);
  return new ImageResponse((
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: Math.round(size * cornerRadius), background: "linear-gradient(145deg, #ffffff 0%, #eef0f6 60%, #e2e5ef 100%)" }}>
      <img src={FLICKRA_DATA_URI} width={glyphWidth} height={glyphHeight} alt="" />
    </div>
  ), { width: size, height: size });
}

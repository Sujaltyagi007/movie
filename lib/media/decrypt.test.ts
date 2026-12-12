import { describe, expect, it } from "vitest";
import { decryptSealedPayload } from "./decrypt";

// Fixture captured from vidly.pro /api/sources (zephyr provider, movie/1300968)
const FIXTURE_SOURCES =
  "v1.49X4UTQADwWPo581yTu2V-A0MjtPN6oLp2fy3XTabai8L6-5pUFCEotgPvWHB2AEgKy-p9Y8MpIc0Y6Y5W_W9uyGHUAOrN3VH" +
  "qYGBzSSk8E5U1C3CuyyCqfNbOXbMIddxR0KTdEThiGrU_gosonIFGkoymnTgJbFipVsVX_x5Z4kNrk2f3eowfTxYAprELhZdwsUlP" +
  "sis4NQdjriLsTgkrImRhDJij2oKnnebg6OOpogGdnsI2M5yRhlM1mRlD5J2hc-AdMGVhhGMuAYA92gEOmBwxKWDLt5zr117hKKYGB_a" +
  "P3JQfvF0av8r3xY0SSxaHVwXW6j43_ggiPS154yvDP8W14psnk7e_H990Ov2Epl2Gtkf2RUjEM-99ssjopt4mJPC8nHMB0ogpxAeFIq" +
  "0snsvO9wD9821Q8AWrmrgg9zMwQr0PBxwXBXQrsVF5dd3zM3qfyXWGkuAtQ0JA3RAWp2a5b0nLrdBTqQvTNuXU727jcp1XSZCOCaJel" +
  "GGr45W1_KA0KL6OImeMAJdnck4CWKTL51Wuq3X1sqPBYlzXFS5wwnIuaJaAD9Z0k5CZcXKpo7Ku0q0S-jvWutusfAS6MEdhOOQi1p9K" +
  "gg_os09jF63dKaGaQvk5fQXy6Kl-7gpErsVQuMUtplEunCgp60PbnR4gnGJIoP3EWKnAR2rxIra72Us-mYVAr9G7LDIFEbauMP9qgxix" +
  "VniH8ZKdTAk5pv3M8C-nxFUrs44d0CiNjzJUSBcaJyTOxPk0uLc3Sfy_rJwNWPnIYseZMqY5JC1ZF3gcL1YDPpx9yiWImUoygUAw5oD" +
  "N6ntLSQ6W32hmLFuYs8l8qllTUwU1MU_XPbn2r4aw3if3XrNC7XjLH0ihNm0oP7cKbJjEW8KEYs11LXkt5mKGnM989Vg_LWi6SUvDWgw" +
  "_WSrogLurMgHJ6CfQ_ZOTW2MzEQcb0qPxlgEIxZD18xhG0LNx-6r7qDkcIOVVwBjIamb7fqTVIpgUWftG-dl4N-o1-rhVYZF7kfNPn2t" +
  "SBxrn-gxqymCshp7yDNc0tDKC02thOR7WcNsxIqTG5YwlOG_TOPLDYHHA3KpMIRKN5V3GA9IdRS0HgAKCWuUhMJ73iffUNsSFNwtn3y2M" +
  "gPHs0lDXFivSAKANgqbd4uUV0H0GdYXGLZzS4ukV3DM4Dqrm4eGDDKiet11bPbFFszKjZLFJt-0zno75ungc7omScPUGc9nCBjXDm66SA" +
  "g49lvRshA_sQ2Hz88REUN6fEWYeVYtNLxGZxvmitqy4TD3tjyNjMNmQNdpaolsyUu-ItTtQCwEfM2lBXNo1pSzmhuxLZ-xnHpx5i5aq_u" +
  "_mzMdoKHhaPU-dc8smcl1YP3cEbQmHCJ3QojEMrmYcXPtONyZcjEqOyHa0FjmQ2USj4SwxOulqfrXnueMQSer0DbHWdB798SXWgnmH2LFA" +
  "04wl5I3pk2LSTi-eM4fI9hwTUSYVEbt3Epv5se-AO6lwChfmsvbmjwMV9l31YugBRhYMfvmWME4R746SjfqdwTbXWkhPoKng17QWQU1iAyD" +
  "l_9JKyK1hITVKkyN3j_g8v5U7JpcBI1PJm4RwvHqZ_0ewYAvRcujndFm6e28_Yy0J-fAMXw1HVPJa4fCp7ZhmtWuzMfKycHPbIpVRykUgy" +
  "iMlTSgOKPhTxF6Krsy0nYZnytAobvgbSzKT5HnkPG17ve_RY2cUpUL6l5Ayw57qE1gY1b5UPNU5xAqJypJ_WkmNMjmmFIUwH__oVg8ZJqy" +
  "ceCVx3S_nrA8DDreqlZTzLoAz40zSRU9WtqzADFa8nDU04uLwN1zPc7YiidYnozXKLUKNbwIUldAP_roEbERNbBgsSI5E2MwMzMdeZp5lT0" +
  "KGIy04dW57hMv6L0e5Fnm7l9HfalyC4jZWBnoxSDLGq-ZHNG9gq6DGTrojkb1GonQkJIHSw-aLkaLkyUdAoGRnDMpGtjWVDL4_ymiapo0H" +
  "1YGtlOhpaAEhuer_ZJMCfSz5rY-eM6VdoOJVF6qhilny7n-Og5tFT_19Oix9LWD4XwTGvct9RW7KL1uWybQBWnHcTPej90rnTy1_BXXzRM" +
  "8CutIVGlo28Vno8Hl2iKMEi0Npr57R0ee-V2uRHM0x3-eu2LB3Eqm2-yNDeDwo_wtryxwpeFIpezJhji3DagqobHP975BnA8fzPVIj6jJsR" +
  "QDPZBkYc8O52xn6_Thk3Stx9yqg4GM1ldghdbBVT00neTAbs0BmtEpYn0OtQ8sBjIhOf6j3ToPUZ5rs7jjOJ8wTJjkJW2GU14Z8xoqT1CL" +
  "H_t7R1fr8tz7-uL-Zai2yyv3k_5uSuzGfWB6WQ-RZxIwnve_HJLcoe7orVazizToR767SITf0PCk_TneZWEAx_H8A4D8z2L728IEQJvJG95" +
  "P6hBID1iXEt4B_EEAPe5KWUDHgkCNrdZQpaK7EvtLAxIqXzJfCUZ9iBVuG2ACxsomsFU5OwjUoRuRVfSZkHB_HEC6XXI1sg8fHAXljyn4tq" +
  "T4xc6d2Ew_DtVusNpNCZFlh-hkwjTU83ceNgfH_ruiADWaI0MEuZAgKaoHMmRCzcqibswzxXsZ1UaozYjK2uI97wYgK1SFe9jH-d9XRnv15" +
  "2kG7EGTlSAiCfAKrXIsXVhBz-4WgcUr2p9BhUhXtxfS-lVYO7A8JAtTWiPc6j11F2mmLVG9JNrm_hglpTWJA5sk0iMdsuvegZ7CsHCkDgN" +
  "fxQ6UkN5fOU7nz3hIOr3sysEH8mJg7aHoWI9IRUzEmTeCITXCftjW78TSzSQtlddIJEAnV_dqFzHLwZaWUoNCA";

describe("decryptSealedPayload", () => {
  it("decrypts a sources fixture into valid JSON with a manifest URL", () => {
    const result = decryptSealedPayload(FIXTURE_SOURCES) as Record<string, unknown>;
    expect(result).not.toBeNull();
    expect(result).toHaveProperty("streams");
    const streams = result.streams as { url?: string; type?: string }[];
    expect(streams.length).toBeGreaterThanOrEqual(1);
    const hls = streams.find((s) => s.type === "hls" || !s.type);
    expect(hls).toBeDefined();
    expect(hls!.url).toMatch(/\.m3u8$/);
  });

  it("returns null for garbage input", () => {
    expect(decryptSealedPayload("not-a-payload")).toBeNull();
    expect(decryptSealedPayload("v1.AAAA")).toBeNull();
    expect(decryptSealedPayload("")).toBeNull();
  });

  it("returns null for missing v1 prefix", () => {
    expect(decryptSealedPayload("v2.something")).toBeNull();
  });
});

import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        night: "#0B0F19",
        card: "#131A2A",
        card2: "#1A2336",
        line: "#24304A",
        ink: "#F1F5F9",
        mute: "#94A3B8",
        buy: "#10B981",
        sell: "#F43F5E",
        warn: "#F59E0B",
      },
      fontFamily: {
        num: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      keyframes: {
        glow: {
          "0%,100%": { boxShadow: "0 0 0 1px rgba(16,185,129,.9), 0 0 12px rgba(16,185,129,.35)" },
          "50%": { boxShadow: "0 0 0 1px rgba(16,185,129,1), 0 0 22px rgba(16,185,129,.6)" },
        },
      },
      animation: { glow: "glow 2.4s ease-in-out infinite" },
    },
  },
  plugins: [],
};

export default config;

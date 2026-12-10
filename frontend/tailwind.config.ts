import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eef8f2",
          100: "#d6efdf",
          200: "#addfc0",
          300: "#7cc99b",
          400: "#45ad73",
          500: "#22914f",
          600: "#1a8048",
          700: "#137a43",
          800: "#0b5e36",
          900: "#0a4b2c",
          950: "#04281a",
        },
        accent: "#22c55e",
        sun: { 50: "#fff8eb", 100: "#feecc7", 400: "#f9a03f", 500: "#f59e0b", 700: "#b45309" },
        canvas: "#f6f7f6",
        mist: "#f3f4f6",
        ink: {
          DEFAULT: "#1f2937",
          soft: "#374151",
          muted: "#6b7280",
          faint: "#9ca3af",
        },
        line: "#e5e7eb",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(17,24,39,0.04), 0 1px 3px rgba(17,24,39,0.05)",
        lift: "0 18px 40px -20px rgba(17,24,39,0.30)",
      },
    },
  },
  plugins: [],
};
export default config;

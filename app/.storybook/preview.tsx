import type { Preview } from "@storybook/nextjs-vite";

import "../src/app/globals.css";

const preview: Preview = {
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    backgrounds: {
      options: {
        // Matches --color-bg / --color-surface from src/ui/tokens.css.
        dark: { name: "Dark (app bg)", value: "#0A0E14" },
        surface: { name: "Surface", value: "#0E1420" },
        light: { name: "Light", value: "#F5F7FA" },
      },
    },
  },
  // Dark canvas by default — the app is dark-glass only.
  initialGlobals: {
    backgrounds: { value: "dark" },
  },
};

export default preview;

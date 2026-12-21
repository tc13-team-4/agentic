export const themes = { system: "System", light: "Light", dark: "Dark" };
export type Theme = keyof typeof themes;

export const themeKey = "doxa-theme";
export function parseTheme(value: string | null | undefined): Theme {
  return value === "light" || value === "dark" ? value : "system";
}

// Runs before first paint. Without a valid saved choice, CSS follows the system.
export const themeScript = `try{var t=localStorage.getItem("${themeKey}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch{}`;

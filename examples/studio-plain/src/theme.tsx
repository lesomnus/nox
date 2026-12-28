import { createContext, use } from "react";

const Theme = createContext("plain");
export const ThemeProvider = Theme.Provider;
export const useTheme = () => use(Theme);

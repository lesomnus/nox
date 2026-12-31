export const platform: string;
export function platforms(from?: string): string[];
export function bundled(
  name: "nox-studio-server" | "nox-studio-mcp",
  from?: string,
): string | undefined;

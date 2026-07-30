export declare function loadPrompt(name: string): Promise<{
  meta: { name: string; model: string; inputs: string[]; [key: string]: unknown };
  body: string;
}>;
export declare function render(
  prompt: { meta: { name: string; inputs: string[] }; body: string },
  vars: Record<string, string>,
): string;

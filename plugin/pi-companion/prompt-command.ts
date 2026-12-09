import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export function sendPromptCommand(pi: ExtensionAPI, name: string, requirement: string, prompt: string): void {
  const commandLabel = `/${name}`;
  // Axum's bundled Pi uses this metadata for display and restoring queued input.
  const options = {
    deliverAs: "followUp" as const,
    commandLabel,
    commandInput: requirement ? `${commandLabel} ${requirement}` : commandLabel,
  };
  pi.sendUserMessage(prompt, options);
}

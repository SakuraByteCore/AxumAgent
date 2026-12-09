export function stripFastLoaderNodeOptions(options) {
  const tokens = String(options ?? "").match(/(?:[^\s"]|"(?:\\.|[^"\\])*")+/g) ?? [];
  const isFastLoader = value => /(?:^|[\\/])pi-web-fast-loader\.js$/i.test(value.replaceAll('"', ""));
  const kept = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.startsWith("--import=") && isFastLoader(token.slice("--import=".length))) continue;
    if (token === "--import" && i + 1 < tokens.length && isFastLoader(tokens[i + 1])) {
      i++;
      continue;
    }
    kept.push(token);
  }
  return kept.join(" ");
}

export function buildFastLoaderNodeOptions(existingOptions, loaderUrl) {
  // Nested Code invocations must load only their own copy of the SDK hook.
  return [stripFastLoaderNodeOptions(existingOptions), `--import=${JSON.stringify(loaderUrl)}`].filter(Boolean).join(" ");
}

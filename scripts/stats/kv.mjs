/** Valve's text files, which may be UTF-16. */
export const text = (b) =>
  b[0] === 0xff && b[1] === 0xfe ? b.toString("utf16le") : b.toString("utf8");

/** Nested "key" "value" blocks as plain objects. */
export function kv(source) {
  const tokens = [
    ...source
      .replace(/^\s*#base.*$/gm, "")
      .matchAll(/\/\/[^\n]*|"((?:[^"\\]|\\.)*)"|([{}])|\[[^\]]*\]/g),
  ].filter((m) => m[1] !== undefined || m[2]);
  let i = 0;
  const block = () => {
    const out = {};
    while (i < tokens.length) {
      const [, key, brace] = tokens[i++];
      if (brace === "}") return out;
      if (key === undefined) continue;
      const next = tokens[i];
      if (next?.[2] === "{") {
        i++;
        const value = block();
        out[key] =
          typeof out[key] === "object" ? { ...out[key], ...value } : value;
      } else if (next?.[1] !== undefined) out[key] = tokens[i++][1];
    }
    return out;
  };
  return block();
}

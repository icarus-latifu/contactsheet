export const COMPOSER_JS = String.raw`
  // Original snippets always stay intact in image_references. Parse only a
  // working copy, retaining flags the controls don't know (model, seed, etc.).
  function blankPrompt() {
    return { ids: [], subject: "", sref: "", profile: "", extra: "", ratio: "", weight: "" };
  }
  function tokens(text) { return String(text || "").trim().split(/[\s,]+/).filter(Boolean); }
  function uniqueTokens(...values) {
    return Array.from(new Set(values.flatMap(tokens))).join(" ");
  }
  function splitPrompt(text) {
    const draft = blankPrompt();
    const flags = Array.from(text.matchAll(/(?:^|\s)--([a-z][\w-]*)\b/gi));
    draft.subject = text.slice(0, flags[0]?.index ?? text.length).trim();
    for (const [i, match] of flags.entries()) {
      const segment = text.slice(match.index, flags[i+1]?.index ?? text.length);
      const value = segment.slice(match[0].length).trim();
      switch (match[1].toLowerCase()) {
        case "sref": draft.sref = uniqueTokens(draft.sref, value); break;
        case "p": case "profile": case "personalize":
          if (value) draft.profile = uniqueTokens(draft.profile, value);
          else draft.extra += " " + segment.trim();
          break;
        case "ar": case "aspect": draft.ratio = value; break;
        case "sw": draft.weight = value; break;
        default: draft.extra += " " + segment.trim();
      }
    }
    draft.extra = draft.extra.trim();
    return draft;
  }
  function imageStyle(image) {
    const info = image.reference || {};
    const parts = splitPrompt(info.prompt || "");
    const raw = info.sref || parts.sref;
    // Some source exports include a profile flag or a trailing PDF annotation
    // inside the SREF field. Never treat those words as style codes.
    const codeFields = splitPrompt("--sref " + raw.replace(/(\d)--(p|profile|personalize)\s+/gi, "$1 --$2 "));
    const codes = codeFields.sref;
    const style = tokens(codes).filter(token =>
      /^(?:\d+|random)(?:::\d+(?:\.\d+)?)?$/i.test(token) || /^https?:\/\/\S+$/i.test(token));
    // Some Atlas entries index just the first profile of a weighted mix.
    // Keep the complete list from the snippet, excluding the exporter's “new” label.
    let profile = info.profile || parts.profile || codeFields.profile;
    if (info.kind === "atlas" && parts.profile.startsWith(profile + " ")) {
      profile = parts.profile.replace(/\s+new$/i, "");
    }
    return { sref: uniqueTokens(style.join(" ")), profile: uniqueTokens(profile.replace(/^--(?:profile|personalize|p)\s+/i,"")) };
  }
  function draftFor(image) {
    const parts = splitPrompt(image.reference?.prompt || "");
    return { ...parts, ...imageStyle(image), ids: [image.id] };
  }
  function includeStyle(draft, image) {
    if (draft.ids.includes(image.id)) return;
    draft.ids.push(image.id);
    const style = imageStyle(image);
    draft.sref = uniqueTokens(draft.sref, style.sref);
    draft.profile = uniqueTokens(draft.profile, style.profile);
  }
  function excludeStyle(draft, image, remaining) {
    draft.ids = draft.ids.filter(id => id !== image.id);
    const own = imageStyle(image);
    const others = remaining.map(imageStyle);
    for (const key of ["sref", "profile"]) {
      const protectedValues = new Set(others.flatMap(style => tokens(style[key])));
      const removing = new Set(tokens(own[key]));
      draft[key] = tokens(draft[key]).filter(value => !removing.has(value) || protectedValues.has(value)).join(" ");
    }
  }
  function composePrompt(values) {
    const paste = splitPrompt(values.subject);
    const codes = uniqueTokens(paste.sref, values.sref.replace(/^--sref\s+/i, ""));
    const profiles = uniqueTokens(paste.profile, values.profile.replace(/^--(?:profile|personalize|p)\s+/i, ""));
    const weight = values.weight || paste.weight;
    const ratio = values.ratio || paste.ratio;
    // A bare --p enables personalisation without specifying a profile.
    const bare = /(?:^|\s)--(?:profile|personalize|p)(?=\s+--|$)/gi;
    const parameters = [paste.extra, values.extra.trim()].filter(Boolean).join(" ");
    const extra = profiles ? parameters.replace(bare, "").trim() : parameters;
    if (tokens(codes).some(code => !/^(?:random|\d+)(?:::\d+(?:\.\d+)?)?$/i.test(code) && !/^https?:\/\/[^\s/]+\/\S+$/i.test(code))) {
      throw new Error("Use numeric style codes, random or public image URLs. Separate them with spaces.");
    }
    if (tokens(profiles).some(p => !/^[\w-]+(?:::\d+(?:\.\d+)?)?$/.test(p) || p.startsWith("--"))) {
      throw new Error("Check the profile codes. Separate them with spaces.");
    }
    if (weight && (!/^\d+$/.test(weight) || Number(weight) > 1000)) throw new Error("Style weight must be between 0 and 1000.");
    if (ratio && !/^[1-9]\d*:[1-9]\d*$/.test(ratio)) throw new Error("Use whole numbers for the aspect ratio, such as 4:5.");
    if (/(?:^|\s)--(?:sref|profile|personalize|p|ar|aspect|sw)(?:\s|$)/i.test(parameters.replace(bare, ""))) {
      throw new Error("Use the dedicated fields for style, profile, weight and ratio.");
    }
    return [paste.subject, codes && "--sref " + codes, profiles && "--profile " + profiles,
      codes && weight && "--sw " + weight, ratio && "--ar " + ratio, extra].filter(Boolean).join(" ");
  }
`;

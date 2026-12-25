import test from "node:test";
import assert from "node:assert/strict";
import { createContext, runInContext } from "node:vm";
import { COMPOSER_JS } from "../ui/composer.js";

// Exercise the very same functions embedded in the gallery document.
const context = createContext({});
runInContext(COMPOSER_JS, context);
const { blankPrompt, splitPrompt, composePrompt, draftFor, includeStyle, excludeStyle } = context;

test("a source template keeps weighted mixes, multiple profiles, zero weight and unrelated flags", () => {
  const reference = Object.freeze({
    kind: "atlas", sref: "123::2 456::0.5", profile: "alpha",
    prompt: "A landscape --chaos 10 --sref 123::2 456::0.5 --profile alpha beta::2 --sw 0 --ar 4:5 --v 7"
  });
  const draft = draftFor({ id: "style", reference });
  draft.subject = "Garden";
  assert.equal(composePrompt(draft), "Garden --sref 123::2 456::0.5 --profile alpha beta::2 --sw 0 --ar 4:5 --chaos 10 --v 7");
  assert.equal(reference.prompt.startsWith("A landscape"), true);
});

test("the editor separates pasted parameters, removes duplicate codes and keeps bare personalisation", () => {
  const values = splitPrompt("Fish --sref 123 456 --sref 456 --aspect 3:2 --p --no text");
  assert.equal(composePrompt(values), "Fish --sref 123 456 --ar 3:2 --p --no text");
  assert.equal(composePrompt({...blankPrompt(),subject:"Water --sref 123 --p paper --v 7",sref:"123, 789",ratio:"1:1"}),
    "Water --sref 123 789 --profile paper --ar 1:1 --v 7");
});

test("profile flags and PDF annotations inside imported code fields are not styles", () => {
  for (const raw of ["72--p abc", "72 --p abc new", "72 Midjourney"]) {
    const reference = { kind: "atlas", prompt: "Subject --sref " + raw, profile: "abc", sref: raw };
    assert.equal(composePrompt(draftFor({id:"a",reference})), "Subject --sref 72 --profile abc");
  }
});

test("adding and removing images leaves shared codes and manual values intact", () => {
  const draft = {...blankPrompt(), sref:"987"};
  const a = { id:"a", reference:{sref:"123 456", profile:"sky"} };
  const b = { id:"b", reference:{sref:"456 789", profile:"sky"} };
  for (const image of [a,b,a]) includeStyle(draft, image);
  assert.equal(draft.ids.join(), "a,b");
  assert.equal(composePrompt(draft), "--sref 987 123 456 789 --profile sky");
  excludeStyle(draft, a, [b]);
  assert.equal(composePrompt(draft), "--sref 987 456 789 --profile sky");
  excludeStyle(draft, b, []);
  assert.equal(composePrompt(draft), "--sref 987");
});

test("private media and notes never become prompt text", () => {
  const draft = blankPrompt();
  includeStyle(draft, {id:"upload", media_url:"/media/private", post_url:"https://example.org/source",
    reference:{kind:"upload", notes:"Personal", prompt:"Original"}});
  assert.equal(draft.ids.length, 1);
  assert.equal(composePrompt(draft), "");
  draft.subject = "Concrete";
  assert.equal(composePrompt(draft), "Concrete");
  draft.sref = "https://example.com/sample.png";
  assert.equal(composePrompt(draft), "Concrete --sref https://example.com/sample.png");
});

test("invalid mixes, ranges and conflicting extra fields fail before copying", () => {
  const draft = { ...blankPrompt(), subject:"Garden", sref:"random", weight:"1000" };
  assert.equal(composePrompt(draft), "Garden --sref random --sw 1000");
  for (const invalid of [{weight:"-1"},{weight:"1001"},{weight:"0.1"},{ratio:"1:0"},{ratio:"1.5:2"},
    {sref:"/media/private"},{sref:"123::wrong"},{profile:"--v 7"},{extra:"--ar 1:1"},{extra:"--sref"}]) {
    assert.throws(() => composePrompt({...draft, ...invalid}));
  }
});

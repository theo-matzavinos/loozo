import assert from "node:assert/strict";
import { test } from "node:test";
import { ɵ$localize as angular } from "@angular/localize";
import { segmentMessage } from "@loozo/angular-router/_generation";

// Each import is a fresh module instance, so each case installs into the globalThis it sets up.
let instance = 0;

async function install(existing) {
  if (existing === undefined) {
    delete globalThis.$localize;
  } else {
    globalThis.$localize = existing;
  }

  instance += 1;
  await import(`../dist/source-text.js?case=${instance}`);

  return globalThis.$localize;
}

// Evaluates one tagged template with `tag` as its `$localize`.
function evaluate(tag, template, values = {}) {
  return new Function("$localize", ...Object.keys(values), `return ${template};`)(
    tag,
    ...Object.values(values),
  );
}

test("the installed tag gives Angular's own output for every router segment message", async () => {
  const tag = await install(undefined);

  for (const word of [
    "sign-in",
    "anmelden",
    "ä",
    "(x)",
    "a:b",
    "back`tick",
    "back\\slash",
    "dollar${brace}",
    "dollar$",
    "line\nbreak",
    " ",
  ]) {
    const message = segmentMessage(word);

    assert.equal(evaluate(tag, message), word, message);
    assert.equal(evaluate(tag, message), evaluate(angular, message), message);
  }
});

test("expressions, escaped colons and plain templates join as Angular's tag joins them", async () => {
  const tag = await install(undefined);
  const values = { name: "Ada", count: 3, date: new Date(0) };

  for (const template of [
    "$localize`plain`",
    "$localize`:meaning|description@@id:Hello ${name}:INTERPOLATION:, ${count}:COUNT: new`",
    "$localize`:@@id:\\:starts with a colon`",
    "$localize`:a\\:b@@id:escaped colon in the block`",
    "$localize`${name}${count}`",
    "$localize`${date}`",
    "$localize``",
  ]) {
    assert.equal(evaluate(tag, template, values), evaluate(angular, template, values), template);
  }

  assert.throws(() => evaluate(tag, "$localize`:unterminated`"), /Unterminated \$localize/);
});

test("a translate hook applies first, as loadTranslations attaches it", async () => {
  const tag = await install(undefined);
  const hook = (parts, expressions) => {
    const translated = Object.assign(["Hallo ", ""], { raw: ["Hallo ", ""] });

    return [translated, [expressions[0]]];
  };

  tag.translate = hook;
  angular.translate = hook;

  try {
    const template = "$localize`:@@greeting:Hello ${name}`";

    assert.equal(evaluate(tag, template, { name: "Ada" }), "Hallo Ada");
    assert.equal(
      evaluate(tag, template, { name: "Ada" }),
      evaluate(angular, template, { name: "Ada" }),
    );
  } finally {
    delete angular.translate;
  }
});

test("an existing tag is kept, and an existing { locale } object is replaced keeping its locale", async () => {
  const existing = () => "existing";

  assert.equal(await install(existing), existing);

  const tag = await install({ locale: "de" });

  assert.equal(typeof tag, "function");
  assert.equal(tag.locale, "de");
  assert.equal(evaluate(tag, segmentMessage("sign-in")), "sign-in");

  assert.equal((await install({})).locale, undefined);
});

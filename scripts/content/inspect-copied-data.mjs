#!/usr/bin/env node

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const files = ["原版红警单位数据.md", "尤复红警单位数据.md"];
let failed = false;

for (const file of files) {
  const bytes = await readFile(file);
  const text = bytes.toString("utf8");
  const hasIniBody = /^\s*\[[^\]]+]\s*$/m.test(text) && /^\s*[^;\r\n=]+\s*=.+$/m.test(text);
  const listedRules = [...text.matchAll(/<td>(rules(?:md)?\.ini)<\/td><td>text<\/td><td>(\d+)<\/td>/gi)]
    .map((match) => ({ name: match[1], listedBytes: Number(match[2]) }));

  const report = {
    file,
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    kind: hasIniBody ? "ini-content" : "file-inventory-ocr",
    listedRules,
    importableAsUnitData: hasIniBody,
  };

  process.stdout.write(`${JSON.stringify(report)}\n`);
  if (!hasIniBody) failed = true;
}

if (failed) {
  process.stderr.write(
    "Copied Markdown contains an XCC file inventory, not rules.ini/rulesmd.ini unit sections.\n",
  );
  process.exitCode = 2;
}


#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createPreviewServer } from "./server-app.mjs";

const PORT = Number(process.env.PORT ?? 4173);
const CONTENT_PATH = resolve("apps/preview/data/preview-units.json");
const content = JSON.parse(await readFile(CONTENT_PATH, "utf8"));
const server = createPreviewServer({ content });

server.listen(PORT, "127.0.0.1", () => {
  process.stdout.write(`红警猜单位预览版：http://127.0.0.1:${PORT}\n`);
});

import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readModel } from "../server/models.js";

test("a model with other content than expected is neither used nor kept", async (context) => {
  const cache = await mkdtemp(join(tmpdir(), "alambicv-"));
  context.after(() => rm(cache, { recursive: true }));
  const fetchFile = async () => Buffer.from("something else");
  await assert.rejects(readModel("es-en/model.bin", { fetchFile, cache }), /Unexpected content/);
  assert.deepEqual(await readdir(cache), []);
});

test("only the models of the list can be asked for", async () => {
  await assert.rejects(readModel("../../package.json"), /Unknown model/);
});

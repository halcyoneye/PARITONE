import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory, IDBKeyRange, IDBObjectStore } from "fake-indexeddb";
const result = (request) =>
  new Promise((ok, no) => {
    request.onsuccess = () => ok(request.result);
    request.onerror = () => no(request.error);
  });
for (const version of [4, 5, 6])
  test(`v${version} to v7: resume an interrupted sweep, preserve a referenced asset`, async () => {
    globalThis.indexedDB = new IDBFactory();
    globalThis.IDBKeyRange = IDBKeyRange;
    const r = indexedDB.open("paritone", version);
    r.onupgradeneeded = () => {
      const tables = Object.fromEntries(
        [
          "assets",
          "projects",
          "summaries",
          "trash",
          "drafts",
          "migrations",
        ].map((k) => [k, r.result.createObjectStore(k, { keyPath: "id" })]),
      );
      tables.summaries.createIndex("updatedAt", "updatedAt");
      const blob = new Blob(["x"]);
      for (let i = 0; i < 300; i++) {
        const id = "a" + String(i).padStart(3, "0");
        tables.assets.put({ id, blob });
        if (version >= 5)
          tables.migrations.put({ id: "asset:" + id, bytes: 1 });
      }
      tables.drafts.put({
        id: "current",
        project: { source: { assetId: "a012" }, reference: null },
      });
      if (version >= 5)
        tables.migrations.put({ id: "draft:current", assetIds: ["a012"] });
    };
    (await result(r)).close();
    const api = await import(`../src/core/project-repository.ts?v=${version}`);
    const get = IDBObjectStore.prototype.getAllKeys;
    let batches = 0;
    IDBObjectStore.prototype.getAllKeys = function (...args) {
      if (this.name === "assets" && args[1] === 128 && ++batches === 2)
        throw Error("simulated interruption");
      return get.apply(this, args);
    };
    try {
      await assert.rejects(api.expireTrash(), /interruption/);
    } finally {
      IDBObjectStore.prototype.getAllKeys = get;
    }
    const db = await result(indexedDB.open("paritone"));
    const read = (store, fn) =>
      result(fn(db.transaction(store).objectStore(store)));
    assert.equal(await read("assets", (s) => s.count()), 173);
    assert.equal(
      (await read("migrations", (s) => s.get("gc:v7"))).after,
      "a127",
    );
    await api.expireTrash();
    assert.deepEqual(await read("assets", (s) => s.getAllKeys()), ["a012"]);
    assert.equal(await read("migrations", (s) => s.get("gc:v7")), undefined);
    db.close();
  });

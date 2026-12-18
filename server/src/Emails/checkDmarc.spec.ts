import assert from "node:assert/strict";
import { promises as dns } from "node:dns";
import { test } from "node:test";
import { checkDmarc } from "./checkDmarc";

void test("DMARC uses the From domain and honors direct and inherited policies", async (context) => {
  const records = new Map<string, string[][]>([
    ["_dmarc.example.com", [["v=DMARC1; p=reject"]]],
  ]);
  context.mock.method(dns, "resolve", (name: string) => {
    const record = records.get(name);
    if (record) return Promise.resolve(record);
    return Promise.reject(
      Object.assign(new Error("No TXT record"), { code: "ENODATA" }),
    );
  });
  const checkSender = () =>
    checkDmarc(
      "https://dashboard.example.org",
      "Planning <auth@planning.example.com>",
    );
  await checkSender();

  records.set("_dmarc.example.com", [["v=DMARC1; p=reject; sp=none"]]);
  await assert.rejects(checkSender, /must be reject or quarantine/);
  records.set("_dmarc.planning.example.com", [["v=DMARC1; p=quarantine"]]);
  await checkSender();

  records.set("_dmarc.example.com", [["v=DMARC1; p=reject"]]);
  records.set("_dmarc.planning.example.com", [["v=DMARC1; p=none"]]);
  await assert.rejects(checkSender, /must be reject or quarantine/);
});

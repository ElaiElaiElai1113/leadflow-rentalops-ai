// Run the very same Apps Script entry point against a transaction snapshot.
const fs = require("node:fs");
const vm = require("node:vm");
const { rows, input } = JSON.parse(fs.readFileSync(0, "utf8"));
let appended;
const sheet = {
  getDataRange: () => ({ getValues: () => rows }),
  appendRow: (row) => {
    appended = row;
  },
};
const runtime = {
  ContentService: {
    createTextOutput: (text) => ({ setMimeType: () => JSON.parse(text) }),
    MimeType: { JSON: "json" },
  },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: (key) => (key === "SECRET" ? "local" : "demo"),
    }),
  },
  SpreadsheetApp: {
    openById: () => ({ getSheetByName: (name) => name === "Leads" && sheet }),
    flush() {},
  },
  // The calling Postgres transaction holds the write lock.
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
};
vm.runInNewContext(fs.readFileSync(__dirname + "/Leads.gs", "utf8"), runtime);
const result = runtime.doPost({
  postData: { contents: JSON.stringify(input) },
});
process.stdout.write(JSON.stringify({ result, appended }));

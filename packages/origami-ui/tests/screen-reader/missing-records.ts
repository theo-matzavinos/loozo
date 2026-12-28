import { existsSync } from "node:fs";
import { stripVTControlCharacters } from "node:util";
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";
import { reader, recordPath, writeRecord } from "./speech-record.js";
import type { SpeechRecord } from "./speech-record.js";

/**
 * Writes a record for every attempt whose test wrote none: its `run` fixture never started,
 * because the reader or the browser failed to, so the summary and artifact still show it.
 */
export default class MissingRecords implements Reporter {
  onTestEnd(test: TestCase, result: TestResult): void {
    // The config gives every project its browser.
    const browser = test.parent.project()!.use.browserName!;
    const record: SpeechRecord = {
      scenario: test.title,
      attempt: test.repeatEachIndex + 1,
      reader,
      browser,
      versions: null,
      status: result.status,
      steps: [],
      checks: [],
      log: null,
      note: "The test wrote no record: its reader or browser didn't start.",
    };

    if (result.error?.message !== undefined) {
      record.error = stripVTControlCharacters(result.error.message);
    }

    if (!existsSync(recordPath(record))) {
      writeRecord(record);
    }
  }
}

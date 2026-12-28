import { ErrorHandler, Service } from "@angular/core";

/** Records what reaches the application's `ErrorHandler`, by error type and message. */
@Service({ autoProvided: false })
export class RecordingErrors extends ErrorHandler {
  readonly records: { name: string; message: string }[] = [];

  override handleError(error: unknown): void {
    if (error instanceof Error) {
      this.records.push({ name: error.name, message: error.message });
    } else {
      this.records.push({ name: typeof error, message: String(error) });
    }
  }
}

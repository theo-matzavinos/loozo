import { Component, afterNextRender, computed, signal } from "@angular/core";
import { injectMutation, injectQuery } from "@tanstack/angular-query";
import { injectRoute, type Remote } from "./route.generated";

type Upload = Awaited<ReturnType<Remote["uploads"]["add"]>>;
type SavedFile = Awaited<ReturnType<Remote["uploads"]["last"]>>[number];

async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  let hex = "";

  for (const byte of new Uint8Array(digest)) {
    hex += byte.toString(16).padStart(2, "0");
  }

  return hex;
}

function size(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  return `${Math.round(bytes / 1024)} KB`;
}

@Component({
  selector: "launch-uploads",
  // The file input fits its column, each saved file's details wrap and its hash breaks
  // anywhere, as do the stored files' names and the Check status, so nothing scrolls sideways
  // on a narrow screen.
  styles: `
    #upload-label,
    #upload-files {
      box-sizing: border-box;
      max-width: 100%;
    }
    #upload-chosen,
    #upload-status {
      overflow-wrap: anywhere;
    }
    #upload-files-saved li {
      flex-wrap: wrap;
      gap: 0.25rem 0.5rem;
    }
    #upload-files-saved li > * {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .saved-file,
    #saved-status {
      overflow-wrap: anywhere;
    }
    /* Each saved row wraps its size and actions below a name that keeps a readable width; the
       name takes the free space, with or without a preview before it. */
    #saved-files li {
      flex-wrap: wrap;
      gap: 0.5rem 1rem;
    }
    .saved-name {
      flex: 1 1 10rem;
    }
  `,
  template: `
    <h1>Uploads</h1>
    <form (submit)="upload($event)">
      <label for="upload-label">Label</label>
      <input
        id="upload-label"
        name="label"
        type="text"
        required
        [value]="label()"
        (input)="editLabel($event)"
        [disabled]="add.isPending()"
      />
      <label for="upload-files">Files</label>
      <input
        id="upload-files"
        name="files"
        type="file"
        multiple
        (change)="chooseFiles($event)"
        [disabled]="add.isPending()"
        aria-describedby="upload-status"
      />
      @if (chosen().length > 0) {
        <p id="upload-chosen">{{ chosenNames() }}</p>
      }
      <!-- Disabled until the app runs: a native submit would put the label and file names in
        the page's URL and upload nothing. -->
      <button type="submit" id="upload" [disabled]="!hydrated() || add.isPending()">Upload</button>
    </form>
    <p id="upload-status" role="status" aria-live="polite">{{ status() }}</p>
    @if (saved(); as upload) {
      <ul id="upload-files-saved">
        @for (file of upload.files; track $index) {
          <li>
            <span class="upload-name">{{ file.name }}</span> ·
            <span class="upload-size" [attr.data-bytes]="file.size">{{
              formatSize(file.size)
            }}</span>
            · <span class="upload-type">{{ file.type || "no type" }}</span> ·
            <span class="upload-modified" [attr.data-modified]="file.lastModified">{{
              file.lastModified
            }}</span>
            · <code class="upload-sha256">{{ file.sha256 }}</code>
          </li>
        }
      </ul>
      <p id="upload-middleware">
        {{ upload.middlewareSawFiles ? "Middleware saw files" : "Middleware didn't see files" }}
      </p>
    }
    <h2 id="saved-files-title">Saved files</h2>
    @if (last.data(); as files) {
      @if (files.length === 0) {
        <p id="saved-files-empty">No files saved yet.</p>
      } @else {
        <ul id="saved-files" aria-labelledby="saved-files-title">
          @for (file of files; track file.id) {
            <li class="saved-file" [attr.data-id]="file.id" [attr.data-type]="file.type">
              @if (isImage(file)) {
                <img
                  class="saved-preview"
                  [src]="content.url({ id: file.id })"
                  alt=""
                  width="48"
                  height="48"
                />
              }
              <span class="saved-name">{{ nameOf(file) }}</span>
              <span class="saved-size">({{ formatSize(file.size) }})</span>
              <a
                class="saved-download"
                [href]="content.url({ id: file.id })"
                download
                [attr.aria-label]="'Download ' + nameOf(file)"
                >Download</a
              >
              <button
                type="button"
                class="saved-check"
                (click)="check(file)"
                [attr.aria-label]="'Check ' + nameOf(file)"
              >
                Check
              </button>
            </li>
          }
        </ul>
      }
    }
    <p
      id="saved-status"
      role="status"
      aria-live="polite"
      [attr.data-finished-checks]="finishedChecks()"
    >
      {{ checkStatus() }}
    </p>
  `,
})
export default class Uploads {
  readonly #route = injectRoute();
  readonly add = injectMutation(() => this.#route.queries.uploads.add.mutationOptions());
  readonly last = injectQuery(() => this.#route.queries.uploads.last.queryOptions());
  readonly content = this.#route.remote.uploads.content;
  readonly checkStatus = signal("");
  // Counts Checks, so only the latest one sets the status.
  #checks = 0;
  // Checks that finished, the ignored ones included; the verifier waits on it.
  readonly finishedChecks = signal(0);
  readonly label = signal("");
  readonly chosen = signal<readonly File[]>([]);
  readonly chosenNames = computed(() =>
    this.chosen()
      .map((file) => file.name)
      .join(", "),
  );
  readonly status = signal("Choose files to upload.");
  readonly saved = signal<Upload | null>(null);
  readonly formatSize = size;
  // Only the browser runs it: the server-rendered form can't submit before the app does.
  readonly hydrated = signal(false);

  constructor() {
    afterNextRender(() => {
      this.hydrated.set(true);
    });
  }

  editLabel(event: Event): void {
    this.label.set((event.target as HTMLInputElement).value);
  }

  chooseFiles(event: Event): void {
    this.chosen.set([...((event.target as HTMLInputElement).files ?? [])]);
  }

  async upload(event: Event): Promise<void> {
    event.preventDefault();

    const files = this.chosen();

    this.status.set(`Uploading ${files.length} ${files.length === 1 ? "file" : "files"}…`);

    try {
      const upload = await this.add.mutateAsync({ label: this.label(), files });
      const names = upload.files.map((file) => `${file.name} (${size(file.size)})`);

      this.saved.set(upload);
      this.status.set(`Saved ${names.join(", ")}`);
    } catch (error) {
      this.saved.set(null);
      this.status.set(this.#failure(error));
    }
  }

  isImage(file: SavedFile): boolean {
    return file.type.startsWith("image/");
  }

  nameOf(file: SavedFile): string {
    return file.name || "Unnamed file";
  }

  // Fetches the file as a Blob and compares its digest with the one saved with it. The status
  // describes only the latest Check: an earlier one that finishes later is ignored.
  async check(file: SavedFile): Promise<void> {
    const name = this.nameOf(file);
    const current = ++this.#checks;

    this.checkStatus.set(`Checking ${name}…`);

    const outcome = await this.#checkOutcome(file, name);

    if (current === this.#checks) {
      this.checkStatus.set(outcome);
    }

    this.finishedChecks.update((count) => count + 1);
  }

  async #checkOutcome(file: SavedFile, name: string): Promise<string> {
    try {
      const blob = await this.content({ id: file.id });
      const digest = await sha256(blob);
      const bytes = blob.size.toLocaleString("en-US");

      if (digest === file.sha256) {
        return `${name}: ${bytes} bytes, SHA-256 matches`;
      }

      return `${name}: ${bytes} bytes, SHA-256 doesn't match`;
    } catch (error) {
      const isMissing = this.content.isError(error) && error.code === "MISSING";

      if (isMissing) {
        return `${name} is no longer stored`;
      }

      return `Couldn't load ${name}. Try again.`;
    }
  }

  #failure(error: unknown): string {
    const add = this.#route.remote.uploads.add;

    // Also a refusal the host's transport cut short, such as an oversized upload without a
    // declared length: the 413 frame may never arrive.
    if (!add.isError(error)) {
      return "Upload failed. Try again.";
    }

    if (error.code === "INVALID_INPUT") {
      const messages: string[] = [];

      for (const issue of error.data.issues) {
        const message = issue.message.trim();

        // A blank message would leave the status blank.
        if (message === "") {
          continue;
        }

        if (issue.path.length === 0) {
          messages.push(message);
        } else {
          messages.push(`${issue.path.join(".")}: ${message}`);
        }
      }

      // A malformed request has no issues to show, and blank ones show nothing.
      if (messages.length === 0) {
        return "Upload failed. Try again.";
      }

      return messages.join(" ");
    }

    if (error.code === "PAYLOAD_TOO_LARGE") {
      return "Those files are over the 10 MB upload limit.";
    }

    return "Upload failed. Try again.";
  }
}

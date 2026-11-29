import { Component, afterNextRender, computed, signal } from "@angular/core";
import { injectMutation } from "@tanstack/angular-query";
import { injectRoute, type Remote } from "./route.generated";

type Upload = Awaited<ReturnType<Remote["uploads"]["add"]>>;

function size(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  return `${Math.round(bytes / 1024)} KB`;
}

@Component({
  selector: "launch-uploads",
  // The file input fits its column, each saved file's details wrap and its hash breaks
  // anywhere, so nothing scrolls sideways on a narrow screen.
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
  `,
})
export default class Uploads {
  readonly #route = injectRoute();
  readonly add = injectMutation(() => this.#route.queries.uploads.add.mutationOptions());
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

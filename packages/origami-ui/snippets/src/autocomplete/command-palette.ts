import { Component, computed, signal } from "@angular/core";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
  OrigamiAutocompleteList,
} from "@loozo/origami-ui/autocomplete";
import {
  OrigamiDialog,
  OrigamiDialogContent,
  OrigamiDialogTrigger,
} from "@loozo/origami-ui/dialog";

type Command = { readonly id: string; readonly title: string };
type Group = { readonly name: string; readonly commands: readonly Command[] };

const groups: readonly Group[] = [
  {
    name: "Documents",
    commands: [
      { id: "new", title: "New document" },
      { id: "open", title: "Open document" },
    ],
  },
  {
    name: "Workspace",
    commands: [
      { id: "invite", title: "Invite people" },
      { id: "settings", title: "Open settings" },
    ],
  },
];

// A command palette: an always-shown inline List in a Dialog, so an empty query lists every
// command and the first one is highlighted. Opening the Dialog clears the query, and the
// Autocomplete is mounted while the Dialog's Content is open, so each opening starts from an empty
// query and the first row.
@Component({
  selector: "app-command-palette",
  imports: [
    OrigamiDialog,
    OrigamiDialogTrigger,
    OrigamiDialogContent,
    OrigamiAutocomplete,
    OrigamiAutocompleteInput,
    OrigamiAutocompleteList,
    OrigamiAutocompleteItem,
  ],
  template: `
    <div ogDialog [(open)]="open" (openChange)="opened($event)">
      <button ogDialogTrigger>Commands</button>
      <dialog ogDialogContent #content="ogDialogContent" aria-label="Command palette">
        @if (content.state.open()) {
          <div ogAutocomplete autoHighlight [(value)]="query">
            <input ogAutocompleteInput aria-label="Search commands" placeholder="Type a command" />
            <div ogAutocompleteList class="list">
              @for (group of matches(); track group.name) {
                <div role="group" [attr.aria-labelledby]="'palette-' + group.name">
                  <div [id]="'palette-' + group.name" role="presentation" class="heading">
                    {{ group.name }}
                  </div>
                  @for (command of group.commands; track command.id) {
                    <div ogAutocompleteItem (chosen)="run(command)">{{ command.title }}</div>
                  }
                </div>
              }
            </div>
            <p role="status">{{ matches().length ? "" : "No commands found" }}</p>
          </div>
        }
      </dialog>
    </div>
    <p>Ran: {{ ran() ?? "nothing yet" }}</p>
  `,
  styles: `
    .list {
      max-block-size: 15rem;
      overflow-y: auto;
    }

    .heading {
      padding: 0.25rem 0.5rem;
      font-size: 0.875em;
      opacity: 0.7;
    }

    [ogAutocompleteItem] {
      padding: 0.25rem 0.5rem;
      cursor: default;
    }

    [ogAutocompleteItem][data-active] {
      background: color-mix(in srgb, currentColor 15%, transparent);
    }
  `,
})
export class CommandPalette {
  readonly open = signal(false);
  readonly query = signal("");
  readonly ran = signal<string | null>(null);

  /** The groups with at least one command matching the query, each with only its matches. */
  readonly matches = computed(() => {
    const query = this.query().trim().toLowerCase();

    return groups
      .map((group) => ({
        ...group,
        commands: group.commands.filter((command) => command.title.toLowerCase().includes(query)),
      }))
      .filter((group) => group.commands.length > 0);
  });

  /** Each opening starts from an empty query, however the last one closed. */
  opened(open: boolean): void {
    if (open) {
      this.query.set("");
    }
  }

  run(command: Command): void {
    this.ran.set(command.title);
    this.open.set(false);
  }
}

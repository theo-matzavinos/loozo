import { Component, computed, signal } from "@angular/core";
import {
  OrigamiAutocomplete,
  OrigamiAutocompleteInput,
  OrigamiAutocompleteItem,
  OrigamiAutocompleteList,
} from "@loozo/origami-ui/autocomplete";

type Command = { readonly id: string; readonly title: string };

const commands: readonly Command[] = [
  { id: "new", title: "New document" },
  { id: "open", title: "Open document" },
  { id: "share", title: "Share document" },
  { id: "settings", title: "Open settings" },
];

// An inline List under the input, shown while the request stands. Its items have no value, so
// choosing one keeps the text and only runs the command through `chosen`.
@Component({
  selector: "app-command-suggestions",
  imports: [
    OrigamiAutocomplete,
    OrigamiAutocompleteInput,
    OrigamiAutocompleteList,
    OrigamiAutocompleteItem,
  ],
  template: `
    <div ogAutocomplete autoHighlight #ac="ogAutocomplete" [(value)]="query">
      <input ogAutocompleteInput aria-label="Search commands" placeholder="Type a command" />
      @if (ac.state.open()) {
        <div ogAutocompleteList class="list">
          @for (command of matches(); track command.id) {
            <div ogAutocompleteItem (chosen)="ran.set(command.title)">{{ command.title }}</div>
          }
        </div>
      }
    </div>
    <p>Ran: {{ ran() ?? "nothing yet" }}</p>
  `,
  styles: `
    .list {
      max-inline-size: 20rem;
      padding: 0.25rem;
      border: 1px solid currentColor;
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
export class CommandSuggestions {
  readonly query = signal("");
  readonly ran = signal<string | null>(null);
  readonly matches = computed(() => {
    const query = this.query().trim().toLowerCase();

    return commands.filter((command) => command.title.toLowerCase().includes(query));
  });
}

import { Component } from "@angular/core";
import { injectRoute } from "./route.generated.js";

@Component({
  template: `<p id="team-notes">
    Team notes <span id="team-notes-id">{{ route.params().id }}</span>
  </p>`,
})
export default class TeamNotes {
  readonly route = injectRoute();
}

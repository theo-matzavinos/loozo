import { Component } from "@angular/core";
import { injectRoute } from "./route.generated.js";

@Component({
  template: `<p id="notice">
    Notice <span id="notice-id">{{ route.params().id }}</span>
  </p>`,
})
export default class Notice {
  readonly route = injectRoute();
}

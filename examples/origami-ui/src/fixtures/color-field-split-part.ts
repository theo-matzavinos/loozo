import { Component, afterNextRender, signal } from "@angular/core";
import { OrigamiColorField, OrigamiColorFieldInput } from "@loozo/origami-ui/color";

/** CP50: the split fixture's field, in its own chunk so a test can hold it while dormant. */
@Component({
  selector: "acceptance-color-field-split-part",
  imports: [OrigamiColorField, OrigamiColorFieldInput],
  template: `
    <div ogColorField>
      <input
        ogColorFieldInput
        aria-label="Split colour field"
        data-testid="split-input"
        [attr.data-attached]="attached()"
      />
    </div>
  `,
})
export class ColorFieldSplitPart {
  protected readonly attached = signal(false);

  constructor() {
    afterNextRender(() => this.attached.set(true));
  }
}

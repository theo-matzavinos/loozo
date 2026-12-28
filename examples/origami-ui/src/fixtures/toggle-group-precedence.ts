import { Component, Directive, inject, signal } from "@angular/core";
import {
  OrigamiToggleGroupMultiple,
  OrigamiToggleGroupMultipleOptions,
  OrigamiToggleGroupState,
  OrigamiToggleGroupItem,
  type OrigamiToggleGroupOrientation,
} from "@loozo/origami-ui/toggle-group";

// U5 precedence: whole replacement Multiple root Options win over the composed root's own inputs,
// bound through the consumer's exposed host-directive inputs.

@Directive({
  selector: "[precedenceExistingMultiple]",
  exportAs: "precedenceExistingMultiple",
  hostDirectives: [
    {
      directive: OrigamiToggleGroupMultiple,
      inputs: ["value", "disabled", "orientation"],
      outputs: ["valueChange"],
    },
  ],
  providers: [OrigamiToggleGroupMultipleOptions.provideExisting(() => PrecedenceExistingMultiple)],
})
export class PrecedenceExistingMultiple implements OrigamiToggleGroupMultipleOptions {
  readonly value = signal<readonly string[]>(["one"]);
  readonly disabled = signal(false);
  readonly orientation = signal<OrigamiToggleGroupOrientation>("vertical");
  readonly state = inject(OrigamiToggleGroupState);
}

@Directive({ selector: "[toggleGroupPrecedenceProbe]", exportAs: "toggleGroupPrecedenceProbe" })
export class ToggleGroupPrecedenceProbe {
  readonly state = inject(OrigamiToggleGroupState);
}

@Component({
  selector: "acceptance-toggle-group-precedence",
  imports: [PrecedenceExistingMultiple, OrigamiToggleGroupItem, ToggleGroupPrecedenceProbe],
  host: { "data-toggle-group-case": "multiple-precedence" },
  // The root's own inputs deliberately contradict the replacement.
  template: `
    <h2>ToggleGroup replacement precedence</h2>
    <div
      precedenceExistingMultiple
      #consumer="precedenceExistingMultiple"
      [value]="direct"
      [disabled]="true"
      orientation="horizontal"
      (valueChange)="outputs.update(increment)"
      aria-label="Multiple precedence"
      data-role="root"
    >
      <button ogToggleGroupItem value="one" data-role="one">One</button>
      <button ogToggleGroupItem value="two" data-role="two">Two</button>
      <span toggleGroupPrecedenceProbe #probe="toggleGroupPrecedenceProbe"></span>
    </div>
    <output data-role="value">{{ consumer.value() }}</output>
    <output data-role="disabled">{{ consumer.state.disabled() }}</output>
    <output data-role="shared">{{ consumer.state === probe.state }}</output>
    <button
      type="button"
      data-role="disable"
      (click)="consumer.disabled.set(!consumer.disabled())"
    >
      Disable
    </button>
    <button type="button" data-role="external" (click)="consumer.value.set(['one'])">
      External value
    </button>
    <output data-role="outputs">{{ outputs() }}</output>
  `,
})
export class ToggleGroupPrecedence {
  readonly direct: readonly string[] = ["direct"];
  readonly outputs = signal(0);
  readonly increment = (value: number): number => value + 1;
}

import { Component, Directive, computed, inject, input, signal } from "@angular/core";
import { disabled, form, validate } from "@angular/forms/signals";
import type { FieldTree } from "@angular/forms/signals";
import {
  OrigamiFieldset,
  OrigamiFieldsetDescription,
  OrigamiFieldsetDescriptionOptions,
  OrigamiFieldsetError,
  OrigamiFieldsetErrorOptions,
  OrigamiFieldsetLegend,
  OrigamiFieldsetLegendOptions,
  OrigamiFieldsetOptions,
  OrigamiFieldsetState,
} from "@loozo/origami-ui/fieldset";

// FS14. Consumer parts composing the Fieldset's through `hostDirectives` and replacing their whole
// Options: the root exposes the Fieldset's own `field` input, which the replacement ignores, and
// takes the effective tree from its own `appTree`; the Legend exposes its own `id`, which the
// replacement ignores, and derives the effective ID from `appLegend`; a Description
// (`provideFactory`) and an Error (`provideExisting`) do the same from `appHint` and
// `appGroupError`. A second group uses each token's other provider: a root and a Legend through
// `provideFactory`, a Description through `provideExisting`, an Error through `provideFactory`.
// Every exposed own `field` is a disabled decoy, so a fallback to it is visible, also once the
// replacement tree is cleared. The section swaps the replacement tree between an invalid touched
// group, a disabled one and none, and renames the parts' shared key.

/** A fieldset whose tree is the consumer's `appTree`, whatever the exposed `field` says. */
@Directive({
  selector: "fieldset[appAddressGroup]",
  exportAs: "appAddressGroup",
  hostDirectives: [{ directive: OrigamiFieldset, inputs: ["field"] }],
  providers: [OrigamiFieldsetOptions.provideExisting(() => AppAddressGroup)],
})
export class AppAddressGroup implements OrigamiFieldsetOptions {
  readonly field = input<FieldTree<unknown> | undefined>(undefined, { alias: "appTree" });
  readonly state = inject(OrigamiFieldsetState);
}

/** A Legend whose ID derives from `appLegend`, whatever the exposed `id` says. */
@Directive({
  selector: "[appLegend]",
  hostDirectives: [{ directive: OrigamiFieldsetLegend, inputs: ["id"] }],
  providers: [OrigamiFieldsetLegendOptions.provideExisting(() => AppLegend)],
})
export class AppLegend implements OrigamiFieldsetLegendOptions {
  readonly key = input.required<string>({ alias: "appLegend" });
  readonly id = computed(() => `app-legend-${this.key()}`);
}

/** A Description whose ID derives from `appHint` through a factory, whatever the exposed `id` says. */
@Directive({
  selector: "[appHint]",
  hostDirectives: [{ directive: OrigamiFieldsetDescription, inputs: ["id"] }],
  providers: [
    OrigamiFieldsetDescriptionOptions.provideFactory(() => {
      const hint = inject(AppHint);

      return { id: computed(() => `app-hint-${hint.key()}`) };
    }),
  ],
})
export class AppHint {
  readonly key = input.required<string>({ alias: "appHint" });
}

/** An Error whose ID derives from `appGroupError`, whatever the exposed `id` says. */
@Directive({
  selector: "[appGroupError]",
  hostDirectives: [{ directive: OrigamiFieldsetError, inputs: ["id"] }],
  providers: [OrigamiFieldsetErrorOptions.provideExisting(() => AppGroupError)],
})
export class AppGroupError implements OrigamiFieldsetErrorOptions {
  readonly key = input.required<string>({ alias: "appGroupError" });
  readonly id = computed(() => `app-error-${this.key()}`);
}

/** A fieldset whose tree comes from `appFactoryTree` through a factory. */
@Directive({
  selector: "fieldset[appFactoryGroup]",
  exportAs: "appFactoryGroup",
  hostDirectives: [{ directive: OrigamiFieldset, inputs: ["field"] }],
  providers: [
    OrigamiFieldsetOptions.provideFactory(() => {
      const group = inject(AppFactoryGroup);

      return { field: computed(() => group.tree()) };
    }),
  ],
})
export class AppFactoryGroup {
  readonly tree = input<FieldTree<unknown> | undefined>(undefined, { alias: "appFactoryTree" });
  readonly state = inject(OrigamiFieldsetState);
}

/** A Legend whose ID derives from `appFactoryLegend` through a factory. */
@Directive({
  selector: "[appFactoryLegend]",
  hostDirectives: [{ directive: OrigamiFieldsetLegend, inputs: ["id"] }],
  providers: [
    OrigamiFieldsetLegendOptions.provideFactory(() => {
      const legend = inject(AppFactoryLegend);

      return { id: computed(() => `alt-legend-${legend.key()}`) };
    }),
  ],
})
export class AppFactoryLegend {
  readonly key = input.required<string>({ alias: "appFactoryLegend" });
}

/** A Description that is its own existing Options, its ID derived from `appExistingHint`. */
@Directive({
  selector: "[appExistingHint]",
  hostDirectives: [{ directive: OrigamiFieldsetDescription, inputs: ["id"] }],
  providers: [OrigamiFieldsetDescriptionOptions.provideExisting(() => AppExistingHint)],
})
export class AppExistingHint implements OrigamiFieldsetDescriptionOptions {
  readonly key = input.required<string>({ alias: "appExistingHint" });
  readonly id = computed(() => `alt-hint-${this.key()}`);
}

/** An Error whose ID derives from `appFactoryError` through a factory. */
@Directive({
  selector: "[appFactoryError]",
  hostDirectives: [{ directive: OrigamiFieldsetError, inputs: ["id"] }],
  providers: [
    OrigamiFieldsetErrorOptions.provideFactory(() => {
      const error = inject(AppFactoryError);

      return { id: computed(() => `alt-error-${error.key()}`) };
    }),
  ],
})
export class AppFactoryError {
  readonly key = input.required<string>({ alias: "appFactoryError" });
}

type Replacement = "invalid" | "disabled" | "none";

function addressForm(address: { postcode: string; city: string }, locked: boolean) {
  return form(signal({ address, locked }), (path) => {
    validate(path.address, ({ value }) => {
      if (value().postcode === "10115" && value().city !== "Berlin") {
        return { kind: "postcode-city", message: "That postcode isn't in this city." };
      }

      return null;
    });
    disabled(path.address, ({ valueOf }) => valueOf(path.locked));
  });
}

@Component({
  selector: "acceptance-fieldset-composer",
  imports: [
    AppAddressGroup,
    AppLegend,
    AppHint,
    AppGroupError,
    AppFactoryGroup,
    AppFactoryLegend,
    AppExistingHint,
    AppFactoryError,
  ],
  template: `
    <section class="case">
      <h2>Composer</h2>
      <fieldset
        appAddressGroup
        #group="appAddressGroup"
        data-testid="composer"
        [field]="own.address"
        [appTree]="tree()"
      >
        <div [appLegend]="legendKey()" id="ignored-legend" data-testid="composer-legend">
          Composed address
        </div>
        <p [appHint]="legendKey()" id="ignored-hint" data-testid="composer-hint">Composed hint.</p>
        @if (group.state.errorsShown()) {
          <p [appGroupError]="legendKey()" id="ignored-error" data-testid="composer-error">
            {{ group.state.errors()[0]?.message }}
          </p>
        }
      </fieldset>
      <output data-testid="composer-state">{{ describe(group.state) }}</output>
      <button type="button" data-testid="composer-invalid" (click)="replacement.set('invalid')">
        Invalid tree
      </button>
      <button type="button" data-testid="composer-disabled" (click)="replacement.set('disabled')">
        Disabled tree
      </button>
      <button type="button" data-testid="composer-none" (click)="replacement.set('none')">
        No tree
      </button>
      <button type="button" data-testid="composer-rename" (click)="legendKey.set('renamed')">
        Rename parts
      </button>

      <fieldset
        appFactoryGroup
        #alt="appFactoryGroup"
        data-testid="composer-alt"
        [field]="own.address"
        [appFactoryTree]="invalid.address"
      >
        <div [appFactoryLegend]="legendKey()" id="ignored-alt-legend" data-testid="alt-legend">
          Factory address
        </div>
        <p [appExistingHint]="legendKey()" id="ignored-alt-hint" data-testid="alt-hint">
          Existing hint.
        </p>
        @if (alt.state.errorsShown()) {
          <p [appFactoryError]="legendKey()" id="ignored-alt-error" data-testid="alt-error">
            {{ alt.state.errors()[0]?.message }}
          </p>
        }
      </fieldset>
      <output data-testid="composer-alt-state">{{ describe(alt.state) }}</output>
    </section>
  `,
})
export class FieldsetComposerSection {
  /**
   * The exposed own `field`: a disabled decoy, so a group that falls back to it shows
   * `true|false|-|false` and `data-disabled`, unlike the invalid replacement and no tree.
   */
  readonly own = addressForm({ postcode: "10115", city: "Berlin" }, true);
  readonly invalid = addressForm({ postcode: "10115", city: "Hamburg" }, false);
  readonly locked = addressForm({ postcode: "10115", city: "Hamburg" }, true);
  readonly replacement = signal<Replacement>("invalid");
  readonly legendKey = signal("billing");

  readonly tree = computed<FieldTree<unknown> | undefined>(() => {
    const replacement = this.replacement();

    if (replacement === "invalid") {
      return this.invalid.address;
    }

    if (replacement === "disabled") {
      return this.locked.address;
    }

    return undefined;
  });

  constructor() {
    this.invalid.address().markAsTouched();
    this.locked.address().markAsTouched();
  }

  /** The composed group's State as `disabled|touched|first error kind or -|errorsShown`. */
  protected describe(state: OrigamiFieldsetState): string {
    return [
      state.disabled(),
      state.touched(),
      state.errors()[0]?.kind ?? "-",
      state.errorsShown(),
    ].join("|");
  }
}

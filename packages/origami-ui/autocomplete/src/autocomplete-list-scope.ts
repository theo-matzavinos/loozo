import { Service, inject } from "@angular/core";
import { AutocompleteContext } from "./autocomplete-context";

/**
 * @internal Marks the element of popup Content or an inline List with the Autocomplete that owns
 * it, so an Item outside both, or inside another Autocomplete's list, fails instead of registering
 * with a root whose list it isn't in.
 */
@Service({ autoProvided: false })
export class AutocompleteListScope {
  readonly context = inject(AutocompleteContext);
}

/**
 * The Item's owner: its nearest list's Autocomplete, which must also be its nearest Autocomplete.
 * @throws Outside a list, and inside a nested Autocomplete whose own list doesn't hold the Item.
 */
export function injectItemContext(): AutocompleteContext {
  // An ancestor's: a List on the Item's own element doesn't hold it.
  const scope = inject(AutocompleteListScope, { optional: true, skipSelf: true });
  const context = inject(AutocompleteContext, { optional: true });

  if (scope === null || scope.context !== context) {
    throw new Error(
      "ogAutocompleteItem must be inside ogAutocompleteContent or ogAutocompleteList of its nearest ogAutocomplete.",
    );
  }

  return scope.context;
}

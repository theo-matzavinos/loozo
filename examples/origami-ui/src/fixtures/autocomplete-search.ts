import { Component, inject } from "@angular/core";
import { ActivatedRoute } from "@angular/router";

// AC4: the target of the search recipe's native GET form, which shows the query it was sent.
@Component({
  selector: "acceptance-autocomplete-search-result",
  template: `
    <h1>Search results</h1>
    <output data-testid="search-result">{{ query }}</output>
  `,
})
export class AutocompleteSearchResult {
  readonly query = inject(ActivatedRoute).snapshot.queryParamMap.get("q") ?? "";
}

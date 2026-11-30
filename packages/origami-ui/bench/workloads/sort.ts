import { Component, signal } from "@angular/core";
import { OrigamiSort, OrigamiSortButton, OrigamiSortHeader } from "@loozo/origami-ui/sort";
import type { OrigamiSortDescriptor } from "@loozo/origami-ui/sort";

@Component({
  selector: "bench-root, bench-sort",
  imports: [OrigamiSort, OrigamiSortHeader, OrigamiSortButton],
  template: `
    <table ogSort [(sort)]="sort" clearable>
      <caption>
        Applications (column headers with buttons are sortable)
      </caption>
      <thead>
        <tr>
          <th ogSortHeader column="name" scope="col">
            <button ogSortButton>Name</button>
          </th>
          <th ogSortHeader column="submitted" scope="col">
            <button ogSortButton>Submitted</button>
          </th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Adler</td>
          <td>2026-11-20</td>
          <td>Pending</td>
        </tr>
      </tbody>
    </table>
    <p role="status">{{ sort()?.column }} {{ sort()?.direction }}</p>
  `,
})
export class Workload {
  readonly sort = signal<OrigamiSortDescriptor | null>({
    column: "submitted",
    direction: "descending",
  });
}

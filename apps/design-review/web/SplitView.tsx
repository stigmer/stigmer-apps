// SplitView.tsx: one file before and after, side by side, from
// `review/sides.ts`'s rows. A table, with column headers, so a screen reader
// reads it by column; a change is marked by `-` and `+` beside its shade,
// never by shade alone; a stretch with nothing to show folds into one row.

import type { Row, Side } from "../review/sides.js";

export interface SplitViewProps {
  readonly path: string;
  readonly leftTitle: string;
  readonly rightTitle: string;
  readonly rows: readonly Row[];
  /** Lines of the left text to mark as the finding's, when nothing changes (a decision). */
  readonly marked?: { readonly start: number; readonly end: number };
}

const MARK: Record<Row["kind"], [string, string]> = {
  same: ["", ""],
  changed: ["-", "+"],
  removed: ["-", ""],
  added: ["", "+"],
  gap: ["", ""],
};

function Cells({ side, mark, kind, marked }: { side: Side | undefined; mark: string; kind: string; marked: boolean }) {
  return (
    <>
      <td className="n">{side?.n ?? ""}</td>
      <td className="mark">
        <span aria-hidden="true">{mark}</span>
        {mark !== "" && <span className="visually-hidden">{mark === "-" ? "removed" : "added"}</span>}
      </td>
      <td className={`code ${side === undefined ? "empty" : kind}${marked ? " marked" : ""}`}>
        <code>{side?.text ?? ""}</code>
      </td>
    </>
  );
}

export function SplitView({ path, leftTitle, rightTitle, rows, marked }: SplitViewProps) {
  const inMarked = (side: Side | undefined) => marked !== undefined && side !== undefined && side.n >= marked.start && side.n <= marked.end;
  return (
    <table className="split">
      <caption>{path}</caption>
      <thead>
        <tr>
          <th scope="col" className="n">
            Line
          </th>
          <th scope="col" className="mark">
            <span className="visually-hidden">Change</span>
          </th>
          <th scope="col">{leftTitle}</th>
          <th scope="col" className="n">
            Line
          </th>
          <th scope="col" className="mark">
            <span className="visually-hidden">Change</span>
          </th>
          <th scope="col">{rightTitle}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => {
          if (row.kind === "gap") {
            return (
              <tr key={i} className="gap">
                <td colSpan={6}>
                  {row.lines} unchanged line{row.lines === 1 ? "" : "s"}
                </td>
              </tr>
            );
          }
          const [leftMark, rightMark] = MARK[row.kind];
          const left = row.kind === "added" ? undefined : row.left;
          const right = row.kind === "removed" ? undefined : row.right;
          return (
            <tr key={i}>
              <Cells side={left} mark={leftMark} kind={row.kind === "same" ? "same" : "before"} marked={inMarked(left)} />
              <Cells side={right} mark={rightMark} kind={row.kind === "same" ? "same" : "after"} marked={inMarked(left)} />
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

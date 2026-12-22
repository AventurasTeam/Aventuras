import { visit } from 'unist-util-visit'

// Prettier pads a row with too many or too few cells without complaint, and a `|` inside a code
// span still splits a cell, so a row that doesn't match its header is reported here.
export default function remarkTableColumns() {
  return (tree, file) => {
    visit(tree, 'table', (table) => {
      const [head, ...rows] = table.children
      const want = head.children.length
      for (const row of rows) {
        if (row.children.length !== want) {
          file.message(
            `Table row has ${row.children.length} cells; its header has ${want}`,
            row,
            'remark-table-columns:mismatch',
          )
        }
      }
    })
  }
}

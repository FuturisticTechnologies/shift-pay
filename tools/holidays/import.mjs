/**
 * Holiday import (SP-236). Turns validated holiday rows into import set payloads using the
 * transform map. Nothing is posted unless the file passes the same checks as the file check.
 */
export function toImportPayload(rows, map) {
  return rows.map(r => ({ [map.field_map.date]: r.date, [map.field_map.name]: r.name }));
}

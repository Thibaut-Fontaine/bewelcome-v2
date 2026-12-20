export interface SqlQuery {
  text: string;
  params: unknown[];
}

/**
 * Escapes LIKE/ILIKE wildcards so user input is matched literally when the SQL
 * uses ESCAPE '\'. Backslash is escaped first.
 */
export function escapeLikePattern(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');
}

/**
 * Collects positional parameters ($1, $2, ...) for a parameterized query.
 * User-controlled values only ever enter the SQL as bound parameters.
 */
export class SqlParams {
  private readonly values: unknown[] = [];

  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }

  snapshot(): unknown[] {
    return [...this.values];
  }
}

/**
 * SQL expression matching legacy `Member::getDisplayName()`: the short name
 * when non-empty, else the trimmed name only when NAME_HIDDEN
 * (`hide_attribute` bit 1) is clear, else the username. `alias` must be an
 * internal SQL table alias constant, never user input.
 */
export function memberDisplayNameSql(alias: string): string {
  return `(CASE
    WHEN COALESCE(${alias}.short_name, '') <> '' THEN ${alias}.short_name
    WHEN (COALESCE(${alias}.hide_attribute, 0) & 1) = 0
         AND ${alias}.name IS NOT NULL
         AND btrim(${alias}.name) <> ''
      THEN btrim(${alias}.name)
    ELSE ${alias}.username::text
  END)`;
}

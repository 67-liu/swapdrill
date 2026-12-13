import { sqliteTable, text, integer, index } from "drizzle-orm/sqlite-core";
export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    value: text("value").notNull(),
    expires: integer("expires").notNull(),
  },
  (table) => [index("sessions_expiry").on(table.expires)],
);

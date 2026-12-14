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

// Voluntary usability study. No references to wallet addresses, sessions or visitor identifiers.
export const studyResponses = sqliteTable("study_responses", {
  id: text("id").primaryKey(),
  day: text("day").notNull(),
  version: integer("version").notNull(),
  experience: text("experience").notNull(),
  example: integer("example").notNull(),
  comparison: integer("comparison").notNull(),
  seconds: integer("seconds").notNull(),
  takeaway: text("takeaway").notNull(),
  obstacle: text("obstacle").notNull(),
  assistance: text("assistance").notNull(),
  share: integer("share").notNull(),
});

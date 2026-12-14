// Each UPDATE locks the exact version observed by this request.
export function d1Store(db) {
  return {
    async publishDaily(id, value, expires) {
      await db
        .prepare("INSERT INTO sessions (id, value, expires) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING")
        .bind(id, value, expires)
        .run();
    },
    async create(id, value, expires) {
      await db.batch([
        db.prepare("DELETE FROM sessions WHERE expires <= ?").bind(Date.now()),
        db.prepare("INSERT INTO sessions (id, value, expires) VALUES (?, ?, ?)").bind(id, value, expires),
      ]);
    },
    async get(id) {
      return db.prepare("SELECT value FROM sessions WHERE id = ? AND expires > ?").bind(id, Date.now()).first("value");
    },
    async update(id, expected, value) {
      const res = await db
        .prepare("UPDATE sessions SET value = ? WHERE id = ? AND value = ? AND expires > ?")
        .bind(value, id, expected, Date.now())
        .run();
      return res.meta.changes === 1;
    },
  };
}

export function studyWriter(db) {
  return async ({ id, day, experience, example, comparison, seconds, takeaway, obstacle, assistance, share }) => {
    await db.prepare(
      "INSERT INTO study_responses (id,day,version,experience,example,comparison,seconds,takeaway,obstacle,assistance,share) " +
      "VALUES (?,?,1,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
    ).bind(id, day, experience, Number(example), Number(comparison), seconds, takeaway, obstacle, assistance, Number(share)).run();
  };
}

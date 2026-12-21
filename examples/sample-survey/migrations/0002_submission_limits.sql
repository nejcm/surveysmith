-- window_start is 0 in forever mode: no timestamp to order rows against responses.
CREATE TABLE submission_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 1)
) WITHOUT ROWID;

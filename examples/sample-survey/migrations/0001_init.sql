CREATE TABLE responses (
  id TEXT PRIMARY KEY,
  survey_id TEXT NOT NULL,
  definition_hash TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('complete', 'screen-out')),
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds >= 0),
  answers TEXT NOT NULL,
  hidden TEXT NOT NULL,
  meta TEXT NOT NULL
);

-- No rowid, response id, or timestamp: contacts cannot be ordered or joined against responses.
CREATE TABLE contacts (
  email TEXT PRIMARY KEY
) WITHOUT ROWID;

-- window_start is 0 in forever mode: no timestamp to order rows against responses.
CREATE TABLE submission_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 1)
) WITHOUT ROWID;

CREATE INDEX submission_limits_window_start ON submission_limits (window_start);
